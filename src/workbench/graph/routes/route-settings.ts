/** Tolerance for route coordinates and intersection checks. */
export const EPSILON = 1e-7;

/** Preferred and maximum spacing between a route and a card. */
export const ROUTE_OBSTACLE_CLEARANCE = 24;

/** Obstacle clearances tried in descending order. */
export const CLEARANCES = [ROUTE_OBSTACLE_CLEARANCE, 12, 4] as const;

/** Clearance needed by the painted connection. */
export const PAINTED_ROUTE_CLEARANCE = 2.5;

/** Gap beyond the outermost obstacle when searching for a detour. */
export const OUTER_DETOUR_MARGIN = 24;

// The planner can accept overlap when avoiding it would add a costly detour.
/** Cost per unit of shared corridor. */
export const ROUTE_OVERLAP_COST = 12;

/** Message for route extents that cannot be represented finitely. */
export const ROUTE_BOUNDS_ERROR = "Route bounds must have finite extents.";
