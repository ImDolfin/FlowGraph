import type { Point } from "../../contracts/document.js";
import type { Rect, RouteOptions, RoutedConnection, RouteObstacle, RouteCubic } from "./route-types.js";
import { validatePoint, removeDuplicates, samePoint, euclidean } from "./route-geometry.js";
import { rectangle, compareRects, inside, clearRenderedCurves, inflate, clearLine } from "./route-obstacles.js";
import { overlapLength, routeLength } from "./route-reservations.js";
import { ROUTE_OBSTACLE_CLEARANCE, ROUTE_BOUNDS_ERROR, ROUTE_OVERLAP_COST, CLEARANCES, EPSILON } from "./route-settings.js";
import { clampedSpline, reasonableSpline } from "./spline-shape.js";
import { assemble, captionSpace } from "./route-output.js";
import { GRAPH_CONNECTION_STYLE } from "../types.js";
import { ownedRoutes, manualSplines } from "./route-state.js";
import { straightSection } from "./route-cubics.js";
import { splineForms, splineLanes, splineCorridors } from "./spline-candidates.js";

const SPLINE_ANCHOR_COUNT = { automatic: 2, guided: 3 } as const;

const FULL_SPLINE_TENSION = 1;

const DIRECT_SPLINE_TENSIONS = [FULL_SPLINE_TENSION, 0.75, 0.5, 0.3, 0.15] as const;

const CORRIDOR_SPLINE_TENSIONS = [...DIRECT_SPLINE_TENSIONS, 0.06] as const;

const ACCEPTABLE_SPLINE_OVERLAP = 24;

const PRUNED_SPLINE_LENGTH_RATIO = 1.08;

const SPLINE_RETENTION = { maximumOverlap: 96, maximumRelativeMovement: 96, translationTolerance: 0.001 } as const;

/** Inputs and the lowest-cost candidate retained during spline search. */
interface SplineSearch {
  readonly start: Point;
  readonly end: Point;
  readonly cards: readonly Rect[];
  readonly sourceId: string;
  readonly targetId: string | undefined;
  readonly options: RouteOptions;
  readonly waypoint: Point | undefined;
  readonly occupied: readonly RoutedConnection[];
  best?: RoutedConnection;
}

/** Plans or retains a continuous spline between the port anchors. */
export function curvedRoute(
  start: Point,
  end: Point,
  obstacles: readonly RouteObstacle[],
  sourceId: string,
  targetId: string | undefined,
  options: RouteOptions,
): RoutedConnection {
  validatePoint(start);
  validatePoint(end);
  const waypoint = options.waypoint;
  const cards = obstacles.map(rectangle).sort(compareRects);
  const anchors = waypoint ? [start, waypoint, end] : [start, end];
  validateSplineBounds(anchors, cards);

  const occupied = (options.occupied ?? []).filter((route) => !route.obstructed);
  const search: SplineSearch = { start, end, cards, sourceId, targetId, options, waypoint, occupied };
  // An authored marker can sit inside a loaded card. Keep its exact position in the blocked fallback.
  if (waypoint && cards.some((card) => inside(waypoint, card))) {
    return fitSpline(search, anchors, FULL_SPLINE_TENSION, 0, true)!;
  }

  const retained = retainedSpline(search);
  if (retained && overlapLength(retained, occupied) <= SPLINE_RETENTION.maximumOverlap) {
    return retained;
  }

  // Fit the port anchors first. Search around cards only when no direct fit is good enough.
  return (
    solveSpline(search, anchors, ROUTE_OBSTACLE_CLEARANCE, DIRECT_SPLINE_TENSIONS) ??
    routeSplineCorridors(search) ??
    fitSpline(search, anchors, FULL_SPLINE_TENSION, 0, true)!
  );
}

function validateSplineBounds(anchors: readonly Point[], cards: readonly Rect[]): void {
  const width =
    Math.max(...anchors.map((point) => point.x), ...cards.map((card) => card.right)) -
    Math.min(...anchors.map((point) => point.x), ...cards.map((card) => card.left));
  const height =
    Math.max(...anchors.map((point) => point.y), ...cards.map((card) => card.bottom)) -
    Math.min(...anchors.map((point) => point.y), ...cards.map((card) => card.top));
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new TypeError(ROUTE_BOUNDS_ERROR);
  }
}

function fitSpline(
  search: SplineSearch,
  input: readonly Point[],
  tension: number,
  clearance: number,
  blocked = false,
): RoutedConnection | undefined {
  const { start, end, cards, options, waypoint } = search;
  const knots = removeDuplicates(input);
  // The guide is a spline knot, so its marker is exactly at one cubic's endpoint.
  const marker = waypoint ? knots.findIndex((point) => samePoint(point, waypoint)) : -1;
  const curves = clampedSpline(knots, tension, !waypoint);
  if (!blocked && !validSplineFit(search, curves, knots)) {
    return undefined;
  }

  const placement = waypoint ? splineGuideMarker(waypoint, cards, marker) : undefined;
  const assembled = assemble(
    knots,
    curves,
    cards,
    clearance,
    "spline:" + knots.length,
    blocked,
    options.previous?.marker,
    GRAPH_CONNECTION_STYLE.curved,
    placement,
  );
  if (assembled.obstructed && !blocked) {
    return undefined;
  }

  const route = waypoint ? { ...assembled, waypoint: { ...waypoint } } : assembled;
  ownedRoutes.add(route);
  manualSplines.set(route, {
    guided: Boolean(waypoint),
    knots,
    marker,
    tension,
    clearance,
    origin: { ...(waypoint ?? start) },
    endpoint: { ...end },
  });

  return route;
}

function splineGuideMarker(waypoint: Point, cards: readonly Rect[], marker: number) {
  return {
    point: waypoint,
    width: captionSpace(waypoint, cards) ?? 0,
    curve: Math.max(0, marker - 1),
    t: marker > 0 ? 1 : 0,
  };
}

function validSplineFit(search: SplineSearch, curves: readonly RouteCubic[], knots: readonly Point[]): boolean {
  const { start, cards, sourceId, targetId, waypoint } = search;
  if (!reasonableSpline(curves, knots, !waypoint) || !clearRenderedCurves(curves, cards, sourceId, targetId)) {
    return false;
  }

  const axis =
    knots.every((point) => point.y === start.y) && knots.every((point, index) => !index || point.x >= knots[index - 1].x);
  return axis || !curves.some(straightSection);
}

function solveSpline(
  search: SplineSearch,
  knots: readonly Point[],
  clearance: number,
  tensions: readonly number[],
): RoutedConnection | undefined {
  const { options, occupied, waypoint } = search;
  const cost = (route: RoutedConnection): number => routeLength(route) + overlapLength(route, occupied) * ROUTE_OVERLAP_COST;
  // Try knot placement and endpoint handle length independently. Both affect how the spline bows around cards.
  for (const form of splineForms(knots, waypoint)) {
    for (const lane of splineLanes(form, waypoint, occupied.length > 0, options.laneKey)) {
      for (const tension of tensions) {
        const candidate = fitSpline(search, lane, tension, clearance);
        if (!candidate) {
          continue;
        }

        // Keep the cheapest valid fit in case no candidate meets the overlap target.
        if (!search.best || cost(candidate) < cost(search.best)) {
          search.best = candidate;
        }

        if (waypoint || overlapLength(candidate, occupied) < ACCEPTABLE_SPLINE_OVERLAP) {
          return candidate;
        }
      }
    }
  }

  return undefined;
}

function routeSplineCorridors(search: SplineSearch): RoutedConnection | undefined {
  const { start, end, cards, sourceId, targetId, waypoint } = search;
  const sourceCard = cards.find((card) => card.id === sourceId);
  const targetCard = cards.find((card) => card.id === targetId);
  for (const clearance of CLEARANCES) {
    // Padding gives the spline room to round the corridor. Its painted geometry is checked after fitting.
    const expanded = cards.map((card) => inflate(card, clearance));
    const exit = { x: sourceCard ? Math.max(start.x, sourceCard.right) + clearance : start.x, y: start.y };
    const entry = { x: targetCard ? Math.min(end.x, targetCard.left) - clearance : end.x, y: end.y };
    if (
      !clearLine(start, exit, expanded, sourceId) ||
      !clearLine(entry, end, expanded, targetId) ||
      (waypoint && expanded.some((card) => inside(waypoint, card)))
    ) {
      continue;
    }

    for (const corridor of splineCorridors(start, end, exit, entry, expanded, waypoint)) {
      const candidate = solveSpline(search, corridor, clearance, CORRIDOR_SPLINE_TENSIONS);
      if (candidate) {
        return pruneSpline(search, candidate, clearance);
      }
    }

    if (search.best) {
      return search.best;
    }
  }

  return search.best;
}

function pruneSpline(search: SplineSearch, candidate: RoutedConnection, clearance: number): RoutedConnection {
  const { waypoint, occupied } = search;
  let knots = [...candidate.points];
  for (let index = 1; index < knots.length - 1;) {
    // Prune detour knots while keeping the authored marker on the curve.
    if (waypoint && samePoint(knots[index], waypoint)) {
      ++index;
      continue;
    }

    const shorter = knots.filter((_, next) => next !== index);
    const pruned = fitSpline(search, shorter, manualSplines.get(candidate)!.tension, clearance);
    const shared = pruned ? overlapLength(pruned, occupied) : Infinity;
    if (
      pruned &&
      (waypoint ||
        (shared <= overlapLength(candidate, occupied) + EPSILON &&
          routeLength(pruned) <= routeLength(candidate) * PRUNED_SPLINE_LENGTH_RATIO))
    ) {
      candidate = pruned;
      knots = shorter;
      // The next knot has shifted into this index. Try removing it before advancing.
    } else {
      ++index;
    }
  }

  return candidate;
}

function retainedSpline(search: SplineSearch): RoutedConnection | undefined {
  const { start, end, waypoint } = search;
  const { previous } = search.options;
  const state = previous?.style === GRAPH_CONNECTION_STYLE.curved ? manualSplines.get(previous) : undefined;
  if (!state || state.guided !== Boolean(waypoint)) {
    return undefined;
  }

  // A common endpoint translation moves a whole automatic route. Only relative motion changes its shape.
  const relative = waypoint
    ? euclidean(state.origin, waypoint)
    : Math.hypot(start.x - state.origin.x - end.x + state.endpoint.x, start.y - state.origin.y - end.y + state.endpoint.y);
  const anchorCount = waypoint ? SPLINE_ANCHOR_COUNT.guided : SPLINE_ANCHOR_COUNT.automatic;
  if (state.knots.length > anchorCount && relative > SPLINE_RETENTION.maximumRelativeMovement) {
    return undefined;
  }

  const first = state.knots[0];
  const last = state.knots[state.knots.length - 1];
  const sourceDelta = { x: start.x - first.x, y: start.y - first.y };
  const targetDelta = { x: end.x - last.x, y: end.y - last.y };
  const common =
    !waypoint &&
    Math.abs(sourceDelta.x - targetDelta.x) <= SPLINE_RETENTION.translationTolerance &&
    Math.abs(sourceDelta.y - targetDelta.y) <= SPLINE_RETENTION.translationTolerance;
  const move = (point: Point): Point => (common ? { x: point.x + sourceDelta.x, y: point.y + sourceDelta.y } : { ...point });
  const knots = state.knots.map(move);
  knots[0] = { ...start };
  knots[knots.length - 1] = { ...end };
  if (waypoint) {
    knots[state.marker] = { ...waypoint };
  }

  if (!samePoint(knots[0], start) || !samePoint(knots[knots.length - 1], end)) {
    return undefined;
  }

  const retained = fitSpline(search, knots, state.tension, state.clearance);
  if (retained) {
    manualSplines.set(retained, {
      ...state,
      knots,
      origin: move(state.origin),
      endpoint: move(state.endpoint),
    });
  }

  return retained;
}
