import type { Point } from "../../../contracts/index.js";
import type { RouteCubic } from "./route-types.js";
import { interpolate, euclidean, pointLineDistance } from "./route-geometry.js";
import type { GraphRect } from "../geometry.js";

const STRAIGHT_SECTION_TOLERANCE = { squaredLengthFloor: 1e-24, ratio: 1e-10 } as const;

const CURVE_FLATTENING = { flatness: 0.15, maximumDepth: 12 } as const;

/** Represents a straight segment as a cubic. */
export function straightCurve(start: Point, end: Point): RouteCubic {
  return { start, control1: interpolate(start, end, 1 / 3), control2: interpolate(start, end, 2 / 3), end };
}

/** Checks whether both cubic controls lie along the endpoint line. */
export function straightSection(curve: RouteCubic): boolean {
  const dx = curve.end.x - curve.start.x;
  const dy = curve.end.y - curve.start.y;
  const { squaredLengthFloor, ratio } = STRAIGHT_SECTION_TOLERANCE;
  // The cross products measure line alignment. Scale their tolerance with the squared chord length.
  const tolerance = Math.max(squaredLengthFloor, dx * dx + dy * dy) * ratio;
  return (
    Math.abs(dx * (curve.control1.y - curve.start.y) - dy * (curve.control1.x - curve.start.x)) <= tolerance &&
    Math.abs(dx * (curve.control2.y - curve.start.y) - dy * (curve.control2.x - curve.start.x)) <= tolerance
  );
}

/** Estimates a cubic's length by flattening it. */
export function curveLength(curve: RouteCubic): number {
  const points = flattenCurve(curve) ?? [curve.start, curve.end];
  return points.reduce((sum, point, index) => sum + (index ? euclidean(points[index - 1], point) : 0), 0);
}

/** Subdivides a cubic into points within the configured flatness tolerance. */
export function flattenCurve(curve: RouteCubic, depth = 0): Point[] | undefined {
  // A cubic stays within the convex hull of its controls. A thin hull can use a single chord.
  const flatness = Math.max(
    pointLineDistance(curve.control1, curve.start, curve.end),
    pointLineDistance(curve.control2, curve.start, curve.end),
  );
  if (flatness <= CURVE_FLATTENING.flatness) {
    return [curve.start, curve.end];
  }

  if (depth >= CURVE_FLATTENING.maximumDepth) {
    return undefined;
  }

  // Split at the midpoint with de Casteljau subdivision to preserve the original curve.
  const a = interpolate(curve.start, curve.control1, 0.5);
  const b = interpolate(curve.control1, curve.control2, 0.5);
  const c = interpolate(curve.control2, curve.end, 0.5);
  const d = interpolate(a, b, 0.5);
  const e = interpolate(b, c, 0.5);
  const middle = interpolate(d, e, 0.5);

  const left = flattenCurve({ start: curve.start, control1: a, control2: d, end: middle }, depth + 1);
  const right = flattenCurve({ start: middle, control1: e, control2: c, end: curve.end }, depth + 1);
  return left && right ? [...left.slice(0, -1), ...right] : undefined;
}

/** Evaluates a cubic at the supplied parameter. */
export function cubicPoint(curve: RouteCubic, t: number): Point {
  const rest = 1 - t;
  return {
    x:
      rest ** 3 * curve.start.x +
      3 * rest ** 2 * t * curve.control1.x +
      3 * rest * t ** 2 * curve.control2.x +
      t ** 3 * curve.end.x,
    y:
      rest ** 3 * curve.start.y +
      3 * rest ** 2 * t * curve.control1.y +
      3 * rest * t ** 2 * curve.control2.y +
      t ** 3 * curve.end.y,
  };
}

/** Evaluates the tangent vector at the supplied cubic parameter. */
export function cubicTangent(curve: RouteCubic, t: number): Point {
  // Differentiating a cubic gives a quadratic over the three successive handle differences.
  return {
    x:
      3 * (1 - t) ** 2 * (curve.control1.x - curve.start.x) +
      6 * (1 - t) * t * (curve.control2.x - curve.control1.x) +
      3 * t ** 2 * (curve.end.x - curve.control2.x),
    y:
      3 * (1 - t) ** 2 * (curve.control1.y - curve.start.y) +
      6 * (1 - t) * t * (curve.control2.y - curve.control1.y) +
      3 * t ** 2 * (curve.end.y - curve.control2.y),
  };
}

/** Bounds the endpoint and control points of a cubic. */
export function cubicBounds(curve: RouteCubic): GraphRect {
  // These bounds enclose the entire curve without solving for its axis extrema.
  const points = [curve.start, curve.control1, curve.control2, curve.end];
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  return {
    left,
    top,
    width: Math.max(...points.map((point) => point.x)) - left,
    height: Math.max(...points.map((point) => point.y)) - top,
  };
}
