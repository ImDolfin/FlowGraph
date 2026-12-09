import type { RoutedConnection } from "./route-types.js";
import type { Point } from "../../../contracts/index.js";
import { validatePoint } from "./route-geometry.js";

const SVG_COORDINATE_PATTERN = /[-+]?(?:\d*\.?\d+)(?:[eE][-+]?\d+)?/g;

/** Recognizes routes whose cached state is owned by the planner. */
export const ownedRoutes = new WeakSet<RoutedConnection>();

/** Tracks the endpoint positions used to judge route retention. */
export const retentionOrigins = new WeakMap<RoutedConnection, { readonly start: Point; readonly end: Point }>();

/** Retains cardinal guide state for each owned route. */
export const orthogonalGuides = new WeakMap<
  RoutedConnection,
  {
    readonly guided: boolean;
    readonly radius: number;
    readonly points: readonly Point[];
    readonly segment: number;
  }
>();

const flowInfluences = new WeakMap<RoutedConnection, number>();

/** Retains a fitted knot sequence for each owned spline. */
export const manualSplines = new WeakMap<RoutedConnection, ManualSpline>();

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
  // The generated M, L and C commands contain alternating absolute x and y values.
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

function translateRouteState(route: RoutedConnection, translated: RoutedConnection, move: (point: Point) => Point): void {
  // Move stored world positions with the painted geometry. Section indices and parameters still refer to the same shape.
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
