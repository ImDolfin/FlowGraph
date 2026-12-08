/** Rejects unusable geometry before calculations or placement searches can propagate it. */
export function assertFiniteGeometry(...values: number[]): void {
  if (values.some((value) => !Number.isFinite(value))) {
    throw new TypeError("Panel geometry must contain finite numbers.");
  }
}
