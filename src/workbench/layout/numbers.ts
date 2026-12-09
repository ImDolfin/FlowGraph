/** Padding between a positioned panel and the workspace edge. */
export const PANEL_EDGE_MARGIN = 16;

/** Rejects unusable geometry before calculations or placement searches can propagate it. */
export function assertFiniteGeometry(...values: number[]): void {
  // A non-finite coordinate can make a placement search skip valid candidates or fail to stop.
  if (values.some((value) => !Number.isFinite(value))) {
    throw new TypeError("Panel geometry must contain finite numbers.");
  }
}
