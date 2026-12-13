import type { Point } from "../../contracts/index.js";
import type { RouteObstacle, RouteOptions, RoutedConnection } from "./routes/route-types.js";
import { GRAPH_CONNECTION_STYLE } from "./types.js";
import { validatePoint } from "./routes/route-geometry.js";
import { orthogonalRoute } from "./routes/orthogonal-route.js";
import { curvedRoute } from "./routes/curved-route.js";
import { rectangle } from "./routes/route-obstacles.js";
import { captionSpace } from "./routes/route-output.js";
export { ROUTE_OBSTACLE_CLEARANCE } from "./routes/route-settings.js";
export { translateRoutedConnection } from "./routes/route-state.js";
export type { RouteCubic, RouteObstacle, RouteOptions, RoutedConnection } from "./routes/route-types.js";

/**
 * Narrows the route's caption capacity when painted text needs more vertical clearance.
 * @param route Route whose marker remains fixed.
 * @param verticalExtent Largest distance from the marker to the caption's painted bounds.
 * @param obstacles Measured world-space card bounds.
 * @returns Available caption width in world units.
 */
export function measuredCaptionWidth(
  route: RoutedConnection,
  verticalExtent: number,
  obstacles: readonly RouteObstacle[],
): number {
  const normalClearance = 24;
  if (verticalExtent <= normalClearance || route.captionMaxWidth <= 0) {
    return route.captionMaxWidth;
  }

  const width = captionSpace(route.midpoint, obstacles.map(rectangle), verticalExtent);
  return Math.min(route.captionMaxWidth, width ?? 0);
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

  // Validate shared options before dispatching to either routing style.
  if (options.waypointRadius !== undefined && (!Number.isFinite(options.waypointRadius) || options.waypointRadius < 0)) {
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
