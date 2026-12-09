import type { RoutedConnection } from "./route-types.js";
import type { Point } from "../../../contracts/index.js";
import type { GraphRect } from "../geometry.js";
import { ownedRoutes } from "./route-state.js";
import { flattenCurve } from "./route-cubics.js";
import { euclidean, interpolate, pointLineDistance } from "./route-geometry.js";
import { rectanglesMeet } from "./route-obstacles.js";

const ROUTE_RESERVATION = {
  maximumSamplesPerSegment: 128,
  sampleSpacing: 12,
  corridorRadius: 10,
  nearbyPadding: 12,
  endpointGap: 36,
  minimumOverlap: 32,
  parallelThreshold: 0.94,
} as const;

const reservationCache = new WeakMap<RoutedConnection, Reservation>();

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

function reservation(route: RoutedConnection): Reservation {
  // Only planner-owned routes can reuse geometry cached by object identity.
  const cached = ownedRoutes.has(route) ? reservationCache.get(route) : undefined;
  if (cached) {
    return cached;
  }

  const points = route.curves?.length
    ? route.curves.flatMap((curve) => flattenCurve(curve) ?? [curve.start, curve.end])
    : route.points;
  const { maximumSamplesPerSegment, sampleSpacing, corridorRadius } = ROUTE_RESERVATION;
  const sampled: Point[] = [];
  // Split long flat sections too, so one midpoint cannot represent an entire long shared run.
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

/** Measures parallel corridor length shared with occupied routes. */
export function overlapLength(route: RoutedConnection, occupied: readonly RoutedConnection[]): number {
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
    // Links may share a port approach. Only count overlap away from the endpoints.
    if (
      !length ||
      euclidean(middle, route.points[0]) < endpointGap ||
      euclidean(middle, route.points[route.points.length - 1]) < endpointGap
    ) {
      continue;
    }

    const shared = nearby.some((other) => other.segments.some((otherSegment) => sharesCorridor(segment, otherSegment, middle)));
    if (shared) {
      run += length;
    } else {
      // Charge sustained overlap and ignore isolated near passes.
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

  // The absolute dot product treats parallel routes in either travel direction as sharing the corridor.
  const parallel = Math.abs(segment.direction.x * otherSegment.direction.x + segment.direction.y * otherSegment.direction.y);
  return (
    parallel > ROUTE_RESERVATION.parallelThreshold &&
    pointLineDistance(middle, otherSegment.start, otherSegment.end) < ROUTE_RESERVATION.corridorRadius
  );
}

/** Measures the route using its sampled segments. */
export function routeLength(route: RoutedConnection): number {
  return reservation(route).points.reduce(
    (sum, point, index, points) => sum + (index ? euclidean(points[index - 1], point) : 0),
    0,
  );
}
