import type { GraphRect } from "../geometry.js";
import type { Point } from "../../contracts/document.js";
import type { GraphConnectionStyle } from "../types.js";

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
export interface Rect extends RouteObstacle {
  readonly right: number;
  readonly bottom: number;
  /** Padding already included in the rectangle's edges. */
  readonly clearance: number;
}
