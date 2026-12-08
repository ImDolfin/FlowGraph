import type { Point } from "../contracts/document.js";
import { GRAPH_CAPTION_MAX_WIDTH, ROUTE_AXIS, ROUTE_COMMAND, type GraphRect } from "./geometry.js";
import { GRAPH_CONNECTION_STYLE, type GraphConnectionStyle } from "./types.js";
import {
  orthogonalContact,
  orthogonalPathCost,
  planOrthogonalGuide,
  validOrthogonalGuide,
  type OrthogonalGuideRequest,
} from "./orthogonal-guide.js";

/** A measured card that connections must avoid, identified independently of its position. */
export interface RouteObstacle extends GraphRect {
  /** Stable card identity used to match the permitted endpoint portals. */
  readonly id: string;
}

/** A cubic section, or a straight cubic equivalent of an orthogonal line. */
export interface RouteCubic {
  /** Section start in world coordinates. */
  readonly start: Point;
  /** Outgoing Bezier control point. */
  readonly control1: Point;
  /** Incoming Bezier control point. */
  readonly control2: Point;
  /** Section end in world coordinates. */
  readonly end: Point;
}

/** Optional instance geometry retained across edits and soft reservations from other connections. */
export interface RouteOptions {
  /** Curve or right-angle geometry; defaults to curved. */
  readonly style?: GraphConnectionStyle;
  /** Exact world-space nodule center; curved routes pass through it and orthogonal routes meet its steering disk. */
  readonly waypoint?: Point;
  /** Closed steering disk radius for orthogonal routes; defaults to zero and is ignored by curved routes. */
  readonly waypointRadius?: number;
  /** Reuses an adapted route while its painted curve and marker remain clear. */
  readonly previous?: RoutedConnection;
  /** Soft reservations discourage long shared corridors; crossings and short common stems are allowed. */
  readonly occupied?: readonly RoutedConnection[];
  /** Stable identity used only to resolve equally suitable lane alternatives. */
  readonly laneKey?: string;
}

/** Detached world-space geometry for one connection, including its exact port anchors. */
export interface RoutedConnection {
  /** Geometry style used for this route; absent on results from older callers. */
  readonly style?: GraphConnectionStyle;
  /** Explicit nodule position retained even when a card obstructs it. */
  readonly waypoint?: Point;
  /** Orthogonal steering disk radius, excluding its displayed stroke. */
  readonly waypointRadius?: number;
  /** Actual point where the orthogonal line contacts the steering disk. */
  readonly attachment?: Point;
  /** Nonempty SVG path data in world coordinates, retaining both exact anchors. */
  readonly path: string;
  /** Exact saved nodule center, or an automatic marker point; a positive-radius orthogonal line may meet its rim. */
  readonly midpoint: Point;
  /** Safe horizontal caption width around the curve marker; zero when unavailable. */
  readonly captionMaxWidth: number;
  /** World-space bounds enclosing the full route and its endpoint portals. */
  readonly bounds: GraphRect;
  /** Corridor guides, which need not lie on the smoothed curve; endpoints retain the exact anchors. */
  readonly points: readonly Point[];
  /** True when blocked endpoints or the bounded search prevent a guaranteed card-free route. */
  readonly obstructed: boolean;
  /** Rendered cubic sections or equivalent orthogonal lines, supplied for stable reuse. */
  readonly curves?: readonly RouteCubic[];
  /** Stable corridor identity, retained while an adapted route remains valid. */
  readonly topology?: string;
  /** Original corridor clearance in world units. */
  readonly clearance?: number;
  /** Retained path parameter; positive-radius orthogonal routes use their attachment point. */
  readonly marker?: { readonly curve: number; readonly t: number };
}

/** A normalized obstacle with cached edges and requested clearance. */
interface Rect extends RouteObstacle {
  readonly right: number;
  readonly bottom: number;
  readonly clearance: number;
}

/** A visible orthogonal waypoint connection and its search cost. */
interface Link {
  readonly points: readonly Point[];
  readonly cost: number;
}

const EPSILON = 1e-7;

/** Preferred and maximum spacing between a route and a card. */
export const ROUTE_OBSTACLE_CLEARANCE = 24;

const CLEARANCES = [ROUTE_OBSTACLE_CLEARANCE, 12, 4] as const;
const SEARCH_OBSTACLES = 64;
const PAINTED_ROUTE_CLEARANCE = 2.5;
const OUTER_DETOUR_MARGIN = 24;
const ROUTE_OVERLAP_COST = 12;
const SEARCH_BEND_COST = 12;
const ROUTE_BOUNDS_ERROR = "Route bounds must have finite extents.";
const SPLINE_RESERVATION_ID_PREFIX = "spline-reservation-";
const MINIMUM_SIMPLIFIABLE_KNOTS = 4;
const SPLINE_ANCHOR_COUNT = { automatic: 2, guided: 3 } as const;
const INTERIOR_SLOPE_WEIGHT = 1.5;
const SVG_COORDINATE_PATTERN = /[-+]?(?:\d*\.?\d+)(?:[eE][-+]?\d+)?/g;

const FULL_SPLINE_TENSION = 1;
const DIRECT_SPLINE_TENSIONS = [FULL_SPLINE_TENSION, 0.75, 0.5, 0.3, 0.15] as const;
const CORRIDOR_SPLINE_TENSIONS = [...DIRECT_SPLINE_TENSIONS, 0.06] as const;
const SPLINE_LANE_OFFSETS = [16, -16, 32, -32, 48, -48] as const;
const HORIZONTAL_GUIDE_DETOURS = [-48, 48] as const;
const ACCEPTABLE_SPLINE_OVERLAP = 24;
const PRUNED_SPLINE_LENGTH_RATIO = 1.08;
const SPLINE_SEGMENT_GUARDS = { minimumLength: 192, endpointOffset: 64 } as const;
const SPLINE_RETENTION = { maximumOverlap: 96, maximumRelativeMovement: 96, translationTolerance: 0.001 } as const;
const SPLINE_ENDPOINT_REACH = {
  compactDistanceRatio: 0.45,
  compactVerticalRatio: 0.01,
  compactVerticalLimit: 4,
  minimum: 8,
  distanceRatio: 0.2,
} as const;
const SPLINE_BOUNDS = {
  minimumOvershoot: 24,
  automaticOvershootRatio: 0.5,
  horizontalGuideOvershootRatio: 0.2,
  verticalGuideOvershootRatio: 0.25,
  corridorBowRatio: 0.12,
} as const;
const SPLINE_INTERVAL_DISTANCE_FLOOR = 1e-6;
const SPLINE_MINIMUM_HANDLE_RATIO = 1e-6;
const SEGMENT_CROSS_PRODUCT_TOLERANCE = 1e-8;
const GUIDE_RESERVATION = { endpointGap: 32, padding: 12 } as const;
const STRAIGHT_SECTION_TOLERANCE = { squaredLengthFloor: 1e-24, ratio: 1e-10 } as const;
const CURVE_FLATTENING = { flatness: 0.15, maximumDepth: 12 } as const;

const CAPTION_VERTICAL_MARGIN = 24;
const CAPTION_VERTICAL_MARGINS = [32, CAPTION_VERTICAL_MARGIN] as const;
const CAPTION_HORIZONTAL_MARGIN = 12;
const CAPTION_EXTRA_HORIZONTAL_MARGIN = 8;
const CAPTION_SEARCH_STEPS = 32;
const CAPTION_SCORE_WEIGHTS = { width: 0.2, horizontal: 32, centerDistance: 0.12 } as const;
const ROUTE_RESERVATION = {
  maximumSamplesPerSegment: 128,
  sampleSpacing: 12,
  corridorRadius: 10,
  nearbyPadding: 12,
  endpointGap: 36,
  minimumOverlap: 32,
  parallelThreshold: 0.94,
} as const;

const ownedRoutes = new WeakSet<RoutedConnection>();
const reservationCache = new WeakMap<RoutedConnection, Reservation>();
const paintedCache = new WeakMap<readonly Rect[], readonly Rect[]>();
const retentionOrigins = new WeakMap<RoutedConnection, { readonly start: Point; readonly end: Point }>();
const orthogonalGuides = new WeakMap<
  RoutedConnection,
  {
    readonly guided: boolean;
    readonly radius: number;
    readonly points: readonly Point[];
    readonly segment: number;
  }
>();
const flowInfluences = new WeakMap<RoutedConnection, number>();
const manualSplines = new WeakMap<RoutedConnection, ManualSpline>();

/** A retained interpolation corridor for one continuous manually guided connection. */
interface ManualSpline {
  readonly guided: boolean;
  readonly knots: readonly Point[];
  readonly marker: number;
  readonly tension: number;
  readonly clearance: number;
  readonly origin: Point;
  readonly endpoint: Point;
}

/** Routes around measured cards with rightward output and leftward input portals.
 * @param start Exact output anchor in world coordinates.
 * @param end Exact input anchor or free pointer endpoint in world coordinates.
 * @param obstacles Measured world-space card bounds, including endpoint cards when available.
 * @param sourceId Card identity whose short output portal may cross its own interior.
 * @param targetId Optional card identity whose short input portal may cross its own interior; omit for a free endpoint.
 * @param options Previous geometry and soft route reservations for stable, separated corridors.
 * @returns Styled geometry with an exact nodule center and center-constrained curved or closed-disk orthogonal routing,
 * or an obstructed finite fallback.
 * @throws {TypeError} If coordinates, card edges, extents or spline controls cannot be represented finitely,
 * card sizes or steering radius are invalid, or the style is unsupported.
 */
export function routeConnection(
  start: Point,
  end: Point,
  obstacles: readonly RouteObstacle[],
  sourceId: string,
  targetId?: string,
  options: RouteOptions = {},
): RoutedConnection {
  const style = options.style ?? GRAPH_CONNECTION_STYLE.curved;
  if (style !== GRAPH_CONNECTION_STYLE.curved && style !== GRAPH_CONNECTION_STYLE.orthogonal) {
    throw new TypeError("Route style must be curved or orthogonal.");
  }

  if (
    options.waypointRadius !== undefined &&
    (!Number.isFinite(options.waypointRadius) || options.waypointRadius < 0)
  ) {
    throw new TypeError("Route steering radius must be finite and nonnegative.");
  }

  if (options.waypoint) {
    validatePoint(options.waypoint);
  }

  if (style === GRAPH_CONNECTION_STYLE.orthogonal) {
    return orthogonalRoute(start, end, obstacles, sourceId, targetId, options);
  }

  return curvedRoute(start, end, obstacles, sourceId, targetId, options);
}

/** Current inputs shared by orthogonal geometry, planning and retention. */
interface OrthogonalContext {
  readonly start: Point;
  readonly end: Point;
  readonly center?: Point;
  readonly radius: number;
  readonly cards: readonly Rect[];
  readonly source?: Rect;
  readonly target?: Rect;
  readonly occupied: readonly RoutedConnection[];
  readonly previous?: RoutedConnection;
}

function orthogonalRoute(
  start: Point,
  end: Point,
  obstacles: readonly RouteObstacle[],
  sourceId: string,
  targetId: string | undefined,
  options: RouteOptions,
): RoutedConnection {
  const context = orthogonalContext(start, end, obstacles, sourceId, targetId, options);
  if (!context.center || !context.cards.some((card) => inside(context.center!, card))) {
    const retained = retainedOrthogonalRoute(context);
    for (const clearance of CLEARANCES) {
      const points = planOrthogonalGuide(orthogonalRequest(context, clearance));
      if (points) {
        const planned = orthogonalGeometry(context, points, clearance, false);
        const keep =
          retained &&
          !retained.obstructed &&
          (planned.obstructed || orthogonalCost(context, retained) <= orthogonalCost(context, planned) + EPSILON);
        return keep ? retained : planned;
      }
    }

    if (retained) {
      return retained;
    }
  }

  return orthogonalFallback(context);
}

function orthogonalContext(
  start: Point,
  end: Point,
  obstacles: readonly RouteObstacle[],
  sourceId: string,
  targetId: string | undefined,
  options: RouteOptions,
): OrthogonalContext {
  validatePoint(start);
  validatePoint(end);
  const center = options.waypoint;
  const radius = center ? (options.waypointRadius ?? 0) : 0;
  if (center) {
    validatePoint({ x: center.x - radius, y: center.y - radius });
    validatePoint({ x: center.x + radius, y: center.y + radius });
  }

  const cards = obstacles.map(rectangle).sort(compareRects);
  return {
    start,
    end,
    center,
    radius,
    cards,
    previous: options.previous,
    source: cards.find((card) => card.id === sourceId),
    target: cards.find((card) => card.id === targetId),
    occupied: (options.occupied ?? []).filter((route) => !route.obstructed),
  };
}

function orthogonalGeometry(
  context: OrthogonalContext,
  points: readonly Point[],
  clearance: number,
  blocked: boolean,
): RoutedConnection {
  const { center, radius, cards } = context;
  const contact = center ? orthogonalContact(points, center) : undefined;
  const curves = points.slice(1).map((point, index) => straightCurve(points[index], point));
  const placement = center
    ? {
        point: { ...center },
        width: captionSpace(center, cards) ?? 0,
        curve: Math.max(0, (contact?.segment ?? 1) - 1),
        t: contact?.amount ?? 0,
      }
    : undefined;

  const route = assemble(
    points,
    curves,
    cards,
    clearance,
    center ? "orthogonal-guide" : "orthogonal-auto",
    blocked,
    context.previous?.marker,
    GRAPH_CONNECTION_STYLE.orthogonal,
    placement,
  );

  const result = center ? orthogonalDiskGeometry(route, center, radius, contact?.point) : route;
  if (!result.obstructed) {
    orthogonalGuides.set(result, {
      guided: Boolean(center),
      radius,
      points: result.points,
      segment: contact?.segment ?? (route.marker?.curve ?? 0) + 1,
    });
  }

  return result;
}

function orthogonalDiskGeometry(
  route: RoutedConnection,
  center: Point,
  radius: number,
  attachment: Point | undefined,
): RoutedConnection {
  const left = Math.min(route.bounds.left, center.x - radius);
  const top = Math.min(route.bounds.top, center.y - radius);
  const right = Math.max(route.bounds.left + route.bounds.width, center.x + radius);
  const bottom = Math.max(route.bounds.top + route.bounds.height, center.y + radius);
  if (!Number.isFinite(right - left) || !Number.isFinite(bottom - top)) {
    throw new TypeError(ROUTE_BOUNDS_ERROR);
  }

  const result = {
    ...route,
    waypoint: { ...center },
    waypointRadius: radius,
    attachment: { ...(attachment ?? center) },
    bounds: { left, top, width: right - left, height: bottom - top },
  };
  ownedRoutes.add(result);
  return result;
}

function orthogonalRequest(context: OrthogonalContext, clearance: number): OrthogonalGuideRequest {
  const { start, end, center, radius, source, target } = context;
  const expanded = context.cards.map((card) => inflate(card, clearance));
  return {
    start,
    end,
    center,
    radius,
    obstacles: expanded,
    source: expanded.find((card) => card.id === source?.id),
    target: expanded.find((card) => card.id === target?.id),
    exit: { x: Math.max(start.x, source?.right ?? start.x) + clearance, y: start.y },
    entry: { x: Math.min(end.x, target?.left ?? end.x) - clearance, y: end.y },
    ...(context.occupied.length
      ? {
          penalty: (points: readonly Point[]) => orthogonalOverlap(points, context.occupied) * ROUTE_OVERLAP_COST,
        }
      : {}),
  };
}

function orthogonalOverlap(points: readonly Point[], occupied: readonly RoutedConnection[]): number {
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const candidate: RoutedConnection = {
    path: "",
    points,
    midpoint: points[0],
    captionMaxWidth: 0,
    obstructed: false,
    curves: points.slice(1).map((point, index) => straightCurve(points[index], point)),
    bounds: {
      left,
      top,
      width: Math.max(...points.map((point) => point.x)) - left,
      height: Math.max(...points.map((point) => point.y)) - top,
    },
  };
  ownedRoutes.add(candidate);
  return overlapLength(candidate, occupied);
}

function orthogonalCost(context: OrthogonalContext, route: RoutedConnection): number {
  return orthogonalPathCost(route.points) + overlapLength(route, context.occupied) * ROUTE_OVERLAP_COST;
}

function retainedOrthogonalRoute(context: OrthogonalContext): RoutedConnection | undefined {
  const { start, end, center, radius } = context;
  const previous =
    context.previous?.style === GRAPH_CONNECTION_STYLE.orthogonal ? orthogonalGuides.get(context.previous) : undefined;
  if (!previous || previous.radius !== radius || previous.guided !== Boolean(center)) {
    return undefined;
  }

  const old = previous.points;
  const sourceDelta = { x: start.x - old[0].x, y: start.y - old[0].y };
  const targetDelta = { x: end.x - old[old.length - 1].x, y: end.y - old[old.length - 1].y };
  const adapted = adaptGuides(old, sourceDelta, targetDelta);
  if (!adapted) {
    return undefined;
  }

  const points = center ? slideOrthogonalContact(adapted, center, radius, previous.segment) : adapted;
  const request = orthogonalRequest(context, PAINTED_ROUTE_CLEARANCE);
  const candidate = validOrthogonalGuide(points, request)
    ? points
    : validOrthogonalGuide(adapted, request)
      ? adapted
      : undefined;

  return candidate
    ? orthogonalGeometry(context, candidate, context.previous?.clearance ?? ROUTE_OBSTACLE_CLEARANCE, false)
    : undefined;
}

function orthogonalFallback(context: OrthogonalContext): RoutedConnection {
  const current = orthogonalRequest(context, ROUTE_OBSTACLE_CLEARANCE);
  const { start, end, center } = context;
  const y = center?.y ?? Math.min(start.y, end.y) - OUTER_DETOUR_MARGIN;
  const points = planOrthogonalGuide({
    ...current,
    radius: 0,
    obstacles: [],
    source: undefined,
    target: undefined,
    penalty: undefined,
  }) ?? [start, current.exit, { x: current.exit.x, y }, { x: current.entry.x, y }, current.entry, end];
  return orthogonalGeometry(context, points, 0, true);
}

function slideOrthogonalContact(
  input: readonly Point[],
  center: Point,
  radius: number,
  segment: number,
): readonly Point[] {
  const points = input.map((point) => ({ ...point }));
  if (segment <= 1 || segment >= points.length - 1) {
    return points;
  }

  const before = points[segment - 1];
  const after = points[segment];
  const axis = before.x === after.x ? ROUTE_AXIS.x : ROUTE_AXIS.y;
  const along = axis === ROUTE_AXIS.x ? ROUTE_AXIS.y : ROUTE_AXIS.x;
  const low = Math.min(before[along], after[along]);
  const high = Math.max(before[along], after[along]);
  const distance = Math.max(low - center[along], center[along] - high, 0);
  if (distance > radius + EPSILON) {
    return points;
  }

  const reach = radius ? radius * Math.sqrt(Math.max(0, 1 - (distance / radius) ** 2)) : 0;
  const allowedLow = center[axis] - reach;
  const allowedHigh = center[axis] + reach;

  const preferredLow = Math.min(points[segment - 2][axis], points[segment + 1][axis]);
  const preferredHigh = Math.max(points[segment - 2][axis], points[segment + 1][axis]);
  const overlapLow = Math.max(allowedLow, preferredLow);
  const overlapHigh = Math.min(allowedHigh, preferredHigh);
  const value =
    overlapLow <= overlapHigh
      ? Math.max(overlapLow, Math.min(before[axis], overlapHigh))
      : allowedLow > preferredHigh
        ? allowedLow
        : allowedHigh;
  before[axis] = after[axis] = value;
  return points;
}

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

function curvedRoute(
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
  if (waypoint && cards.some((card) => inside(waypoint, card))) {
    return fitSpline(search, anchors, FULL_SPLINE_TENSION, 0, true)!;
  }

  const retained = retainedSpline(search);
  if (retained && overlapLength(retained, occupied) <= SPLINE_RETENTION.maximumOverlap) {
    return retained;
  }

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
    knots.every((point) => point.y === start.y) &&
    knots.every((point, index) => !index || point.x >= knots[index - 1].x);
  return axis || !curves.some(straightSection);
}

function solveSpline(
  search: SplineSearch,
  knots: readonly Point[],
  clearance: number,
  tensions: readonly number[],
): RoutedConnection | undefined {
  const { options, occupied, waypoint } = search;
  const cost = (route: RoutedConnection): number =>
    routeLength(route) + overlapLength(route, occupied) * ROUTE_OVERLAP_COST;
  for (const form of splineForms(knots, waypoint)) {
    for (const lane of splineLanes(form, waypoint, occupied.length > 0, options.laneKey)) {
      for (const tension of tensions) {
        const candidate = fitSpline(search, lane, tension, clearance);
        if (!candidate) {
          continue;
        }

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
    } else {
      ++index;
    }
  }

  return candidate;
}

function splineForms(knots: readonly Point[], waypoint: Point | undefined): readonly (readonly Point[])[] {
  if (waypoint || knots.length < MINIMUM_SIMPLIFIABLE_KNOTS) {
    return [knots];
  }

  const first = knots[1].y === knots[0].y;
  const last = knots[knots.length - 2].y === knots[knots.length - 1].y;
  const forms: (readonly Point[])[] = [];
  if (first && last) {
    forms.push(knots.filter((_, index) => index !== 1 && index !== knots.length - 2));
  }

  if (first) {
    forms.push(knots.filter((_, index) => index !== 1));
  }

  if (last) {
    forms.push(knots.filter((_, index) => index !== knots.length - 2));
  }

  forms.push(knots);

  const guarded: Point[] = [knots[0]];
  for (let index = 1; index < knots.length; ++index) {
    const start = knots[index - 1];
    const end = knots[index];
    const length = euclidean(start, end);
    if (length > SPLINE_SEGMENT_GUARDS.minimumLength) {
      const offset = SPLINE_SEGMENT_GUARDS.endpointOffset;
      guarded.push(towards(start, end, offset), towards(end, start, offset));
    }

    guarded.push(end);
  }

  if (guarded.length > knots.length) {
    forms.push(guarded);
  }

  return forms;
}

function retainedSpline(search: SplineSearch): RoutedConnection | undefined {
  const { start, end, waypoint } = search;
  const { previous } = search.options;
  const state = previous?.style === GRAPH_CONNECTION_STYLE.curved ? manualSplines.get(previous) : undefined;
  if (!state || state.guided !== Boolean(waypoint)) {
    return undefined;
  }

  const relative = waypoint
    ? euclidean(state.origin, waypoint)
    : Math.hypot(
        start.x - state.origin.x - end.x + state.endpoint.x,
        start.y - state.origin.y - end.y + state.endpoint.y,
      );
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
  const move = (point: Point): Point =>
    common ? { x: point.x + sourceDelta.x, y: point.y + sourceDelta.y } : { ...point };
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

function splineLanes(
  knots: readonly Point[],
  waypoint: Point | undefined,
  occupied: boolean,
  laneKey = "",
): readonly (readonly Point[])[] {
  const candidates = [knots];
  if (waypoint || !occupied) {
    return candidates;
  }

  const sign = [...laneKey].reduce((sum, character) => sum + character.codePointAt(0)!, 0) % 2 ? 1 : -1;
  const start = knots[0];
  const end = knots[knots.length - 1];
  for (const offset of SPLINE_LANE_OFFSETS) {
    const lane = sign * offset;
    if (knots.length === 2) {
      const length = euclidean(start, end) || 1;
      candidates.push([
        start,
        {
          x: start.x / 2 + end.x / 2 - ((end.y - start.y) / length) * lane,
          y: start.y / 2 + end.y / 2 + ((end.x - start.x) / length) * lane,
        },
        end,
      ]);
      continue;
    }

    for (const axis of [ROUTE_AXIS.x, ROUTE_AXIS.y]) {
      candidates.push(
        knots.map((point, index) =>
          !index || index === knots.length - 1 ? point : { ...point, [axis]: point[axis] + lane },
        ),
      );
    }
  }

  return candidates;
}

function splineCorridors(
  start: Point,
  end: Point,
  exit: Point,
  entry: Point,
  cards: readonly Rect[],
  waypoint?: Point,
): readonly (readonly Point[])[] {
  if (!waypoint) {
    const middle = searchRoute(exit, entry, cards, true);
    const candidates = middle ? [removeDuplicates([start, ...middle, end])] : [];
    for (const y of [
      Math.min(start.y, end.y, ...cards.map((card) => card.top)) - OUTER_DETOUR_MARGIN,
      Math.max(start.y, end.y, ...cards.map((card) => card.bottom)) + OUTER_DETOUR_MARGIN,
    ]) {
      candidates.push(removeDuplicates([start, exit, { x: exit.x, y }, { x: entry.x, y }, entry, end]));
    }

    return candidates;
  }

  const first = searchRoute(exit, waypoint, cards, true);
  const second = searchRoute(waypoint, entry, cards, true);
  if (!first || !second) {
    return [];
  }

  const candidates = [removeDuplicates([start, ...first, ...second.slice(1), end])];
  const alternateSecond = searchRoute(waypoint, entry, [...cards, ...corridorReservations(first, true)], true);
  if (alternateSecond) {
    candidates.push(removeDuplicates([start, ...first, ...alternateSecond.slice(1), end]));
  }

  const alternateFirst = searchRoute(exit, waypoint, [...cards, ...corridorReservations(second, false)], true);
  if (alternateFirst) {
    candidates.push(removeDuplicates([start, ...alternateFirst, ...second.slice(1), end]));
  }

  return [...candidates, ...horizontalGuideDetours(start, end, exit, entry, waypoint, first, second)];
}

function horizontalGuideDetours(
  start: Point,
  end: Point,
  exit: Point,
  entry: Point,
  waypoint: Point,
  first: readonly Point[],
  second: readonly Point[],
): readonly (readonly Point[])[] {
  const candidates: (readonly Point[])[] = [];
  if (start.y === waypoint.y && end.y === waypoint.y) {
    for (const offset of HORIZONTAL_GUIDE_DETOURS) {
      if (waypoint.x >= end.x) {
        candidates.push(
          removeDuplicates([
            start,
            ...first,
            { x: waypoint.x, y: waypoint.y + offset },
            { x: entry.x, y: waypoint.y + offset },
            entry,
            end,
          ]),
        );
      }

      if (waypoint.x <= start.x) {
        candidates.push(
          removeDuplicates([
            start,
            exit,
            { x: exit.x, y: waypoint.y + offset },
            { x: waypoint.x, y: waypoint.y + offset },
            waypoint,
            ...second.slice(1),
            end,
          ]),
        );
      }
    }
  }

  return candidates;
}

function clampedSpline(
  knots: readonly Point[],
  terminalSpeed: number,
  compactAutomatic = false,
): readonly RouteCubic[] {
  if (knots.length < 2) {
    return [straightCurve(knots[0], knots[0])];
  }

  const intervals = knots.slice(1).map((point, index) =>
    Math.sqrt(Math.max(SPLINE_INTERVAL_DISTANCE_FLOOR, euclidean(knots[index], point))),
  );
  const derivatives = splineTerminalDerivatives(knots, intervals, terminalSpeed, compactAutomatic);
  solveSplineInterior(knots, intervals, derivatives);

  const curves = knots.slice(1).map((end, index) => ({
    start: knots[index],
    control1: {
      x: knots[index].x + (derivatives[index].x / 3) * intervals[index],
      y: knots[index].y + (derivatives[index].y / 3) * intervals[index],
    },
    control2: {
      x: end.x - (derivatives[index + 1].x / 3) * intervals[index],
      y: end.y - (derivatives[index + 1].y / 3) * intervals[index],
    },
    end,
  }));

  for (const curve of curves) {
    validatePoint(curve.control1);
    validatePoint(curve.control2);
  }

  return curves;
}

function splineTerminalDerivatives(
  knots: readonly Point[],
  intervals: readonly number[],
  terminalSpeed: number,
  compactAutomatic: boolean,
): Point[] {
  const derivatives = knots.map(() => ({ x: 0, y: 0 }));
  const last = knots.length - 1;
  const horizontal = knots[last].x - knots[0].x;
  const vertical = Math.abs(knots[last].y - knots[0].y);
  const { compactDistanceRatio, compactVerticalRatio, compactVerticalLimit, minimum, distanceRatio } =
    SPLINE_ENDPOINT_REACH;
  const compactReach =
    compactAutomatic && knots.length === 2
      ? compactDistanceRatio * Math.hypot(horizontal, Math.min(compactVerticalLimit, vertical * compactVerticalRatio))
      : Infinity;
  const terminalReach = Math.min(Math.max(minimum, euclidean(knots[0], knots[last]) * distanceRatio), compactReach);

  derivatives[0] = {
    x: ((Math.min(euclidean(knots[0], knots[1]) / 3, terminalReach) * 3) / intervals[0]) * terminalSpeed,
    y: 0,
  };
  derivatives[last] = {
    x:
      ((Math.min(euclidean(knots[last - 1], knots[last]) / 3, terminalReach) * 3) / intervals[last - 1]) *
      terminalSpeed,
    y: 0,
  };
  return derivatives;
}

function solveSplineInterior(knots: readonly Point[], intervals: readonly number[], derivatives: Point[]): void {
  const last = knots.length - 1;
  const diagonal = new Array<number>(knots.length).fill(0);
  const upper = new Array<number>(knots.length).fill(0);
  const values = knots.map(() => ({ x: 0, y: 0 }));
  for (let index = 1; index < last; ++index) {
    const before = intervals[index - 1];
    const after = intervals[index];
    const beforeWeight = before / (before + after);
    const afterWeight = after / (before + after);
    const lower = afterWeight / 2;
    diagonal[index] = 1;
    upper[index] = beforeWeight / 2;
    values[index] = {
      x:
        INTERIOR_SLOPE_WEIGHT *
        (afterWeight * ((knots[index].x - knots[index - 1].x) / before) +
          beforeWeight * ((knots[index + 1].x - knots[index].x) / after)),
      y:
        INTERIOR_SLOPE_WEIGHT *
        (afterWeight * ((knots[index].y - knots[index - 1].y) / before) +
          beforeWeight * ((knots[index + 1].y - knots[index].y) / after)),
    };
    if (index === 1) {
      values[index].x -= lower * derivatives[0].x;
    } else {
      const factor = lower / diagonal[index - 1];
      diagonal[index] -= factor * upper[index - 1];
      values[index].x -= factor * values[index - 1].x;
      values[index].y -= factor * values[index - 1].y;
    }
  }

  for (let index = last - 1; index > 0; --index) {
    derivatives[index] = {
      x: (values[index].x - upper[index] * derivatives[index + 1].x) / diagonal[index],
      y: (values[index].y - upper[index] * derivatives[index + 1].y) / diagonal[index],
    };
  }
}

function reasonableSpline(curves: readonly RouteCubic[], knots: readonly Point[], automatic = false): boolean {
  const left = Math.min(...knots.map((point) => point.x));
  const right = Math.max(...knots.map((point) => point.x));
  const top = Math.min(...knots.map((point) => point.y));
  const bottom = Math.max(...knots.map((point) => point.y));
  const { minimumOvershoot, automaticOvershootRatio, horizontalGuideOvershootRatio, verticalGuideOvershootRatio } =
    SPLINE_BOUNDS;
  const corridorBow =
    automatic && knots.length > 2 ? Math.max(right - left, bottom - top) * SPLINE_BOUNDS.corridorBowRatio : 0;
  const horizontal = Math.max(
    minimumOvershoot,
    (right - left) * (automatic ? automaticOvershootRatio : horizontalGuideOvershootRatio),
    corridorBow,
  );
  const vertical = Math.max(
    minimumOvershoot,
    (bottom - top) * (automatic ? automaticOvershootRatio : verticalGuideOvershootRatio),
    corridorBow,
  );
  const samples: Point[] = [];

  for (const [index, curve] of curves.entries()) {
    if (index > 0) {
      const before = curves[index - 1];
      const scale = Math.min(euclidean(before.start, before.end), euclidean(curve.start, curve.end));
      if (
        euclidean(before.control2, before.end) <= scale * SPLINE_MINIMUM_HANDLE_RATIO ||
        euclidean(curve.start, curve.control1) <= scale * SPLINE_MINIMUM_HANDLE_RATIO
      ) {
        return false;
      }
    }

    const points = flattenCurve(curve);
    if (
      !points ||
      !points.every(
        (point) =>
          Number.isFinite(point.x) &&
          Number.isFinite(point.y) &&
          point.x >= left - horizontal &&
          point.x <= right + horizontal &&
          point.y >= top - vertical &&
          point.y <= bottom + vertical,
      )
    ) {
      return false;
    }

    samples.push(...points.slice(samples.length ? 1 : 0));
  }

  return !splineCrossesItself(samples);
}

function splineCrossesItself(samples: readonly Point[]): boolean {
  for (let first = 1; first < samples.length; ++first) {
    const a = samples[first - 1];
    const b = samples[first];
    for (let second = first + 2; second < samples.length; ++second) {
      const c = samples[second - 1];
      const d = samples[second];
      if (
        Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
        Math.min(a.x, b.x) > Math.max(c.x, d.x) ||
        Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
        Math.min(a.y, b.y) > Math.max(c.y, d.y)
      ) {
        continue;
      }

      const cross = (start: Point, end: Point, point: Point): number =>
        (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x);
      const opposite = (one: number, two: number): boolean =>
        (one > SEGMENT_CROSS_PRODUCT_TOLERANCE && two < -SEGMENT_CROSS_PRODUCT_TOLERANCE) ||
        (one < -SEGMENT_CROSS_PRODUCT_TOLERANCE && two > SEGMENT_CROSS_PRODUCT_TOLERANCE);
      if (opposite(cross(a, b, c), cross(a, b, d)) && opposite(cross(c, d, a), cross(c, d, b))) {
        return true;
      }
    }
  }

  return false;
}

function corridorReservations(points: readonly Point[], guideAtEnd: boolean): readonly Rect[] {
  const { endpointGap, padding } = GUIDE_RESERVATION;
  const reservations: Rect[] = [];
  for (let index = 1; index < points.length; ++index) {
    let start = points[index - 1];
    let end = points[index];
    if (guideAtEnd && index === points.length - 1) {
      if (euclidean(start, end) <= endpointGap) {
        continue;
      }

      end = towards(end, start, endpointGap);
    } else if (!guideAtEnd && index === 1) {
      if (euclidean(start, end) <= endpointGap) {
        continue;
      }

      start = towards(start, end, endpointGap);
    }

    reservations.push(
      rectangle({
        id: `${SPLINE_RESERVATION_ID_PREFIX}${index}`,
        left: Math.min(start.x, end.x) - padding,
        top: Math.min(start.y, end.y) - padding,
        width: Math.abs(end.x - start.x) + padding * 2,
        height: Math.abs(end.y - start.y) + padding * 2,
      }),
    );
  }

  return reservations;
}

function searchRoute(start: Point, end: Point, cards: readonly Rect[], diagonal = false): readonly Point[] | undefined {
  if (diagonal && clearLine(start, end, cards)) {
    return [start, end];
  }

  const points = routeSearchPoints(start, end, cards);
  if (samePoint(start, end)) {
    return [start, end];
  }

  return findRoutePath(points, cards, diagonal);
}

function findRoutePath(points: readonly Point[], cards: readonly Rect[], diagonal: boolean) {
  const [start, end] = points;
  const goal = 1;
  const distances = new Array<number>(points.length).fill(Infinity);
  const previous = new Map<number, { readonly index: number; readonly link: Link }>();
  const open = new Set([0]);
  const closed = new Set<number>();
  distances[0] = 0;

  while (open.size) {
    const current = nearestSearchVertex(open, distances, points, end, diagonal);
    if (current === goal) {
      return reconstructSearchRoute(start, current, previous);
    }

    if (current < 0) {
      break;
    }

    open.delete(current);
    closed.add(current);

    for (let next = 0; next < points.length; ++next) {
      if (closed.has(next)) {
        continue;
      }

      const minimum =
        distances[current] +
        (diagonal ? euclidean(points[current], points[next]) : distance(points[current], points[next]));
      if (minimum >= distances[next]) {
        continue;
      }

      const link = visibleLink(points[current], points[next], cards, diagonal);
      if (!link || distances[current] + link.cost >= distances[next]) {
        continue;
      }

      distances[next] = distances[current] + link.cost;
      previous.set(next, { index: current, link });
      open.add(next);
    }
  }

  return undefined;
}

function routeSearchPoints(start: Point, end: Point, cards: readonly Rect[]): readonly Point[] {
  // Corners provide sparse detours; cap local obstacles instead of constructing a coordinate-product grid.
  const nearest = [...cards].sort(
    (left, right) => detourDistance(left, start, end) - detourDistance(right, start, end) || compareRects(left, right),
  );
  const active = nearest.slice(0, SEARCH_OBSTACLES);
  const left = Math.min(start.x, end.x, ...cards.map((card) => card.left)) - OUTER_DETOUR_MARGIN;
  const right = Math.max(start.x, end.x, ...cards.map((card) => card.right)) + OUTER_DETOUR_MARGIN;
  const top = Math.min(start.y, end.y, ...cards.map((card) => card.top)) - OUTER_DETOUR_MARGIN;
  const bottom = Math.max(start.y, end.y, ...cards.map((card) => card.bottom)) + OUTER_DETOUR_MARGIN;
  return uniquePoints([
    start,
    end,
    { x: left, y: top },
    { x: right, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
    ...active.flatMap((card) => [
      { x: card.left, y: card.top },
      { x: card.right, y: card.top },
      { x: card.left, y: card.bottom },
      { x: card.right, y: card.bottom },
    ]),
  ]).filter((point, index) => index < 2 || !cards.some((card) => inside(point, card)));
}

function nearestSearchVertex(
  open: ReadonlySet<number>,
  distances: readonly number[],
  points: readonly Point[],
  end: Point,
  diagonal: boolean,
): number {
  let current = -1;
  let score = Infinity;
  for (const index of open) {
    const estimate = distances[index] + (diagonal ? euclidean(points[index], end) : distance(points[index], end));
    if (estimate < score || (estimate === score && index < current)) {
      current = index;
      score = estimate;
    }
  }

  return current;
}

function reconstructSearchRoute(
  start: Point,
  current: number,
  previous: ReadonlyMap<number, { readonly index: number; readonly link: Link }>,
): readonly Point[] {
  const route: Point[] = [];
  while (previous.has(current)) {
    const step = previous.get(current)!;
    route.unshift(...step.link.points.slice(1));
    current = step.index;
  }

  route.unshift(start);
  return simplify(route);
}

function visibleLink(start: Point, end: Point, cards: readonly Rect[], diagonal = false): Link | undefined {
  if (diagonal) {
    return clearLine(start, end, cards) ? { points: [start, end], cost: euclidean(start, end) } : undefined;
  }

  const candidates = [
    simplify([start, { x: end.x, y: start.y }, end]),
    simplify([start, { x: start.x, y: end.y }, end]),
  ];
  for (const points of candidates) {
    if (clearPath(points, cards)) {
      return { points, cost: pathCost(points) };
    }
  }

  return undefined;
}

function clearPath(points: readonly Point[], cards: readonly Rect[]): boolean {
  for (let index = 1; index < points.length; ++index) {
    if (!clearSegment(points[index - 1], points[index], cards)) {
      return false;
    }
  }

  return true;
}

function clearSegment(start: Point, end: Point, cards: readonly Rect[], portalOwner?: string): boolean {
  return !cards.some((card) => card.id !== portalOwner && penetrates(start, end, card));
}

function penetrates(start: Point, end: Point, card: Rect): boolean {
  // An inflated boundary has room for a stroke; an actual card boundary does not.
  const inset = card.clearance > 0 ? EPSILON : -EPSILON;
  if (start.y === end.y) {
    return (
      start.y > card.top + inset &&
      start.y < card.bottom - inset &&
      Math.max(start.x, end.x) > card.left + EPSILON &&
      Math.min(start.x, end.x) < card.right - EPSILON
    );
  }

  return (
    start.x > card.left + inset &&
    start.x < card.right - inset &&
    Math.max(start.y, end.y) > card.top + EPSILON &&
    Math.min(start.y, end.y) < card.bottom - EPSILON
  );
}

function inside(point: Point, card: Rect): boolean {
  return (
    point.x > card.left + EPSILON &&
    point.x < card.right - EPSILON &&
    point.y > card.top + EPSILON &&
    point.y < card.bottom - EPSILON
  );
}

function rectangle(card: RouteObstacle): Rect {
  validatePoint({ x: card.left, y: card.top });
  if (
    !Number.isFinite(card.width) ||
    !Number.isFinite(card.height) ||
    card.width < 0 ||
    card.height < 0 ||
    !Number.isFinite(card.left + card.width) ||
    !Number.isFinite(card.top + card.height)
  ) {
    throw new TypeError("Route obstacles need finite, nonnegative bounds.");
  }

  return { ...card, right: card.left + card.width, bottom: card.top + card.height, clearance: 0 };
}

function inflate(card: Rect, clearance: number): Rect {
  return {
    ...card,
    left: card.left - clearance,
    top: card.top - clearance,
    width: card.width + clearance * 2,
    height: card.height + clearance * 2,
    right: card.right + clearance,
    bottom: card.bottom + clearance,
    clearance,
  };
}

function compareRects(left: Rect, right: Rect): number {
  return (
    left.left - right.left ||
    left.top - right.top ||
    left.width - right.width ||
    left.height - right.height ||
    (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
  );
}

function detourDistance(card: Rect, start: Point, end: Point): number {
  const center = { x: card.left / 2 + card.right / 2, y: card.top / 2 + card.bottom / 2 };
  return distance(start, center) + distance(center, end);
}

function simplify(points: readonly Point[]): Point[] {
  const unique = removeDuplicates(points);
  return unique.filter(
    (point, index) =>
      index === 0 || index === unique.length - 1 || !collinear(unique[index - 1], point, unique[index + 1]),
  );
}

function removeDuplicates(points: readonly Point[]): Point[] {
  return points
    .filter((point, index) => index === 0 || !samePoint(point, points[index - 1]))
    .map((point) => ({ ...point }));
}

function uniquePoints(points: readonly Point[]): Point[] {
  const seen = new Set<string>();
  return points.filter((point) => {
    const key = `${point.x}:${point.y}`;
    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function collinear(start: Point, middle: Point, end: Point): boolean {
  return (start.x === middle.x && middle.x === end.x) || (start.y === middle.y && middle.y === end.y);
}

function samePoint(left: Point, right: Point): boolean {
  return left.x === right.x && left.y === right.y;
}

function distance(start: Point, end: Point): number {
  return Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
}

function pathCost(points: readonly Point[]): number {
  return points.reduce(
    (cost, point, index) => cost + (index ? distance(points[index - 1], point) : 0),
    Math.max(0, points.length - 2) * SEARCH_BEND_COST,
  );
}

function towards(start: Point, end: Point, amount: number): Point {
  const length = euclidean(start, end);
  if (!length || !amount) {
    return { ...start };
  }

  return { x: start.x + ((end.x - start.x) / length) * amount, y: start.y + ((end.y - start.y) / length) * amount };
}

function validatePoint(point: Point): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new TypeError("Route anchors need finite coordinates.");
  }
}

/** Translates existing geometry without changing its corridor or marker parameter.
 * @param route Geometry produced by this module.
 * @param delta World-space displacement applied to every coordinate.
 * @returns Detached translated geometry; the next routing pass validates its card clearance.
 * @throws {TypeError} If the displacement contains nonfinite coordinates.
 */
export function translateRoutedConnection(route: RoutedConnection, delta: Point): RoutedConnection {
  validatePoint(delta);

  const move = (point: Point): Point => ({ x: point.x + delta.x, y: point.y + delta.y });
  let coordinate = 0;
  const path = route.path.replace(SVG_COORDINATE_PATTERN, (value) => {
    const offset = coordinate++ % 2 === 0 ? delta.x : delta.y;
    return String(Number(value) + offset);
  });

  const translated: RoutedConnection = {
    ...route,
    path,
    points: route.points.map(move),
    midpoint: move(route.midpoint),
    ...(route.waypoint ? { waypoint: move(route.waypoint) } : {}),
    ...(route.attachment ? { attachment: move(route.attachment) } : {}),
    bounds: { ...route.bounds, left: route.bounds.left + delta.x, top: route.bounds.top + delta.y },
    ...(route.curves
      ? {
          curves: route.curves.map((curve) => ({
            start: move(curve.start),
            control1: move(curve.control1),
            control2: move(curve.control2),
            end: move(curve.end),
          })),
        }
      : {}),
  };

  ownedRoutes.add(translated);
  translateRouteState(route, translated, move);
  return translated;
}

function translateRouteState(
  route: RoutedConnection,
  translated: RoutedConnection,
  move: (point: Point) => Point,
): void {
  const origin = retentionOrigins.get(route);
  if (origin) {
    retentionOrigins.set(translated, { start: move(origin.start), end: move(origin.end) });
  }

  const guide = orthogonalGuides.get(route);
  if (guide) {
    orthogonalGuides.set(translated, { ...guide, points: guide.points.map(move) });
  }

  const spline = manualSplines.get(route);
  if (spline) {
    manualSplines.set(translated, {
      ...spline,
      knots: spline.knots.map(move),
      origin: move(spline.origin),
      endpoint: move(spline.endpoint),
    });
  }

  const influence = flowInfluences.get(route);
  if (influence !== undefined) {
    flowInfluences.set(translated, influence);
  }
}

/** Flattened soft reservation, independent of reservation input order. */
interface Reservation {
  readonly points: readonly Point[];
  readonly bounds: GraphRect;
  readonly segments: readonly ReservedSegment[];
}

/** Prepared short segment used to compare nearby route corridors. */
interface ReservedSegment {
  readonly start: Point;
  readonly end: Point;
  readonly length: number;
  readonly direction: Point;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function adaptGuides(points: readonly Point[], sourceDelta: Point, targetDelta: Point): readonly Point[] | undefined {
  const adapted = points.map((point) => ({ ...point }));
  for (const axis of [ROUTE_AXIS.x, ROUTE_AXIS.y]) {
    let first = 0;
    while (first < points.length) {
      let last = first;
      while (last + 1 < points.length && points[last + 1][axis] === points[first][axis]) {
        ++last;
      }

      const sourceAttached = first < 2;
      const targetAttached = last >= points.length - 2;
      if (sourceAttached && targetAttached && sourceDelta[axis] !== targetDelta[axis]) {
        return undefined;
      }

      const delta = sourceAttached ? sourceDelta[axis] : targetAttached ? targetDelta[axis] : 0;
      for (let index = first; index <= last; ++index) {
        adapted[index][axis] += delta;
      }

      first = last + 1;
    }
  }

  for (let index = 1; index < points.length; ++index) {
    const before = points[index - 1];
    const after = points[index];
    if (
      (after.x - before.x) * (adapted[index].x - adapted[index - 1].x) < 0 ||
      (after.y - before.y) * (adapted[index].y - adapted[index - 1].y) < 0
    ) {
      return undefined;
    }
  }

  return adapted;
}

function straightCurve(start: Point, end: Point): RouteCubic {
  return { start, control1: interpolate(start, end, 1 / 3), control2: interpolate(start, end, 2 / 3), end };
}

function straightSection(curve: RouteCubic): boolean {
  const dx = curve.end.x - curve.start.x;
  const dy = curve.end.y - curve.start.y;
  const { squaredLengthFloor, ratio } = STRAIGHT_SECTION_TOLERANCE;
  const tolerance = Math.max(squaredLengthFloor, dx * dx + dy * dy) * ratio;
  return (
    Math.abs(dx * (curve.control1.y - curve.start.y) - dy * (curve.control1.x - curve.start.x)) <= tolerance &&
    Math.abs(dx * (curve.control2.y - curve.start.y) - dy * (curve.control2.x - curve.start.x)) <= tolerance
  );
}

function clearRenderedCurves(
  curves: readonly RouteCubic[],
  cards: readonly Rect[],
  sourceId: string,
  targetId?: string,
): boolean {
  const painted = paintedBounds(cards);
  return curves.every((curve, index) => {
    const bounds = cubicBounds(curve);
    const nearby = painted.filter((card) => rectanglesMeet(bounds, card));
    if (!nearby.length) {
      return true;
    }

    const samples = flattenCurve(curve);
    if (!samples) {
      return false;
    }

    return nearby.every((card) => {
      let sourceExit = 0;
      let targetEntry = samples.length;
      if (index === 0 && card.id === sourceId && inside(samples[0], card)) {
        sourceExit = firstOutsideSample(samples, card);
      }

      if (index === curves.length - 1 && card.id === targetId && inside(samples[samples.length - 1], card)) {
        targetEntry = samples.length - 1;
        while (targetEntry > 0 && inside(samples[targetEntry - 1], card)) {
          --targetEntry;
        }
      }

      return samples.every((point, next) => {
        if (!next || !lineHits(samples[next - 1], point, card)) {
          return true;
        }

        const from = samples[next - 1];
        const sourceRail = next <= sourceExit && Math.min(from.x, point.x) >= curves[0].start.x - EPSILON;
        const targetRail =
          next >= targetEntry && Math.max(from.x, point.x) <= curves[curves.length - 1].end.x + EPSILON;
        return sourceRail || targetRail;
      });
    });
  });
}

function firstOutsideSample(samples: readonly Point[], card: Rect): number {
  const index = samples.findIndex((point) => !inside(point, card));
  return index < 0 ? samples.length : index;
}

function assemble(
  points: readonly Point[],
  curves: readonly RouteCubic[],
  cards: readonly Rect[],
  clearance: number,
  topology: string,
  obstructed: boolean,
  retainedMarker?: RoutedConnection["marker"],
  style: GraphConnectionStyle = GRAPH_CONNECTION_STYLE.curved,
  forcedPlacement?: { readonly point: Point; readonly width: number; readonly curve: number; readonly t: number },
): RoutedConnection {
  const start = points[0];
  const end = points[points.length - 1];
  const path = routePath(points, curves, style);
  const placement = forcedPlacement ?? curveMarker(curves, cards, retainedMarker);

  const extent = [start, end, ...curves.flatMap((curve) => [curve.start, curve.control1, curve.control2, curve.end])];
  const left = Math.min(...extent.map((point) => point.x));
  const right = Math.max(...extent.map((point) => point.x));
  const top = Math.min(...extent.map((point) => point.y));
  const bottom = Math.max(...extent.map((point) => point.y));
  if (!Number.isFinite(right - left) || !Number.isFinite(bottom - top)) {
    throw new TypeError(ROUTE_BOUNDS_ERROR);
  }

  const route: RoutedConnection = {
    style,
    path,
    midpoint: placement?.point ?? { x: start.x / 2 + end.x / 2, y: start.y / 2 + end.y / 2 },
    captionMaxWidth: obstructed ? 0 : (placement?.width ?? 0),
    bounds: { left, top, width: right - left, height: bottom - top },
    points: points.map((point) => ({ ...point })),
    curves: curves.map((curve) => ({
      start: { ...curve.start },
      control1: { ...curve.control1 },
      control2: { ...curve.control2 },
      end: { ...curve.end },
    })),
    topology,
    clearance,
    ...(placement ? { marker: { curve: placement.curve, t: placement.t } } : {}),
    obstructed: obstructed || !placement,
  };

  ownedRoutes.add(route);
  retentionOrigins.set(route, { start: { ...start }, end: { ...end } });
  return route;
}

function routePath(points: readonly Point[], curves: readonly RouteCubic[], style: GraphConnectionStyle): string {
  const start = points[0];
  let path = `${ROUTE_COMMAND.move} ${start.x} ${start.y}`;
  const entireAxis =
    curves.length > 0 &&
    (curves.every((curve) =>
      [curve.start, curve.control1, curve.control2, curve.end].every((point) => point.y === start.y),
    ) ||
      curves.every((curve) =>
        [curve.start, curve.control1, curve.control2, curve.end].every((point) => point.x === start.x),
      ));

  if (style === GRAPH_CONNECTION_STYLE.orthogonal) {
    for (const point of points.slice(1)) {
      path += ` ${ROUTE_COMMAND.line} ${point.x} ${point.y}`;
    }
  } else if (entireAxis) {
    for (const curve of curves) {
      path += ` ${ROUTE_COMMAND.line} ${curve.end.x} ${curve.end.y}`;
    }
  } else {
    for (const curve of curves) {
      path +=
        ` ${ROUTE_COMMAND.cubic} ${curve.control1.x} ${curve.control1.y} ${curve.control2.x} ${curve.control2.y}` +
        ` ${curve.end.x} ${curve.end.y}`;
    }
  }

  return path;
}

function paintedBounds(cards: readonly Rect[]): readonly Rect[] {
  let painted = paintedCache.get(cards);
  if (!painted) {
    painted = cards.map((card) => inflate(card, PAINTED_ROUTE_CLEARANCE));
    paintedCache.set(cards, painted);
  }

  return painted;
}

function curveMarker(
  curves: readonly RouteCubic[],
  cards: readonly Rect[],
  previous?: RoutedConnection["marker"],
): { point: Point; width: number; curve: number; t: number } | undefined {
  const retained = retainedCurveMarker(curves, cards, previous);
  if (retained) {
    return retained;
  }

  const lengths = curves.map((curve) => curveLength(curve));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  for (const margin of CAPTION_VERTICAL_MARGINS) {
    let distanceBefore = 0;
    let best: { point: Point; width: number; curve: number; t: number } | undefined;
    let bestScore = -Infinity;
    for (const [index, curve] of curves.entries()) {
      for (let step = 1; step < CAPTION_SEARCH_STEPS; ++step) {
        const t = step / CAPTION_SEARCH_STEPS;
        const point = cubicPoint(curve, t);
        const preferredWidth = captionSpace(point, cards, margin);
        if (preferredWidth === undefined) {
          continue;
        }

        // Breathing room chooses the point; the normal safe box determines visible text capacity.
        const width = margin === CAPTION_VERTICAL_MARGIN ? preferredWidth : captionSpace(point, cards)!;
        const tangent = cubicTangent(curve, t);
        const horizontal = Math.abs(tangent.x) / (Math.hypot(tangent.x, tangent.y) || 1);
        const score =
          preferredWidth * CAPTION_SCORE_WEIGHTS.width +
          horizontal * CAPTION_SCORE_WEIGHTS.horizontal -
          Math.abs(distanceBefore + lengths[index] * t - total / 2) * CAPTION_SCORE_WEIGHTS.centerDistance;
        if (score > bestScore) {
          bestScore = score;
          best = { point, width, curve: index, t };
        }
      }

      distanceBefore += lengths[index];
    }

    if (best) {
      return best;
    }
  }

  return undefined;
}

function retainedCurveMarker(
  curves: readonly RouteCubic[],
  cards: readonly Rect[],
  previous: RoutedConnection["marker"],
) {
  if (!previous || !curves[previous.curve] || !(previous.t >= 0 && previous.t <= 1)) {
    return undefined;
  }

  const point = cubicPoint(curves[previous.curve], previous.t);
  const width = captionSpace(point, cards);
  return width === undefined ? undefined : { point, width, ...previous };
}

function captionSpace(
  point: Point,
  cards: readonly Rect[],
  verticalMargin: number = CAPTION_VERTICAL_MARGIN,
): number | undefined {
  const horizontalMargin =
    CAPTION_HORIZONTAL_MARGIN + (verticalMargin > CAPTION_VERTICAL_MARGIN ? CAPTION_EXTRA_HORIZONTAL_MARGIN : 0);
  let left = point.x - GRAPH_CAPTION_MAX_WIDTH / 2;
  let right = point.x + GRAPH_CAPTION_MAX_WIDTH / 2;
  for (const card of cards) {
    if (point.y <= card.top - verticalMargin || point.y >= card.bottom + verticalMargin) {
      continue;
    }

    if (point.x >= card.right + horizontalMargin) {
      left = Math.max(left, card.right + horizontalMargin);
    } else if (point.x <= card.left - horizontalMargin) {
      right = Math.min(right, card.left - horizontalMargin);
    } else {
      return undefined;
    }
  }

  return Math.max(0, Math.min(GRAPH_CAPTION_MAX_WIDTH, 2 * Math.min(point.x - left, right - point.x)));
}

function reservation(route: RoutedConnection): Reservation {
  const cached = ownedRoutes.has(route) ? reservationCache.get(route) : undefined;
  if (cached) {
    return cached;
  }

  const points = route.curves?.length
    ? route.curves.flatMap((curve) => flattenCurve(curve) ?? [curve.start, curve.end])
    : route.points;
  const { maximumSamplesPerSegment, sampleSpacing, corridorRadius } = ROUTE_RESERVATION;
  const sampled: Point[] = [];
  for (let index = 1; index < points.length; ++index) {
    const count = Math.min(
      maximumSamplesPerSegment,
      Math.max(1, Math.ceil(euclidean(points[index - 1], points[index]) / sampleSpacing)),
    );
    for (let step = 0; step < count; ++step) {
      sampled.push(interpolate(points[index - 1], points[index], step / count));
    }
  }

  if (points.length) {
    sampled.push(points[points.length - 1]);
  }

  const segments: ReservedSegment[] = [];
  for (let index = 1; index < sampled.length; ++index) {
    const start = sampled[index - 1];
    const end = sampled[index];
    const length = euclidean(start, end);
    if (!length) {
      continue;
    }

    segments.push({
      start,
      end,
      length,
      direction: { x: (end.x - start.x) / length, y: (end.y - start.y) / length },
      left: Math.min(start.x, end.x) - corridorRadius,
      right: Math.max(start.x, end.x) + corridorRadius,
      top: Math.min(start.y, end.y) - corridorRadius,
      bottom: Math.max(start.y, end.y) + corridorRadius,
    });
  }

  const prepared = { points: sampled, bounds: route.bounds, segments };
  if (ownedRoutes.has(route)) {
    reservationCache.set(route, prepared);
  }

  return prepared;
}

function overlapLength(route: RoutedConnection, occupied: readonly RoutedConnection[]): number {
  if (!occupied.length) {
    return 0;
  }

  const { nearbyPadding, endpointGap, minimumOverlap } = ROUTE_RESERVATION;
  const nearby = occupied
    .filter((other) =>
      rectanglesMeet(route.bounds, {
        left: other.bounds.left - nearbyPadding,
        top: other.bounds.top - nearbyPadding,
        width: other.bounds.width + nearbyPadding * 2,
        height: other.bounds.height + nearbyPadding * 2,
      }),
    )
    .map(reservation);
  if (!nearby.length) {
    return 0;
  }

  const own = reservation(route);
  let overlap = 0;
  let run = 0;
  for (const segment of own.segments) {
    const { start, end, length } = segment;
    const middle = interpolate(start, end, 0.5);
    if (
      !length ||
      euclidean(middle, route.points[0]) < endpointGap ||
      euclidean(middle, route.points[route.points.length - 1]) < endpointGap
    ) {
      continue;
    }

    const shared = nearby.some((other) =>
      other.segments.some((otherSegment) => sharesCorridor(segment, otherSegment, middle)),
    );
    if (shared) {
      run += length;
    } else {
      if (run >= minimumOverlap) {
        overlap += run;
      }

      run = 0;
    }
  }

  return overlap + (run >= minimumOverlap ? run : 0);
}

function sharesCorridor(segment: ReservedSegment, otherSegment: ReservedSegment, middle: Point): boolean {
  if (
    middle.x < otherSegment.left ||
    middle.x > otherSegment.right ||
    middle.y < otherSegment.top ||
    middle.y > otherSegment.bottom
  ) {
    return false;
  }

  const parallel = Math.abs(
    segment.direction.x * otherSegment.direction.x + segment.direction.y * otherSegment.direction.y,
  );
  return (
    parallel > ROUTE_RESERVATION.parallelThreshold &&
    pointLineDistance(middle, otherSegment.start, otherSegment.end) < ROUTE_RESERVATION.corridorRadius
  );
}

function routeLength(route: RoutedConnection): number {
  return reservation(route).points.reduce(
    (sum, point, index, points) => sum + (index ? euclidean(points[index - 1], point) : 0),
    0,
  );
}

function curveLength(curve: RouteCubic): number {
  const points = flattenCurve(curve) ?? [curve.start, curve.end];
  return points.reduce((sum, point, index) => sum + (index ? euclidean(points[index - 1], point) : 0), 0);
}

function flattenCurve(curve: RouteCubic, depth = 0): Point[] | undefined {
  const flatness = Math.max(
    pointLineDistance(curve.control1, curve.start, curve.end),
    pointLineDistance(curve.control2, curve.start, curve.end),
  );
  if (flatness <= CURVE_FLATTENING.flatness) {
    return [curve.start, curve.end];
  }

  if (depth >= CURVE_FLATTENING.maximumDepth) {
    return undefined;
  }

  const a = interpolate(curve.start, curve.control1, 0.5);
  const b = interpolate(curve.control1, curve.control2, 0.5);
  const c = interpolate(curve.control2, curve.end, 0.5);
  const d = interpolate(a, b, 0.5);
  const e = interpolate(b, c, 0.5);
  const middle = interpolate(d, e, 0.5);

  const left = flattenCurve({ start: curve.start, control1: a, control2: d, end: middle }, depth + 1);
  const right = flattenCurve({ start: middle, control1: e, control2: c, end: curve.end }, depth + 1);
  return left && right ? [...left.slice(0, -1), ...right] : undefined;
}

function cubicPoint(curve: RouteCubic, t: number): Point {
  const rest = 1 - t;
  return {
    x:
      rest ** 3 * curve.start.x +
      3 * rest ** 2 * t * curve.control1.x +
      3 * rest * t ** 2 * curve.control2.x +
      t ** 3 * curve.end.x,
    y:
      rest ** 3 * curve.start.y +
      3 * rest ** 2 * t * curve.control1.y +
      3 * rest * t ** 2 * curve.control2.y +
      t ** 3 * curve.end.y,
  };
}

function cubicTangent(curve: RouteCubic, t: number): Point {
  return {
    x:
      3 * (1 - t) ** 2 * (curve.control1.x - curve.start.x) +
      6 * (1 - t) * t * (curve.control2.x - curve.control1.x) +
      3 * t ** 2 * (curve.end.x - curve.control2.x),
    y:
      3 * (1 - t) ** 2 * (curve.control1.y - curve.start.y) +
      6 * (1 - t) * t * (curve.control2.y - curve.control1.y) +
      3 * t ** 2 * (curve.end.y - curve.control2.y),
  };
}

function cubicBounds(curve: RouteCubic): GraphRect {
  const points = [curve.start, curve.control1, curve.control2, curve.end];
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  return {
    left,
    top,
    width: Math.max(...points.map((point) => point.x)) - left,
    height: Math.max(...points.map((point) => point.y)) - top,
  };
}

function rectanglesMeet(left: GraphRect, right: GraphRect): boolean {
  return (
    left.left <= right.left + right.width &&
    left.left + left.width >= right.left &&
    left.top <= right.top + right.height &&
    left.top + left.height >= right.top
  );
}

function clearLine(start: Point, end: Point, cards: readonly Rect[], portalOwner?: string): boolean {
  return !cards.some((card) => card.id !== portalOwner && lineHits(start, end, card));
}

function lineHits(start: Point, end: Point, card: Rect): boolean {
  let low = 0;
  let high = 1;
  for (const [from, to, minimum, maximum] of [
    [start.x, end.x, card.left, card.right],
    [start.y, end.y, card.top, card.bottom],
  ]) {
    const delta = to - from;
    if (Math.abs(delta) < EPSILON) {
      if (from <= minimum || from >= maximum) {
        return false;
      }

      continue;
    }

    const first = (minimum - from) / delta;
    const last = (maximum - from) / delta;
    low = Math.max(low, Math.min(first, last));
    high = Math.min(high, Math.max(first, last));
    if (low >= high - EPSILON) {
      return false;
    }
  }

  return low < high && high > 0 && low < 1;
}

function pointLineDistance(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const square = dx * dx + dy * dy;
  const t = square ? Math.min(1, Math.max(0, ((point.x - start.x) * dx + (point.y - start.y) * dy) / square)) : 0;
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

function interpolate(start: Point, end: Point, t: number): Point {
  return { x: start.x * (1 - t) + end.x * t, y: start.y * (1 - t) + end.y * t };
}

function euclidean(start: Point, end: Point): number {
  return Math.hypot(end.x - start.x, end.y - start.y);
}
