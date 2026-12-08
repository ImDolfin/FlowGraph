import type { Point } from "../contracts/document.js";
import type { GraphRect } from "./geometry.js";
import type { GraphConnectionStyle } from "./types.js";
import {
  orthogonalContact, orthogonalPathCost, planOrthogonalGuide, validOrthogonalGuide,
  type OrthogonalGuideRequest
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
const CLEARANCES = [24, 12, 4];
const SEARCH_OBSTACLES = 64;
const MARKER_MARGIN = 12;
const ownedRoutes = new WeakSet<RoutedConnection>();
const reservationCache = new WeakMap<RoutedConnection, Reservation>();
const paintedCache = new WeakMap<readonly Rect[], readonly Rect[]>();
const retentionOrigins = new WeakMap<RoutedConnection, { readonly start: Point; readonly end: Point }>();
const orthogonalGuides = new WeakMap<RoutedConnection, {
  readonly guided: boolean;
  readonly radius: number;
  readonly points: readonly Point[];
  readonly segment: number;
}>();
const flowInfluences = new WeakMap<RoutedConnection, number>();
const shapedInfluences = new WeakMap<readonly RouteCubic[], number>();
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
  start: Point, end: Point, obstacles: readonly RouteObstacle[], sourceId: string,
  targetId?: string, options: RouteOptions = {}
): RoutedConnection {
  const style = options.style ?? "curved";
  if (style !== "curved" && style !== "orthogonal") {
    throw new TypeError("Route style must be curved or orthogonal.");
  }
  if (options.waypointRadius !== undefined && (!Number.isFinite(options.waypointRadius) || options.waypointRadius < 0)) {
    throw new TypeError("Route steering radius must be finite and nonnegative.");
  }
  if (options.waypoint) {
    validatePoint(options.waypoint);
  }
  if (style === "orthogonal") {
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
  start: Point, end: Point, obstacles: readonly RouteObstacle[], sourceId: string,
  targetId: string | undefined, options: RouteOptions
): RoutedConnection {
  const context = orthogonalContext(start, end, obstacles, sourceId, targetId, options);
  if (!context.center || !context.cards.some(card => inside(context.center!, card))) {
    const retained = retainedOrthogonalRoute(context);
    for (const clearance of CLEARANCES) {
      const points = planOrthogonalGuide(orthogonalRequest(context, clearance));
      if (points) {
        const planned = orthogonalGeometry(context, points, clearance, false);
        const keep = retained && !retained.obstructed && (planned.obstructed
          || orthogonalCost(context, retained) <= orthogonalCost(context, planned) + EPSILON);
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
  start: Point, end: Point, obstacles: readonly RouteObstacle[], sourceId: string,
  targetId: string | undefined, options: RouteOptions
): OrthogonalContext {
  validatePoint(start);
  validatePoint(end);
  const center = options.waypoint;
  const radius = center ? options.waypointRadius ?? 0 : 0;
  if (center) {
    validatePoint({ x: center.x - radius, y: center.y - radius });
    validatePoint({ x: center.x + radius, y: center.y + radius });
  }
  const cards = obstacles.map(rectangle).sort(compareRects);
  return {
    start, end, center, radius, cards, previous: options.previous,
    source: cards.find(card => card.id === sourceId), target: cards.find(card => card.id === targetId),
    occupied: (options.occupied ?? []).filter(route => !route.obstructed)
  };
}

function orthogonalGeometry(
  context: OrthogonalContext, points: readonly Point[], clearance: number, blocked: boolean
): RoutedConnection {
  const { center, radius, cards } = context;
  const contact = center ? orthogonalContact(points, center) : undefined;
  const curves = points.slice(1).map((point, index) => straightCurve(points[index], point));
  const placement = center ? {
    point: { ...center }, width: captionSpace(center, cards) ?? 0,
    curve: Math.max(0, (contact?.segment ?? 1) - 1), t: contact?.amount ?? 0
  } : undefined;
  const route = assemble(
    points, curves, cards, clearance, center ? "orthogonal-guide" : "orthogonal-auto",
    blocked, context.previous?.marker, "orthogonal", placement
  );
  const result = center ? orthogonalDiskGeometry(route, center, radius, contact?.point) : route;
  if (!result.obstructed) {
    orthogonalGuides.set(result, {
      guided: Boolean(center), radius, points: result.points,
      segment: contact?.segment ?? (route.marker?.curve ?? 0) + 1
    });
  }
  return result;
}

function orthogonalDiskGeometry(
  route: RoutedConnection, center: Point, radius: number, attachment: Point | undefined
): RoutedConnection {
  const left = Math.min(route.bounds.left, center.x - radius);
  const top = Math.min(route.bounds.top, center.y - radius);
  const right = Math.max(route.bounds.left + route.bounds.width, center.x + radius);
  const bottom = Math.max(route.bounds.top + route.bounds.height, center.y + radius);
  if (!Number.isFinite(right - left) || !Number.isFinite(bottom - top)) {
    throw new TypeError("Route bounds must have finite extents.");
  }
  const result = {
    ...route, waypoint: { ...center }, waypointRadius: radius, attachment: { ...(attachment ?? center) },
    bounds: { left, top, width: right - left, height: bottom - top }
  };
  ownedRoutes.add(result);
  return result;
}

function orthogonalRequest(context: OrthogonalContext, clearance: number): OrthogonalGuideRequest {
  const { start, end, center, radius, source, target } = context;
  const expanded = context.cards.map(card => inflate(card, clearance));
  return {
    start, end, center, radius, obstacles: expanded,
    source: expanded.find(card => card.id === source?.id), target: expanded.find(card => card.id === target?.id),
    exit: { x: Math.max(start.x, source?.right ?? start.x) + clearance, y: start.y },
    entry: { x: Math.min(end.x, target?.left ?? end.x) - clearance, y: end.y },
    ...(context.occupied.length ? {
      penalty: (points: readonly Point[]) => orthogonalOverlap(points, context.occupied) * 12
    } : {})
  };
}

function orthogonalOverlap(points: readonly Point[], occupied: readonly RoutedConnection[]): number {
  const left = Math.min(...points.map(point => point.x));
  const top = Math.min(...points.map(point => point.y));
  const candidate: RoutedConnection = {
    path: "", points, midpoint: points[0], captionMaxWidth: 0, obstructed: false,
    curves: points.slice(1).map((point, index) => straightCurve(points[index], point)),
    bounds: {
      left, top, width: Math.max(...points.map(point => point.x)) - left,
      height: Math.max(...points.map(point => point.y)) - top
    }
  };
  ownedRoutes.add(candidate);
  return overlapLength(candidate, occupied);
}

function orthogonalCost(context: OrthogonalContext, route: RoutedConnection): number {
  return orthogonalPathCost(route.points) + overlapLength(route, context.occupied) * 12;
}

function retainedOrthogonalRoute(context: OrthogonalContext): RoutedConnection | undefined {
  const { start, end, center, radius } = context;
  const previous = context.previous?.style === "orthogonal"
    ? orthogonalGuides.get(context.previous) : undefined;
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
  const request = orthogonalRequest(context, 2.5);
  const candidate = validOrthogonalGuide(points, request)
    ? points : validOrthogonalGuide(adapted, request) ? adapted : undefined;
  return candidate ? orthogonalGeometry(context, candidate, context.previous?.clearance ?? 24, false) : undefined;
}

function orthogonalFallback(context: OrthogonalContext): RoutedConnection {
  const current = orthogonalRequest(context, 24);
  const { start, end, center } = context;
  const y = center?.y ?? Math.min(start.y, end.y) - 24;
  const points = planOrthogonalGuide({
    ...current, radius: 0, obstacles: [], source: undefined, target: undefined, penalty: undefined
  }) ?? [start, current.exit, { x: current.exit.x, y }, { x: current.entry.x, y }, current.entry, end];
  return orthogonalGeometry(context, points, 0, true);
}

function slideOrthogonalContact(input: readonly Point[], center: Point, radius: number, segment: number): readonly Point[] {
  const points = input.map(point => ({ ...point }));
  if (segment <= 1 || segment >= points.length - 1) {
    return points;
  }
  const before = points[segment - 1];
  const after = points[segment];
  const axis = before.x === after.x ? "x" : "y";
  const along = axis === "x" ? "y" : "x";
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
  const value = overlapLow <= overlapHigh ? Math.max(overlapLow, Math.min(before[axis], overlapHigh)) : allowedLow > preferredHigh ? allowedLow : allowedHigh;
  before[axis] = after[axis] = value;
  return points;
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
  const width =
    Math.max(...anchors.map((point) => point.x), ...cards.map((card) => card.right)) -
    Math.min(...anchors.map((point) => point.x), ...cards.map((card) => card.left));
  const height =
    Math.max(...anchors.map((point) => point.y), ...cards.map((card) => card.bottom)) -
    Math.min(...anchors.map((point) => point.y), ...cards.map((card) => card.top));
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new TypeError("Route bounds must have finite extents.");
  }
  const occupied = (options.occupied ?? []).filter((route) => !route.obstructed);
  const cost = (route: RoutedConnection): number => routeLength(route) + overlapLength(route, occupied) * 12;
  const fit = (input: readonly Point[], tension: number, clearance: number, blocked = false): RoutedConnection | undefined => {
    const knots = removeDuplicates(input);
    const marker = waypoint ? knots.findIndex((point) => samePoint(point, waypoint)) : -1;
    const curves = clampedSpline(knots, tension, !waypoint);
    if (!blocked && (!reasonableSpline(curves, knots, !waypoint) || !clearRenderedCurves(curves, cards, sourceId, targetId))) {
      return undefined;
    }
    const axis =
      knots.every((point) => point.y === start.y) && knots.every((point, index) => !index || point.x >= knots[index - 1].x);
    if (!blocked && !axis && curves.some(straightSection)) {
      return undefined;
    }
    const placement = waypoint
      ? {
          point: waypoint,
          width: captionSpace(waypoint, cards) ?? 0,
          curve: Math.max(0, marker - 1),
          t: marker > 0 ? 1 : 0,
        }
      : undefined;
    const assembled = assemble(
      knots,
      curves,
      cards,
      clearance,
      "spline:" + knots.length,
      blocked,
      options.previous?.marker,
      "curved",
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
  };
  if (waypoint && cards.some((card) => inside(waypoint, card))) {
    return fit(anchors, 1, 0, true)!;
  }
  const retained = retainedSpline(start, end, waypoint, options.previous, fit);
  if (retained && overlapLength(retained, occupied) <= 96) {
    return retained;
  }
  let best: RoutedConnection | undefined;
  const solve = (knots: readonly Point[], clearance: number, tensions: readonly number[]) => {
    for (const form of splineForms(knots, waypoint)) {
      for (const lane of splineLanes(form, waypoint, occupied.length > 0, options.laneKey)) {
        for (const tension of tensions) {
          const candidate = fit(lane, tension, clearance);
          if (!candidate) {
            continue;
          }
          if (!best || cost(candidate) < cost(best)) {
            best = candidate;
          }
          if (waypoint || overlapLength(candidate, occupied) < 24) {
            return candidate;
          }
        }
      }
    }
    return undefined;
  };
  const direct = solve(anchors, 24, [1, 0.75, 0.5, 0.3, 0.15]);
  if (direct) {
    return direct;
  }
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
      let candidate = solve(corridor, clearance, [1, 0.75, 0.5, 0.3, 0.15, 0.06]);
      if (!candidate) {
        continue;
      }
      let knots = [...candidate.points];
      for (let index = 1; index < knots.length - 1;) {
        if (waypoint && samePoint(knots[index], waypoint)) {
          ++index;
          continue;
        }
        const shorter = knots.filter((_, next) => next !== index);
        const pruned = fit(shorter, manualSplines.get(candidate)!.tension, clearance);
        const shared = pruned ? overlapLength(pruned, occupied) : Infinity;
        if (
          pruned &&
          (waypoint ||
            (shared <= overlapLength(candidate, occupied) + EPSILON && routeLength(pruned) <= routeLength(candidate) * 1.08))
        ) {
          candidate = pruned;
          knots = shorter;
        } else {
          ++index;
        }
      }
      return candidate;
    }
    if (best) {
      return best;
    }
  }
  return best ?? fit(anchors, 1, 0, true)!;
}

function splineForms(knots: readonly Point[], waypoint: Point | undefined): readonly (readonly Point[])[] {
  if (waypoint || knots.length < 4) {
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
    if (length > 192) {
      guarded.push(towards(start, end, 64), towards(end, start, 64));
    }
    guarded.push(end);
  }
  if (guarded.length > knots.length) {
    forms.push(guarded);
  }
  return forms;
}

function retainedSpline(
  start: Point,
  end: Point,
  waypoint: Point | undefined,
  previous: RoutedConnection | undefined,
  fit: (knots: readonly Point[], tension: number, clearance: number) => RoutedConnection | undefined,
): RoutedConnection | undefined {
  const state = previous?.style === "curved" ? manualSplines.get(previous) : undefined;
  if (!state || state.guided !== Boolean(waypoint)) {
    return undefined;
  }
  const relative = waypoint
    ? euclidean(state.origin, waypoint)
    : Math.hypot(start.x - state.origin.x - end.x + state.endpoint.x, start.y - state.origin.y - end.y + state.endpoint.y);
  if (state.knots.length > (waypoint ? 3 : 2) && relative > 96) {
    return undefined;
  }
  const first = state.knots[0];
  const last = state.knots[state.knots.length - 1];
  const sourceDelta = { x: start.x - first.x, y: start.y - first.y };
  const targetDelta = { x: end.x - last.x, y: end.y - last.y };
  const common =
    !waypoint && Math.abs(sourceDelta.x - targetDelta.x) <= 0.001 && Math.abs(sourceDelta.y - targetDelta.y) <= 0.001;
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
  const retained = fit(knots, state.tension, state.clearance);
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
  for (const lane of [sign * 16, -sign * 16, sign * 32, -sign * 32, sign * 48, -sign * 48]) {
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
    for (const axis of ["x", "y"] as const) {
      candidates.push(
        knots.map((point, index) => (!index || index === knots.length - 1 ? point : { ...point, [axis]: point[axis] + lane })),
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
      Math.min(start.y, end.y, ...cards.map((card) => card.top)) - 24,
      Math.max(start.y, end.y, ...cards.map((card) => card.bottom)) + 24,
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
  if (start.y === waypoint.y && end.y === waypoint.y) {
    for (const offset of [-48, 48]) {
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

function clampedSpline(knots: readonly Point[], terminalSpeed: number, compactAutomatic = false): readonly RouteCubic[] {
  if (knots.length < 2) {
    return [straightCurve(knots[0], knots[0])];
  }
  const intervals = knots.slice(1).map((point, index) => Math.sqrt(Math.max(1e-6, euclidean(knots[index], point))));
  const derivatives = knots.map(() => ({ x: 0, y: 0 }));
  const last = knots.length - 1;
  const horizontal = knots[last].x - knots[0].x;
  const vertical = Math.abs(knots[last].y - knots[0].y);
  const compactReach =
    compactAutomatic && knots.length === 2 ? 0.45 * Math.hypot(horizontal, Math.min(4, vertical * 0.01)) : Infinity;
  const terminalReach = Math.min(Math.max(8, euclidean(knots[0], knots[last]) * 0.2), compactReach);
  derivatives[0] = {
    x: ((Math.min(euclidean(knots[0], knots[1]) / 3, terminalReach) * 3) / intervals[0]) * terminalSpeed,
    y: 0,
  };
  derivatives[last] = {
    x: ((Math.min(euclidean(knots[last - 1], knots[last]) / 3, terminalReach) * 3) / intervals[last - 1]) * terminalSpeed,
    y: 0,
  };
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
        1.5 *
        (afterWeight * ((knots[index].x - knots[index - 1].x) / before) +
          beforeWeight * ((knots[index + 1].x - knots[index].x) / after)),
      y:
        1.5 *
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

function reasonableSpline(curves: readonly RouteCubic[], knots: readonly Point[], automatic = false): boolean {
  const left = Math.min(...knots.map((point) => point.x));
  const right = Math.max(...knots.map((point) => point.x));
  const top = Math.min(...knots.map((point) => point.y));
  const bottom = Math.max(...knots.map((point) => point.y));
  const corridorBow = automatic && knots.length > 2 ? Math.max(right - left, bottom - top) * 0.12 : 0;
  const horizontal = Math.max(24, (right - left) * (automatic ? 0.5 : 0.2), corridorBow);
  const vertical = Math.max(24, (bottom - top) * (automatic ? 0.5 : 0.25), corridorBow);
  const samples: Point[] = [];
  for (const [index, curve] of curves.entries()) {
    if (index > 0) {
      const before = curves[index - 1];
      const scale = Math.min(euclidean(before.start, before.end), euclidean(curve.start, curve.end));
      if (euclidean(before.control2, before.end) <= scale * 1e-6 || euclidean(curve.start, curve.control1) <= scale * 1e-6) {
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
      const opposite = (one: number, two: number): boolean => (one > 1e-8 && two < -1e-8) || (one < -1e-8 && two > 1e-8);
      if (opposite(cross(a, b, c), cross(a, b, d)) && opposite(cross(c, d, a), cross(c, d, b))) {
        return false;
      }
    }
  }
  return true;
}

function corridorReservations(points: readonly Point[], guideAtEnd: boolean): readonly Rect[] {
  const reservations: Rect[] = [];
  for (let index = 1; index < points.length; ++index) {
    let start = points[index - 1];
    let end = points[index];
    if (guideAtEnd && index === points.length - 1) {
      if (euclidean(start, end) <= 32) {
        continue;
      }
      end = towards(end, start, 32);
    } else if (!guideAtEnd && index === 1) {
      if (euclidean(start, end) <= 32) {
        continue;
      }
      start = towards(start, end, 32);
    }
    reservations.push(rectangle({
      id: `spline-reservation-${index}`,
      left: Math.min(start.x, end.x) - 12,
      top: Math.min(start.y, end.y) - 12,
      width: Math.abs(end.x - start.x) + 24,
      height: Math.abs(end.y - start.y) + 24
    }));
  }
  return reservations;
}

function simpleRoute(start: Point, end: Point, cards: readonly Rect[], sourceId: string, targetId: string | undefined, markerSafe: (points: readonly Point[]) => boolean): readonly Point[] | undefined {
  const candidates: Point[][] = [
    [start, { x: end.x, y: start.y }, end],
    [start, { x: start.x, y: end.y }, end],
    [start, { x: start.x / 2 + end.x / 2, y: start.y }, { x: start.x / 2 + end.x / 2, y: end.y }, end]
  ];
  const relevant = cards.filter(card => card.id === sourceId || card.id === targetId);
  const blockers = new Set<Rect>(relevant);
  for (const candidate of candidates) {
    for (let index = 1; index < candidate.length; ++index) {
      for (const card of cards) {
        if (penetrates(candidate[index - 1], candidate[index], card)) {
          blockers.add(card);
        }
      }
    }
  }

  const tracks = [...blockers].slice(0, 16);
  const ys = new Set([start.y, end.y, Math.min(start.y, end.y) - 48, Math.max(start.y, end.y) + 48]);
  const xs = new Set([start.x, end.x]);
  for (const card of tracks) {
    ys.add(card.top);
    ys.add(card.bottom);
    ys.add(card.top - 24);
    ys.add(card.bottom + 24);
    xs.add(card.left);
    xs.add(card.right);
  }
  for (const y of [...ys].sort((a, b) => a - b)) {
    candidates.push([start, { x: start.x, y }, { x: end.x, y }, end]);
  }
  for (const x of [...xs].sort((a, b) => a - b)) {
    candidates.push([start, { x, y: start.y }, { x, y: end.y }, end]);
  }

  const ordered = candidates.map(simplify).sort((left, right) => pathCost(left) - pathCost(right));
  for (const points of ordered) {
    if (clearPath(points, cards) && markerSafe(points)) {
      return points;
    }
  }
  return undefined;
}

function searchRoute(start: Point, end: Point, cards: readonly Rect[], diagonal = false): readonly Point[] | undefined {
  if (diagonal && clearLine(start, end, cards)) {
    return [start, end];
  }
  // Corners provide sparse detours; cap local obstacles instead of constructing a coordinate-product grid.
  const nearest = [...cards].sort((left, right) => detourDistance(left, start, end) - detourDistance(right, start, end) || compareRects(left, right));
  const active = nearest.slice(0, SEARCH_OBSTACLES);
  const left = Math.min(start.x, end.x, ...cards.map(card => card.left)) - 24;
  const right = Math.max(start.x, end.x, ...cards.map(card => card.right)) + 24;
  const top = Math.min(start.y, end.y, ...cards.map(card => card.top)) - 24;
  const bottom = Math.max(start.y, end.y, ...cards.map(card => card.bottom)) + 24;
  const points = uniquePoints([start, end,
    { x: left, y: top }, { x: right, y: top }, { x: left, y: bottom }, { x: right, y: bottom },
    ...active.flatMap(card => [{ x: card.left, y: card.top }, { x: card.right, y: card.top }, { x: card.left, y: card.bottom }, { x: card.right, y: card.bottom }])
  ]).filter((point, index) => index < 2 || !cards.some(card => inside(point, card)));
  const goal = samePoint(start, end) ? 0 : 1;
  if (goal === 0) {
    return [start, end];
  }
  const distances = new Array<number>(points.length).fill(Infinity);
  const previous = new Map<number, { readonly index: number; readonly link: Link }>();
  const open = new Set([0]);
  const closed = new Set<number>();
  distances[0] = 0;

  while (open.size) {
    let current = -1;
    let score = Infinity;
    for (const index of open) {
      const estimate = distances[index] + (diagonal ? euclidean(points[index], end) : distance(points[index], end));
      if (estimate < score || estimate === score && index < current) {
        current = index;
        score = estimate;
      }
    }
    if (current === goal) {
      const route: Point[] = [];
      while (previous.has(current)) {
        const step = previous.get(current)!;
        route.unshift(...step.link.points.slice(1));
        current = step.index;
      }
      route.unshift(start);
      return simplify(route);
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
      const minimum = distances[current] + (diagonal ? euclidean(points[current], points[next]) : distance(points[current], points[next]));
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

function visibleLink(start: Point, end: Point, cards: readonly Rect[], diagonal = false): Link | undefined {
  if (diagonal) {
    return clearLine(start, end, cards) ? { points: [start, end], cost: euclidean(start, end) } : undefined;
  }
  const candidates = [
    simplify([start, { x: end.x, y: start.y }, end]),
    simplify([start, { x: start.x, y: end.y }, end])
  ];
  for (const points of candidates) {
    if (clearPath(points, cards)) {
      return { points, cost: pathCost(points) };
    }
  }
  return undefined;
}

function joinPortals(start: Point, middle: readonly Point[], end: Point): readonly Point[] {
  // Keep the portal endpoints even when collinear, so marker placement excludes card interiors.
  return removeDuplicates([start, ...simplify(middle), end]);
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
  return !cards.some(card => card.id !== portalOwner && penetrates(start, end, card));
}

function penetrates(start: Point, end: Point, card: Rect): boolean {
  // An inflated boundary has room for a stroke; an actual card boundary does not.
  const inset = card.clearance > 0 ? EPSILON : -EPSILON;
  if (start.y === end.y) {
    return start.y > card.top + inset && start.y < card.bottom - inset
      && Math.max(start.x, end.x) > card.left + EPSILON && Math.min(start.x, end.x) < card.right - EPSILON;
  }
  return start.x > card.left + inset && start.x < card.right - inset
    && Math.max(start.y, end.y) > card.top + EPSILON && Math.min(start.y, end.y) < card.bottom - EPSILON;
}

function inside(point: Point, card: Rect): boolean {
  return point.x > card.left + EPSILON && point.x < card.right - EPSILON && point.y > card.top + EPSILON && point.y < card.bottom - EPSILON;
}

function rectangle(card: RouteObstacle): Rect {
  validatePoint({ x: card.left, y: card.top });
  if (!Number.isFinite(card.width) || !Number.isFinite(card.height) || card.width < 0 || card.height < 0
    || !Number.isFinite(card.left + card.width) || !Number.isFinite(card.top + card.height)) {
    throw new TypeError("Route obstacles need finite, nonnegative bounds.");
  }
  return { ...card, right: card.left + card.width, bottom: card.top + card.height, clearance: 0 };
}

function inflate(card: Rect, clearance: number): Rect {
  return { ...card, left: card.left - clearance, top: card.top - clearance, width: card.width + clearance * 2, height: card.height + clearance * 2, right: card.right + clearance, bottom: card.bottom + clearance, clearance };
}

function compareRects(left: Rect, right: Rect): number {
  return left.left - right.left || left.top - right.top || left.width - right.width || left.height - right.height || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

function detourDistance(card: Rect, start: Point, end: Point): number {
  const center = { x: card.left / 2 + card.right / 2, y: card.top / 2 + card.bottom / 2 };
  return distance(start, center) + distance(center, end);
}

function simplify(points: readonly Point[]): Point[] {
  const unique = removeDuplicates(points);
  return unique.filter((point, index) => index === 0 || index === unique.length - 1 || !collinear(unique[index - 1], point, unique[index + 1]));
}

function removeDuplicates(points: readonly Point[]): Point[] {
  return points.filter((point, index) => index === 0 || !samePoint(point, points[index - 1])).map(point => ({ ...point }));
}

function uniquePoints(points: readonly Point[]): Point[] {
  const seen = new Set<string>();
  return points.filter(point => {
    const key = `${point.x}:${point.y}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function collinear(start: Point, middle: Point, end: Point): boolean {
  return start.x === middle.x && middle.x === end.x || start.y === middle.y && middle.y === end.y;
}

function samePoint(left: Point, right: Point): boolean {
  return left.x === right.x && left.y === right.y;
}

function distance(start: Point, end: Point): number {
  return Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
}

function pathCost(points: readonly Point[]): number {
  return points.reduce((cost, point, index) => cost + (index ? distance(points[index - 1], point) : 0), Math.max(0, points.length - 2) * 12);
}

function towards(start: Point, end: Point, amount: number): Point {
  const length = euclidean(start, end);
  if (!length || !amount) {
    return { ...start };
  }
  return { x: start.x + (end.x - start.x) / length * amount, y: start.y + (end.y - start.y) / length * amount };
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
  const path = route.path.replace(/[-+]?(?:\d*\.?\d+)(?:[eE][-+]?\d+)?/g, value => {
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
    ...(route.curves ? { curves: route.curves.map(curve => ({ start: move(curve.start), control1: move(curve.control1), control2: move(curve.control2), end: move(curve.end) })) } : {})
  };
  ownedRoutes.add(translated);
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
      ...spline, knots: spline.knots.map(move), origin: move(spline.origin), endpoint: move(spline.endpoint)
    });
  }
  const influence = flowInfluences.get(route);
  if (influence !== undefined) {
    flowInfluences.set(translated, influence);
  }
  return translated;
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

function adaptPrevious(start: Point, end: Point, cards: readonly Rect[], sourceId: string, targetId: string | undefined, previous: RoutedConnection | undefined, style: GraphConnectionStyle): RoutedConnection | undefined {
  if (!previous?.curves?.length || previous.obstructed || previous.points.length < 2) {
    return undefined;
  }
  if (style === "curved" && (previous.clearance ?? 24) < 24 && !smoothJoins(previous.curves) && openNormalPortals(start, end, cards, sourceId, targetId)) {
    return undefined;
  }
  const oldStart = previous.points[0];
  const oldEnd = previous.points[previous.points.length - 1];
  const sourceDelta = { x: start.x - oldStart.x, y: start.y - oldStart.y };
  const targetDelta = { x: end.x - oldEnd.x, y: end.y - oldEnd.y };
  const clearance = previous.clearance ?? 24;
  const topology = previous.topology ?? "retained";
  if (Math.abs(sourceDelta.x - targetDelta.x) <= .001 && Math.abs(sourceDelta.y - targetDelta.y) <= .001) {
    const translated = translateRoutedConnection(previous, sourceDelta);
    const points = translated.points.map(point => ({ ...point }));
    points[0] = { ...start };
    points[points.length - 1] = { ...end };
    if (points.length > 3) {
      points[1].y = start.y;
      points[points.length - 2].x += targetDelta.x - sourceDelta.x;
      points[points.length - 2].y = end.y;
    }
    const curves = translated.curves!.map(curve => ({ ...curve }));
    const first = curves[0];
    curves[0] = { ...first, start: { ...start }, control1: { ...first.control1, y: start.y } };
    const lastIndex = curves.length - 1;
    const last = curves[lastIndex];
    curves[lastIndex] = {
      ...last,
      control2: { x: last.control2.x + targetDelta.x - sourceDelta.x, y: end.y },
      end: { ...end }
    };
    const route = curvedResult(points, curves, cards, clearance, topology, sourceId, targetId, previous.marker, style, true);
    const origin = retentionOrigins.get(translated);
    if (route && origin) {
      retentionOrigins.set(route, origin);
    }
    const influence = flowInfluences.get(previous);
    if (route && influence !== undefined) {
      flowInfluences.set(route, influence);
    }
    return route;
  }

  if (topology.startsWith("direct:")) {
    const source = cards.find(card => card.id === sourceId);
    const target = cards.find(card => card.id === targetId);
    const exit = { x: source ? Math.max(start.x, source.right) + clearance : start.x + (style === "orthogonal" ? clearance : 0), y: start.y };
    const entry = { x: target ? Math.min(end.x, target.left) - clearance : end.x - (style === "orthogonal" ? clearance : 0), y: end.y };
    const lane = Number(topology.slice("direct:".length));
    if (entry.x <= exit.x || !Number.isFinite(lane)) {
      return undefined;
    }
    return curvedResult([start, exit, entry, end], directCurves(exit, entry, lane), cards, clearance, topology, sourceId, targetId, previous.marker, style);
  }

  const origin = retentionOrigins.get(previous) ?? { start: oldStart, end: oldEnd };
  const relativeMotion = Math.hypot(start.x - origin.start.x - end.x + origin.end.x, start.y - origin.start.y - end.y + origin.end.y);
  if (relativeMotion > 96 || Math.sign(end.x - start.x) !== Math.sign(origin.end.x - origin.start.x)) {
    return undefined;
  }
  const points = adaptGuides(previous.points, sourceDelta, targetDelta);
  if (!points) {
    return undefined;
  }
  if (style === "curved") {
    const curves = previous.curves.map(curve => ({ ...curve }));
    const first = curves[0];
    curves[0] = {
      ...first,
      start: { ...start },
      control1: { x: first.control1.x + sourceDelta.x, y: first.control1.y + sourceDelta.y }
    };
    const lastIndex = curves.length - 1;
    const last = curves[lastIndex];
    curves[lastIndex] = {
      ...last,
      end: { ...end },
      control2: { x: last.control2.x + targetDelta.x, y: last.control2.y + targetDelta.y }
    };
    for (const curve of curves) {
      limitMonotoneHandles(curve);
    }
    const retained = curvedResult(points, curves, cards, clearance, topology, sourceId, targetId, previous.marker, style, true);
    if (retained) {
      retentionOrigins.set(retained, origin);
      const influence = flowInfluences.get(previous);
      if (influence !== undefined) {
        flowInfluences.set(retained, influence);
      }
      return retained;
    }
  }
  const route = smoothResult(points, cards, clearance, sourceId, targetId, topology, previous.marker, style, flowInfluences.get(previous));
  if (route) {
    retentionOrigins.set(route, origin);
  }
  return route;
}

function smoothJoins(curves: readonly RouteCubic[]): boolean {
  const tangent = (curve: RouteCubic, end: boolean): Point => {
    const vector = cubicTangent(curve, end ? 1 : 0);
    return Math.hypot(vector.x, vector.y) > EPSILON ? vector : cubicTangent(curve, end ? .999 : .001);
  };
  const aligned = (left: Point, right: Point): boolean => {
    const length = Math.hypot(left.x, left.y) * Math.hypot(right.x, right.y);
    return length > EPSILON && (left.x * right.x + left.y * right.y) / length >= Math.cos(4 * Math.PI / 180);
  };
  const rightward = { x: 1, y: 0 };
  if (!aligned(rightward, tangent(curves[0], false)) || !aligned(tangent(curves[curves.length - 1], true), rightward)) {
    return false;
  }
  return curves.every((curve, index) => !index || aligned(tangent(curves[index - 1], true), tangent(curve, false)));
}

function openNormalPortals(start: Point, end: Point, cards: readonly Rect[], sourceId: string, targetId?: string): boolean {
  const source = cards.find(card => card.id === sourceId);
  const target = cards.find(card => card.id === targetId);
  const expanded = cards.map(card => inflate(card, 24));
  const exit = { x: source ? Math.max(start.x, source.right) + 24 : start.x, y: start.y };
  const entry = { x: target ? Math.min(end.x, target.left) - 24 : end.x, y: end.y };
  return clearSegment(start, exit, expanded, sourceId) && clearSegment(entry, end, expanded, targetId)
    && !expanded.some(card => inside(exit, card) || inside(entry, card));
}

function adaptGuides(points: readonly Point[], sourceDelta: Point, targetDelta: Point): readonly Point[] | undefined {
  const adapted = points.map(point => ({ ...point }));
  for (const axis of ["x", "y"] as const) {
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
    if ((after.x - before.x) * (adapted[index].x - adapted[index - 1].x) < 0
      || (after.y - before.y) * (adapted[index].y - adapted[index - 1].y) < 0) {
      return undefined;
    }
  }
  return adapted;
}

function directCurves(start: Point, end: Point, lane: number): readonly RouteCubic[] {
  const span = end.x - start.x;
  const offset = span > 0 ? span * .45 : Math.max(68, Math.abs(span) * .45);
  if (!lane) {
    return [{ start, control1: { x: start.x + offset, y: start.y }, control2: { x: end.x - offset, y: end.y }, end }];
  }
  const middle = { x: start.x / 2 + end.x / 2, y: start.y / 2 + end.y / 2 + lane };
  const handle = Math.min(offset / 2, Math.max(16, Math.abs(end.x - start.x) / 4));
  return [
    { start, control1: { x: start.x + handle, y: start.y }, control2: { x: middle.x - handle, y: middle.y }, end: middle },
    { start: middle, control1: { x: middle.x + handle, y: middle.y }, control2: { x: end.x - handle, y: end.y }, end }
  ];
}

function smoothResult(points: readonly Point[], cards: readonly Rect[], clearance: number, sourceId: string, targetId?: string, topology = `corridor:${points.length}`, retainedMarker?: RoutedConnection["marker"], style: GraphConnectionStyle = "curved", influence?: number): RoutedConnection | undefined {
  for (const scale of [1, .7, .45, .25, .12, 0]) {
    const curves: RouteCubic[] = [];
    let cursor: Point | undefined;
    for (let index = 1; index < points.length - 1; ++index) {
      const point = points[index];
      const radius = collinear(points[index - 1], point, points[index + 1]) ? 0
        : Math.min(96, euclidean(points[index - 1], point) * .45, euclidean(point, points[index + 1]) * .45) * scale;
      const entry = towards(point, points[index - 1], radius);
      const exit = towards(point, points[index + 1], radius);
      if (cursor && !samePoint(cursor, entry)) {
        curves.push(straightCurve(cursor, entry));
      }
      if (radius) {
        curves.push({ start: entry, control1: towards(entry, point, radius * .55228475), control2: towards(exit, point, radius * .55228475), end: exit });
      }
      cursor = exit;
    }
    if (!curves.length && points.length >= 2) {
      const start = points[0];
      const end = points[points.length - 1];
      const handle = Math.min(32, Math.max(4, euclidean(start, end) * .35));
      curves.push({ start, control1: { x: start.x + handle, y: start.y }, control2: { x: end.x - handle, y: end.y }, end });
    }
    const merged = compactCurves(curves, paintedBounds(cards));
    const start = points[0];
    const end = points[points.length - 1];
    const compact = merged.length === 1 && end.x <= start.x && end.y === start.y ? curves : merged;
    const route = curvedResult(points, compact, cards, clearance, topology, sourceId, targetId, retainedMarker, style, false, influence);
    if (route) {
      return route;
    }
  }
  return undefined;
}

function straightCurve(start: Point, end: Point): RouteCubic {
  return { start, control1: interpolate(start, end, 1 / 3), control2: interpolate(start, end, 2 / 3), end };
}

function compactCurves(curves: readonly RouteCubic[], paintedCards: readonly Rect[]): readonly RouteCubic[] {
  const compact: RouteCubic[] = [];
  for (let index = 0; index < curves.length; ++index) {
    const first = curves[index];
    const last = curves[index + 2];
    if (last) {
      const startTangent = towards({ x: 0, y: 0 }, { x: first.control1.x - first.start.x, y: first.control1.y - first.start.y }, 1);
      const endTangent = towards({ x: 0, y: 0 }, { x: last.end.x - last.control2.x, y: last.end.y - last.control2.y }, 1);
      const extent = curves.slice(index, index + 3).flatMap(curve => [curve.start, curve.control1, curve.control2, curve.end]);
      let startHandle = Math.min(euclidean(first.start, last.end) * .55, Math.max(...extent.map(point => (point.x - first.start.x) * startTangent.x + (point.y - first.start.y) * startTangent.y)));
      let endHandle = Math.min(euclidean(first.start, last.end) * .55, Math.max(...extent.map(point => (last.end.x - point.x) * endTangent.x + (last.end.y - point.y) * endTangent.y)));
      const forwardSpan = (last.end.x - first.start.x) * startTangent.x + (last.end.y - first.start.y) * startTangent.y;
      if (startTangent.x * endTangent.x + startTangent.y * endTangent.y > .99 && forwardSpan > 0) {
        startHandle = Math.min(startHandle, forwardSpan * .45);
        endHandle = Math.min(endHandle, forwardSpan * .45);
      }
      const merged: RouteCubic = {
        start: first.start,
        control1: { x: first.start.x + startTangent.x * startHandle, y: first.start.y + startTangent.y * startHandle },
        control2: { x: last.end.x - endTangent.x * endHandle, y: last.end.y - endTangent.y * endHandle },
        end: last.end
      };
      if (startHandle > EPSILON && endHandle > EPSILON && clearCurve(merged, paintedCards)) {
        compact.push(merged);
        index += 2;
        continue;
      }
    }
    compact.push(first);
  }
  return compact;
}

function curvedResult(points: readonly Point[], curves: readonly RouteCubic[], cards: readonly Rect[], clearance: number, topology: string, sourceId: string, targetId?: string, retainedMarker?: RoutedConnection["marker"], style: GraphConnectionStyle = "curved", retainedGeometry = false, influence?: number): RoutedConnection | undefined {
  if (!curves.length || points.length < 2) {
    return undefined;
  }
  const shaped = retainedGeometry ? curves : flowingCurves(points, curves, cards, sourceId, targetId, true, influence);
  if (!shaped || !clearRenderedCurves(shaped, cards, sourceId, targetId)) {
    return undefined;
  }
  const route = assemble(points, shaped, cards, clearance, topology, false, retainedMarker, style);
  const selectedInfluence = shapedInfluences.get(shaped);
  if (selectedInfluence !== undefined) {
    flowInfluences.set(route, selectedInfluence);
  }
  return route.obstructed ? undefined : route;
}

function flowingCurves(points: readonly Point[], curves: readonly RouteCubic[], cards: readonly Rect[], sourceId: string, targetId?: string, validate = true, preferredInfluence?: number): readonly RouteCubic[] | undefined {
  if (!curves.length || points.length < 2) {
    return undefined;
  }
  const start = points[0];
  const end = points[points.length - 1];
  const extended = curves.map(curve => ({ start: { ...curve.start }, control1: { ...curve.control1 }, control2: { ...curve.control2 }, end: { ...curve.end } }));
  const first = extended[0];
  first.start = { ...start };
  first.control1.y = start.y;
  first.control1.x = Math.max(first.control1.x, start.x + Math.min(24, Math.max(4, euclidean(start, first.end) / 4)));
  const last = extended[extended.length - 1];
  last.end = { ...end };
  last.control2.y = end.y;
  last.control2.x = Math.min(last.control2.x, end.x - Math.min(24, Math.max(4, euclidean(last.start, end) / 4)));
  const aligned = end.x >= start.x && start.y === end.y && extended.every(curve => curve.start.y === start.y && curve.control1.y === start.y && curve.control2.y === start.y && curve.end.y === start.y
    && curve.start.x <= curve.control1.x && curve.control1.x <= curve.control2.x && curve.control2.x <= curve.end.x);
  if (aligned || extended.length === 1 && !straightSection(extended[0])) {
    return !validate || clearRenderedCurves(extended, cards, sourceId, targetId) ? extended : undefined;
  }
  if (extended.length === 1) {
    return undefined;
  }

  const influences = preferredInfluence === undefined ? [.65, .35, .15, .05, .01, .002] : [preferredInfluence, .001, .0005];
  for (const influence of influences) {
    const shaped = extended.map(curve => ({ ...curve }));
    for (let index = 1; index < shaped.length; ++index) {
      const before = extended[index - 1];
      const after = extended[index];
      const knot = before.end;
      const incoming = unit({ x: knot.x - before.control2.x, y: knot.y - before.control2.y });
      const outgoing = unit({ x: after.control1.x - knot.x, y: after.control1.y - knot.y });
      const base = unit({ x: incoming.x + outgoing.x, y: incoming.y + outgoing.y });
      const across = unit({ x: after.end.x - before.start.x, y: after.end.y - before.start.y });
      const forward = base.x * across.x + base.y * across.y > .1 ? across : base;
      const direction = unit({ x: base.x * (1 - influence) + forward.x * influence, y: base.y * (1 - influence) + forward.y * influence });
      const incomingLength = euclidean(before.control2, knot) || euclidean(before.start, knot) / 3;
      const outgoingLength = euclidean(after.control1, knot) || euclidean(after.end, knot) / 3;
      shaped[index - 1].control2 = { x: knot.x - direction.x * incomingLength, y: knot.y - direction.y * incomingLength };
      shaped[index].control1 = { x: knot.x + direction.x * outgoingLength, y: knot.y + direction.y * outgoingLength };
    }
    for (const curve of shaped) {
      limitMonotoneHandles(curve);
    }
    if (shaped.every(curve => !straightSection(curve)) && (!validate || clearRenderedCurves(shaped, cards, sourceId, targetId))) {
      shapedInfluences.set(shaped, influence);
      return shaped;
    }
  }
  return undefined;
}

function limitMonotoneHandles(curve: { start: Point; control1: Point; control2: Point; end: Point }): void {
  for (const axis of ["x", "y"] as const) {
    const span = curve.end[axis] - curve.start[axis];
    const outgoing = curve.control1[axis] - curve.start[axis];
    const incoming = curve.end[axis] - curve.control2[axis];
    if (Math.abs(span) <= EPSILON || outgoing * span < 0 || incoming * span < 0) {
      continue;
    }
    const total = Math.abs(outgoing) + Math.abs(incoming);
    if (total <= Math.abs(span)) {
      continue;
    }
    const factor = Math.abs(span) / total;
    curve.control1 = interpolate(curve.start, curve.control1, factor);
    curve.control2 = interpolate(curve.end, curve.control2, factor);
  }
}

function unit(vector: Point): Point {
  const length = Math.hypot(vector.x, vector.y);
  return length > EPSILON ? { x: vector.x / length, y: vector.y / length } : { x: 0, y: 0 };
}

function straightSection(curve: RouteCubic): boolean {
  const dx = curve.end.x - curve.start.x;
  const dy = curve.end.y - curve.start.y;
  const tolerance = Math.max(1e-24, dx * dx + dy * dy) * 1e-10;
  return Math.abs(dx * (curve.control1.y - curve.start.y) - dy * (curve.control1.x - curve.start.x)) <= tolerance
    && Math.abs(dx * (curve.control2.y - curve.start.y) - dy * (curve.control2.x - curve.start.x)) <= tolerance;
}

function clearRenderedCurves(curves: readonly RouteCubic[], cards: readonly Rect[], sourceId: string, targetId?: string): boolean {
  const painted = paintedBounds(cards);
  return curves.every((curve, index) => {
    const bounds = cubicBounds(curve);
    const nearby = painted.filter(card => rectanglesMeet(bounds, card));
    if (!nearby.length) {
      return true;
    }
    const samples = flattenCurve(curve);
    if (!samples) {
      return false;
    }
    return nearby.every(card => {
      let sourceExit = 0;
      let targetEntry = samples.length;
      if (index === 0 && card.id === sourceId && inside(samples[0], card)) {
        sourceExit = samples.findIndex(point => !inside(point, card));
        if (sourceExit < 0) {
          sourceExit = samples.length;
        }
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
        const targetRail = next >= targetEntry && Math.max(from.x, point.x) <= curves[curves.length - 1].end.x + EPSILON;
        return sourceRail || targetRail;
      });
    });
  });
}

function clearCurve(curve: RouteCubic, paintedCards: readonly Rect[]): boolean {
  const bounds = cubicBounds(curve);
  const nearby = paintedCards.filter(card => rectanglesMeet(bounds, card));
  if (!nearby.length) {
    return true;
  }
  const flattened = flattenCurve(curve);
  if (!flattened) {
    return false;
  }
  return !nearby.some(card => flattened.some((point, index) => index > 0 && lineHits(flattened[index - 1], point, card)));
}

function assemble(points: readonly Point[], curves: readonly RouteCubic[], cards: readonly Rect[], clearance: number, topology: string, obstructed: boolean, retainedMarker?: RoutedConnection["marker"], style: GraphConnectionStyle = "curved", forcedPlacement?: { readonly point: Point; readonly width: number; readonly curve: number; readonly t: number }): RoutedConnection {
  const start = points[0];
  const end = points[points.length - 1];
  let path = `M ${start.x} ${start.y}`;
  const entireAxis = curves.length > 0 && (curves.every(curve => [curve.start, curve.control1, curve.control2, curve.end].every(point => point.y === start.y))
    || curves.every(curve => [curve.start, curve.control1, curve.control2, curve.end].every(point => point.x === start.x)));
  if (style === "orthogonal") {
    for (const point of points.slice(1)) {
      path += ` L ${point.x} ${point.y}`;
    }
  } else if (entireAxis) {
    for (const curve of curves) {
      path += ` L ${curve.end.x} ${curve.end.y}`;
    }
  } else {
    for (const curve of curves) {
      path += ` C ${curve.control1.x} ${curve.control1.y} ${curve.control2.x} ${curve.control2.y} ${curve.end.x} ${curve.end.y}`;
    }
  }
  const placement = forcedPlacement ?? curveMarker(curves, cards, retainedMarker);
  const extent = [start, end, ...curves.flatMap(curve => [curve.start, curve.control1, curve.control2, curve.end])];
  const left = Math.min(...extent.map(point => point.x));
  const right = Math.max(...extent.map(point => point.x));
  const top = Math.min(...extent.map(point => point.y));
  const bottom = Math.max(...extent.map(point => point.y));
  if (!Number.isFinite(right - left) || !Number.isFinite(bottom - top)) {
    throw new TypeError("Route bounds must have finite extents.");
  }
  const route: RoutedConnection = {
    style,
    path,
    midpoint: placement?.point ?? { x: start.x / 2 + end.x / 2, y: start.y / 2 + end.y / 2 },
    captionMaxWidth: obstructed ? 0 : placement?.width ?? 0,
    bounds: { left, top, width: right - left, height: bottom - top },
    points: points.map(point => ({ ...point })),
    curves: curves.map(curve => ({ start: { ...curve.start }, control1: { ...curve.control1 }, control2: { ...curve.control2 }, end: { ...curve.end } })),
    topology,
    clearance,
    ...(placement ? { marker: { curve: placement.curve, t: placement.t } } : {}),
    obstructed: obstructed || !placement
  };
  ownedRoutes.add(route);
  retentionOrigins.set(route, { start: { ...start }, end: { ...end } });
  return route;
}

function paintedBounds(cards: readonly Rect[]): readonly Rect[] {
  let painted = paintedCache.get(cards);
  if (!painted) {
    painted = cards.map(card => inflate(card, 2.5));
    paintedCache.set(cards, painted);
  }
  return painted;
}

function curveMarker(curves: readonly RouteCubic[], cards: readonly Rect[], previous?: RoutedConnection["marker"]): { point: Point; width: number; curve: number; t: number } | undefined {
  if (previous && curves[previous.curve] && previous.t >= 0 && previous.t <= 1) {
    const point = cubicPoint(curves[previous.curve], previous.t);
    const width = captionSpace(point, cards);
    if (width !== undefined) {
      return { point, width, ...previous };
    }
  }
  const lengths = curves.map(curve => curveLength(curve));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  for (const margin of [32, 24]) {
    let distanceBefore = 0;
    let best: { point: Point; width: number; curve: number; t: number } | undefined;
    let bestScore = -Infinity;
    for (const [index, curve] of curves.entries()) {
      for (let step = 1; step < 32; ++step) {
        const t = step / 32;
        const point = cubicPoint(curve, t);
        const preferredWidth = captionSpace(point, cards, margin);
        if (preferredWidth === undefined) {
          continue;
        }
        // Breathing room chooses the point; the normal safe box determines visible text capacity.
        const width = margin === 24 ? preferredWidth : captionSpace(point, cards)!;
        const tangent = cubicTangent(curve, t);
        const horizontal = Math.abs(tangent.x) / (Math.hypot(tangent.x, tangent.y) || 1);
        const score = preferredWidth * .2 + horizontal * 32 - Math.abs(distanceBefore + lengths[index] * t - total / 2) * .12;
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

function captionSpace(point: Point, cards: readonly Rect[], verticalMargin = 24): number | undefined {
  const horizontalMargin = MARKER_MARGIN + (verticalMargin > 24 ? 8 : 0);
  let left = point.x - 120;
  let right = point.x + 120;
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
  return Math.max(0, Math.min(240, 2 * Math.min(point.x - left, right - point.x)));
}

function reservation(route: RoutedConnection): Reservation {
  const cached = ownedRoutes.has(route) ? reservationCache.get(route) : undefined;
  if (cached) {
    return cached;
  }
  const points = route.curves?.length ? route.curves.flatMap(curve => flattenCurve(curve) ?? [curve.start, curve.end]) : route.points;
  const sampled: Point[] = [];
  for (let index = 1; index < points.length; ++index) {
    const count = Math.min(128, Math.max(1, Math.ceil(euclidean(points[index - 1], points[index]) / 12)));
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
      left: Math.min(start.x, end.x) - 10,
      right: Math.max(start.x, end.x) + 10,
      top: Math.min(start.y, end.y) - 10,
      bottom: Math.max(start.y, end.y) + 10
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
  const nearby = occupied.filter(other => rectanglesMeet(route.bounds, { left: other.bounds.left - 12, top: other.bounds.top - 12, width: other.bounds.width + 24, height: other.bounds.height + 24 })).map(reservation);
  if (!nearby.length) {
    return 0;
  }
  const own = reservation(route);
  let overlap = 0;
  let run = 0;
  for (const segment of own.segments) {
    const { start, end, length } = segment;
    const middle = interpolate(start, end, .5);
    if (!length || euclidean(middle, route.points[0]) < 36 || euclidean(middle, route.points[route.points.length - 1]) < 36) {
      continue;
    }
    const shared = nearby.some(other => other.segments.some(otherSegment => {
      if (middle.x < otherSegment.left || middle.x > otherSegment.right || middle.y < otherSegment.top || middle.y > otherSegment.bottom) {
        return false;
      }
      const parallel = Math.abs(segment.direction.x * otherSegment.direction.x + segment.direction.y * otherSegment.direction.y);
      return parallel > .94 && pointLineDistance(middle, otherSegment.start, otherSegment.end) < 10;
    }));
    if (shared) {
      run += length;
    } else {
      if (run >= 32) {
        overlap += run;
      }
      run = 0;
    }
  }
  return overlap + (run >= 32 ? run : 0);
}

function routeLength(route: RoutedConnection): number {
  return reservation(route).points.reduce((sum, point, index, points) => sum + (index ? euclidean(points[index - 1], point) : 0), 0);
}

function curveLength(curve: RouteCubic): number {
  const points = flattenCurve(curve) ?? [curve.start, curve.end];
  return points.reduce((sum, point, index) => sum + (index ? euclidean(points[index - 1], point) : 0), 0);
}

function flattenCurve(curve: RouteCubic, depth = 0): Point[] | undefined {
  const flatness = Math.max(pointLineDistance(curve.control1, curve.start, curve.end), pointLineDistance(curve.control2, curve.start, curve.end));
  if (flatness <= .15) {
    return [curve.start, curve.end];
  }
  if (depth >= 12) {
    return undefined;
  }
  const a = interpolate(curve.start, curve.control1, .5);
  const b = interpolate(curve.control1, curve.control2, .5);
  const c = interpolate(curve.control2, curve.end, .5);
  const d = interpolate(a, b, .5);
  const e = interpolate(b, c, .5);
  const middle = interpolate(d, e, .5);
  const left = flattenCurve({ start: curve.start, control1: a, control2: d, end: middle }, depth + 1);
  const right = flattenCurve({ start: middle, control1: e, control2: c, end: curve.end }, depth + 1);
  return left && right ? [...left.slice(0, -1), ...right] : undefined;
}

function cubicPoint(curve: RouteCubic, t: number): Point {
  const rest = 1 - t;
  return {
    x: rest ** 3 * curve.start.x + 3 * rest ** 2 * t * curve.control1.x + 3 * rest * t ** 2 * curve.control2.x + t ** 3 * curve.end.x,
    y: rest ** 3 * curve.start.y + 3 * rest ** 2 * t * curve.control1.y + 3 * rest * t ** 2 * curve.control2.y + t ** 3 * curve.end.y
  };
}

function cubicTangent(curve: RouteCubic, t: number): Point {
  return {
    x: 3 * (1 - t) ** 2 * (curve.control1.x - curve.start.x) + 6 * (1 - t) * t * (curve.control2.x - curve.control1.x) + 3 * t ** 2 * (curve.end.x - curve.control2.x),
    y: 3 * (1 - t) ** 2 * (curve.control1.y - curve.start.y) + 6 * (1 - t) * t * (curve.control2.y - curve.control1.y) + 3 * t ** 2 * (curve.end.y - curve.control2.y)
  };
}

function cubicBounds(curve: RouteCubic): GraphRect {
  const points = [curve.start, curve.control1, curve.control2, curve.end];
  const left = Math.min(...points.map(point => point.x));
  const top = Math.min(...points.map(point => point.y));
  return { left, top, width: Math.max(...points.map(point => point.x)) - left, height: Math.max(...points.map(point => point.y)) - top };
}

function rectanglesMeet(left: GraphRect, right: GraphRect): boolean {
  return left.left <= right.left + right.width && left.left + left.width >= right.left
    && left.top <= right.top + right.height && left.top + left.height >= right.top;
}

function clearLine(start: Point, end: Point, cards: readonly Rect[], portalOwner?: string): boolean {
  return !cards.some(card => card.id !== portalOwner && lineHits(start, end, card));
}

function lineHits(start: Point, end: Point, card: Rect): boolean {
  let low = 0;
  let high = 1;
  for (const [from, to, minimum, maximum] of [[start.x, end.x, card.left, card.right], [start.y, end.y, card.top, card.bottom]]) {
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
