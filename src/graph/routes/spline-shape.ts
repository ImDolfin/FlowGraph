import type { Point } from "../../contracts/document.js";
import type { RouteCubic } from "./route-types.js";
import { straightCurve, flattenCurve } from "./route-cubics.js";
import { euclidean, validatePoint } from "./route-geometry.js";

const INTERIOR_SLOPE_WEIGHT = 1.5;

const SPLINE_ENDPOINT_REACH = {
  compactDistanceRatio: 0.45,
  compactVerticalRatio: 0.01,
  compactVerticalLimit: 4,
  minimum: 8,
  distanceRatio: 0.2,
} as const;

const SPLINE_BOUNDS = {
  minimumOvershoot: 24,
  automaticOvershootRatio: 0.5,
  horizontalGuideOvershootRatio: 0.2,
  verticalGuideOvershootRatio: 0.25,
  corridorBowRatio: 0.12,
} as const;

const SPLINE_INTERVAL_DISTANCE_FLOOR = 1e-6;

const SPLINE_MINIMUM_HANDLE_RATIO = 1e-6;

const SEGMENT_CROSS_PRODUCT_TOLERANCE = 1e-8;

/** Fits cubic sections with horizontal endpoint derivatives. */
export function clampedSpline(knots: readonly Point[], terminalSpeed: number, compactAutomatic = false): readonly RouteCubic[] {
  if (knots.length < 2) {
    return [straightCurve(knots[0], knots[0])];
  }

  const intervals = knots
    .slice(1)
    .map((point, index) => Math.sqrt(Math.max(SPLINE_INTERVAL_DISTANCE_FLOOR, euclidean(knots[index], point))));
  const derivatives = splineTerminalDerivatives(knots, intervals, terminalSpeed, compactAutomatic);
  solveSplineInterior(knots, intervals, derivatives);

  const curves = knots.slice(1).map((end, index) => ({
    start: knots[index],
    control1: {
      x: knots[index].x + (derivatives[index].x / 3) * intervals[index],
      y: knots[index].y + (derivatives[index].y / 3) * intervals[index],
    },
    control2: {
      x: end.x - (derivatives[index + 1].x / 3) * intervals[index],
      y: end.y - (derivatives[index + 1].y / 3) * intervals[index],
    },
    end,
  }));

  for (const curve of curves) {
    validatePoint(curve.control1);
    validatePoint(curve.control2);
  }

  return curves;
}

function splineTerminalDerivatives(
  knots: readonly Point[],
  intervals: readonly number[],
  terminalSpeed: number,
  compactAutomatic: boolean,
): Point[] {
  const derivatives = knots.map(() => ({ x: 0, y: 0 }));
  const last = knots.length - 1;
  const horizontal = knots[last].x - knots[0].x;
  const vertical = Math.abs(knots[last].y - knots[0].y);
  const { compactDistanceRatio, compactVerticalRatio, compactVerticalLimit, minimum, distanceRatio } = SPLINE_ENDPOINT_REACH;
  const compactReach =
    compactAutomatic && knots.length === 2
      ? compactDistanceRatio * Math.hypot(horizontal, Math.min(compactVerticalLimit, vertical * compactVerticalRatio))
      : Infinity;
  const terminalReach = Math.min(Math.max(minimum, euclidean(knots[0], knots[last]) * distanceRatio), compactReach);

  derivatives[0] = {
    x: ((Math.min(euclidean(knots[0], knots[1]) / 3, terminalReach) * 3) / intervals[0]) * terminalSpeed,
    y: 0,
  };
  derivatives[last] = {
    x: ((Math.min(euclidean(knots[last - 1], knots[last]) / 3, terminalReach) * 3) / intervals[last - 1]) * terminalSpeed,
    y: 0,
  };
  return derivatives;
}

function solveSplineInterior(knots: readonly Point[], intervals: readonly number[], derivatives: Point[]): void {
  const last = knots.length - 1;
  const diagonal = new Array<number>(knots.length).fill(0);
  const upper = new Array<number>(knots.length).fill(0);
  const values = knots.map(() => ({ x: 0, y: 0 }));
  for (let index = 1; index < last; ++index) {
    const before = intervals[index - 1];
    const after = intervals[index];
    const beforeWeight = before / (before + after);
    const afterWeight = after / (before + after);
    const lower = afterWeight / 2;
    diagonal[index] = 1;
    upper[index] = beforeWeight / 2;
    values[index] = {
      x:
        INTERIOR_SLOPE_WEIGHT *
        (afterWeight * ((knots[index].x - knots[index - 1].x) / before) +
          beforeWeight * ((knots[index + 1].x - knots[index].x) / after)),
      y:
        INTERIOR_SLOPE_WEIGHT *
        (afterWeight * ((knots[index].y - knots[index - 1].y) / before) +
          beforeWeight * ((knots[index + 1].y - knots[index].y) / after)),
    };
    if (index === 1) {
      values[index].x -= lower * derivatives[0].x;
    } else {
      const factor = lower / diagonal[index - 1];
      diagonal[index] -= factor * upper[index - 1];
      values[index].x -= factor * values[index - 1].x;
      values[index].y -= factor * values[index - 1].y;
    }
  }

  for (let index = last - 1; index > 0; --index) {
    derivatives[index] = {
      x: (values[index].x - upper[index] * derivatives[index + 1].x) / diagonal[index],
      y: (values[index].y - upper[index] * derivatives[index + 1].y) / diagonal[index],
    };
  }
}

/** Rejects oversized, degenerate, or self-crossing spline geometry. */
export function reasonableSpline(curves: readonly RouteCubic[], knots: readonly Point[], automatic = false): boolean {
  const left = Math.min(...knots.map((point) => point.x));
  const right = Math.max(...knots.map((point) => point.x));
  const top = Math.min(...knots.map((point) => point.y));
  const bottom = Math.max(...knots.map((point) => point.y));
  const { minimumOvershoot, automaticOvershootRatio, horizontalGuideOvershootRatio, verticalGuideOvershootRatio } =
    SPLINE_BOUNDS;
  const corridorBow = automatic && knots.length > 2 ? Math.max(right - left, bottom - top) * SPLINE_BOUNDS.corridorBowRatio : 0;
  const horizontal = Math.max(
    minimumOvershoot,
    (right - left) * (automatic ? automaticOvershootRatio : horizontalGuideOvershootRatio),
    corridorBow,
  );
  const vertical = Math.max(
    minimumOvershoot,
    (bottom - top) * (automatic ? automaticOvershootRatio : verticalGuideOvershootRatio),
    corridorBow,
  );
  const samples: Point[] = [];

  for (const [index, curve] of curves.entries()) {
    if (index > 0) {
      const before = curves[index - 1];
      const scale = Math.min(euclidean(before.start, before.end), euclidean(curve.start, curve.end));
      if (
        euclidean(before.control2, before.end) <= scale * SPLINE_MINIMUM_HANDLE_RATIO ||
        euclidean(curve.start, curve.control1) <= scale * SPLINE_MINIMUM_HANDLE_RATIO
      ) {
        return false;
      }
    }

    const points = flattenCurve(curve);
    if (
      !points ||
      !points.every(
        (point) =>
          Number.isFinite(point.x) &&
          Number.isFinite(point.y) &&
          point.x >= left - horizontal &&
          point.x <= right + horizontal &&
          point.y >= top - vertical &&
          point.y <= bottom + vertical,
      )
    ) {
      return false;
    }

    samples.push(...points.slice(samples.length ? 1 : 0));
  }

  return !splineCrossesItself(samples);
}

function splineCrossesItself(samples: readonly Point[]): boolean {
  for (let first = 1; first < samples.length; ++first) {
    const a = samples[first - 1];
    const b = samples[first];
    for (let second = first + 2; second < samples.length; ++second) {
      const c = samples[second - 1];
      const d = samples[second];
      if (
        Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
        Math.min(a.x, b.x) > Math.max(c.x, d.x) ||
        Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
        Math.min(a.y, b.y) > Math.max(c.y, d.y)
      ) {
        continue;
      }

      const cross = (start: Point, end: Point, point: Point): number =>
        (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x);
      const opposite = (one: number, two: number): boolean =>
        (one > SEGMENT_CROSS_PRODUCT_TOLERANCE && two < -SEGMENT_CROSS_PRODUCT_TOLERANCE) ||
        (one < -SEGMENT_CROSS_PRODUCT_TOLERANCE && two > SEGMENT_CROSS_PRODUCT_TOLERANCE);
      if (opposite(cross(a, b, c), cross(a, b, d)) && opposite(cross(c, d, a), cross(c, d, b))) {
        return true;
      }
    }
  }

  return false;
}
