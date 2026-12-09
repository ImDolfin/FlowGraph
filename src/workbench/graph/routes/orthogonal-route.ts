import type { Point } from "../../../contracts/index.js";
import type { Rect, RoutedConnection, RouteObstacle, RouteOptions } from "./route-types.js";
import { inside, rectangle, compareRects, inflate } from "./route-obstacles.js";
import {
  CLEARANCES,
  EPSILON,
  ROUTE_BOUNDS_ERROR,
  ROUTE_OVERLAP_COST,
  PAINTED_ROUTE_CLEARANCE,
  ROUTE_OBSTACLE_CLEARANCE,
  OUTER_DETOUR_MARGIN,
} from "./route-settings.js";
import { planOrthogonalGuide } from "./guide-planner.js";
import { validatePoint } from "./route-geometry.js";
import { orthogonalContact, type OrthogonalGuideRequest, orthogonalPathCost, validOrthogonalGuide } from "./guide-geometry.js";
import { straightCurve } from "./route-cubics.js";
import { captionSpace, assemble } from "./route-output.js";
import { GRAPH_CONNECTION_STYLE } from "../types.js";
import { orthogonalGuides, ownedRoutes } from "./route-state.js";
import { overlapLength } from "./route-reservations.js";
import { ROUTE_AXIS } from "../geometry.js";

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

/** Plans or retains a cardinal route between the port anchors. */
export function orthogonalRoute(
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
    // Try the preferred clearance first. Keep an adapted route when replanning gives no improvement.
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
  // Straight cubics let cardinal segments use the same marker and caption machinery as splines.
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
  // Include the whole steering disk in the route bounds even when contact is at the rim.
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
  // The gates extend each horizontal port rail to the outside edge of its padded card.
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
  // Keep the link visible and attached to its guide even when cards block every planned route.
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

function slideOrthogonalContact(input: readonly Point[], center: Point, radius: number, segment: number): readonly Point[] {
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

  // Use the along-axis gap to compute how far the segment can shift across the disk.
  const reach = radius ? radius * Math.sqrt(Math.max(0, 1 - (distance / radius) ** 2)) : 0;
  const allowedLow = center[axis] - reach;
  const allowedHigh = center[axis] + reach;

  // Favor the overlap with the interval between neighboring coordinates, keeping the current position when it fits.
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

function adaptGuides(points: readonly Point[], sourceDelta: Point, targetDelta: Point): readonly Point[] | undefined {
  const adapted = points.map((point) => ({ ...point }));
  for (const axis of [ROUTE_AXIS.x, ROUTE_AXIS.y]) {
    // Move each equal-coordinate run together to preserve its cardinal alignment.
    let first = 0;
    while (first < points.length) {
      let last = first;
      while (last + 1 < points.length && points[last + 1][axis] === points[first][axis]) {
        ++last;
      }

      const sourceAttached = first < 2;
      const targetAttached = last >= points.length - 2;
      // A shared axis run cannot follow both ports when their translations disagree.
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

  // Reject a moved segment that flips direction. A zero-length segment can be simplified later.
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
