import type { Point } from "../../../contracts/index.js";

/** Removes duplicate and collinear route points. */
export function simplify(points: readonly Point[]): Point[] {
  const unique = removeDuplicates(points);
  return unique.filter(
    (point, index) => index === 0 || index === unique.length - 1 || !collinear(unique[index - 1], point, unique[index + 1]),
  );
}

/** Drops consecutive points with identical coordinates. */
export function removeDuplicates(points: readonly Point[]): Point[] {
  return points.filter((point, index) => index === 0 || !samePoint(point, points[index - 1])).map((point) => ({ ...point }));
}

/** Keeps only the first occurrence of each coordinate pair. */
export function uniquePoints(points: readonly Point[]): Point[] {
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

/** Checks equality of both coordinates. */
export function samePoint(left: Point, right: Point): boolean {
  return left.x === right.x && left.y === right.y;
}

/** Measures Manhattan distance between two points. */
export function distance(start: Point, end: Point): number {
  return Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
}

/** Moves a fixed distance from the start toward the end. */
export function towards(start: Point, end: Point, amount: number): Point {
  const length = euclidean(start, end);
  if (!length || !amount) {
    return { ...start };
  }

  // Normalize the endpoint difference so the requested amount is measured in world units.
  return { x: start.x + ((end.x - start.x) / length) * amount, y: start.y + ((end.y - start.y) / length) * amount };
}

/** Rejects nonfinite route anchors. */
export function validatePoint(point: Point): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new TypeError("Route anchors need finite coordinates.");
  }
}

/** Measures the shortest distance to a finite line segment. */
export function pointLineDistance(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const square = dx * dx + dy * dy;
  // The dot product divided by squared length gives the projected fraction along the segment.
  // Clamp it so a point past either end measures to that endpoint.
  const t = square ? Math.min(1, Math.max(0, ((point.x - start.x) * dx + (point.y - start.y) * dy) / square)) : 0;
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

/** Interpolates between two canvas points. */
export function interpolate(start: Point, end: Point, t: number): Point {
  return { x: start.x * (1 - t) + end.x * t, y: start.y * (1 - t) + end.y * t };
}

/** Measures the straight-line distance between two points. */
export function euclidean(start: Point, end: Point): number {
  return Math.hypot(end.x - start.x, end.y - start.y);
}
