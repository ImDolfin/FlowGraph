import type { Rect, RouteObstacle, RouteCubic } from "./route-types.js";
import type { Point } from "../../contracts/document.js";
import { EPSILON, PAINTED_ROUTE_CLEARANCE } from "./route-settings.js";
import { validatePoint, distance } from "./route-geometry.js";
import { cubicBounds, flattenCurve } from "./route-cubics.js";
import type { GraphRect } from "../geometry.js";

const paintedCache = new WeakMap<readonly Rect[], readonly Rect[]>();

/** Checks all consecutive path segments against the obstacles. */
export function clearPath(points: readonly Point[], cards: readonly Rect[]): boolean {
  for (let index = 1; index < points.length; ++index) {
    if (!clearSegment(points[index - 1], points[index], cards)) {
      return false;
    }
  }

  return true;
}

function clearSegment(start: Point, end: Point, cards: readonly Rect[], portalOwner?: string): boolean {
  return !cards.some((card) => card.id !== portalOwner && penetrates(start, end, card));
}

function penetrates(start: Point, end: Point, card: Rect): boolean {
  // An inflated boundary has room for a stroke; an actual card boundary does not.
  const inset = card.clearance > 0 ? EPSILON : -EPSILON;
  if (start.y === end.y) {
    return (
      start.y > card.top + inset &&
      start.y < card.bottom - inset &&
      Math.max(start.x, end.x) > card.left + EPSILON &&
      Math.min(start.x, end.x) < card.right - EPSILON
    );
  }

  return (
    start.x > card.left + inset &&
    start.x < card.right - inset &&
    Math.max(start.y, end.y) > card.top + EPSILON &&
    Math.min(start.y, end.y) < card.bottom - EPSILON
  );
}

/** Checks whether a point is strictly inside a route obstacle. */
export function inside(point: Point, card: Rect): boolean {
  return (
    point.x > card.left + EPSILON &&
    point.x < card.right - EPSILON &&
    point.y > card.top + EPSILON &&
    point.y < card.bottom - EPSILON
  );
}

/** Normalizes an obstacle and validates its bounds. */
export function rectangle(card: RouteObstacle): Rect {
  validatePoint({ x: card.left, y: card.top });
  if (
    !Number.isFinite(card.width) ||
    !Number.isFinite(card.height) ||
    card.width < 0 ||
    card.height < 0 ||
    !Number.isFinite(card.left + card.width) ||
    !Number.isFinite(card.top + card.height)
  ) {
    throw new TypeError("Route obstacles need finite, nonnegative bounds.");
  }

  return { ...card, right: card.left + card.width, bottom: card.top + card.height, clearance: 0 };
}

/** Expands an obstacle by the requested clearance. */
export function inflate(card: Rect, clearance: number): Rect {
  return {
    ...card,
    left: card.left - clearance,
    top: card.top - clearance,
    width: card.width + clearance * 2,
    height: card.height + clearance * 2,
    right: card.right + clearance,
    bottom: card.bottom + clearance,
    clearance,
  };
}

/** Orders obstacles deterministically for route search. */
export function compareRects(left: Rect, right: Rect): number {
  return (
    left.left - right.left ||
    left.top - right.top ||
    left.width - right.width ||
    left.height - right.height ||
    (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
  );
}

/** Measures an obstacle's distance from the two endpoints. */
export function detourDistance(card: Rect, start: Point, end: Point): number {
  const center = { x: card.left / 2 + card.right / 2, y: card.top / 2 + card.bottom / 2 };
  return distance(start, center) + distance(center, end);
}

/** Checks flattened curves against card interiors and endpoint portals. */
export function clearRenderedCurves(
  curves: readonly RouteCubic[],
  cards: readonly Rect[],
  sourceId: string,
  targetId?: string,
): boolean {
  const painted = paintedBounds(cards);
  return curves.every((curve, index) => {
    const bounds = cubicBounds(curve);
    // Skip subdivision when the control bounds clear every painted obstacle.
    const nearby = painted.filter((card) => rectanglesMeet(bounds, card));
    if (!nearby.length) {
      return true;
    }

    const samples = flattenCurve(curve);
    if (!samples) {
      return false;
    }

    return nearby.every((card) => {
      // Only the contiguous samples at each endpoint can use its card's portal exception.
      let sourceExit = 0;
      let targetEntry = samples.length;
      if (index === 0 && card.id === sourceId && inside(samples[0], card)) {
        sourceExit = firstOutsideSample(samples, card);
      }

      if (index === curves.length - 1 && card.id === targetId && inside(samples[samples.length - 1], card)) {
        targetEntry = samples.length - 1;
        while (targetEntry > 0 && inside(samples[targetEntry - 1], card)) {
          --targetEntry;
        }
      }

      return samples.every((point, next) => {
        if (!next || !lineHits(samples[next - 1], point, card)) {
          return true;
        }

        const from = samples[next - 1];
        // Permit the endpoint run through its card while it stays on the outward side of the port.
        const sourceRail = next <= sourceExit && Math.min(from.x, point.x) >= curves[0].start.x - EPSILON;
        const targetRail = next >= targetEntry && Math.max(from.x, point.x) <= curves[curves.length - 1].end.x + EPSILON;
        return sourceRail || targetRail;
      });
    });
  });
}

function firstOutsideSample(samples: readonly Point[], card: Rect): number {
  const index = samples.findIndex((point) => !inside(point, card));
  return index < 0 ? samples.length : index;
}

function paintedBounds(cards: readonly Rect[]): readonly Rect[] {
  let painted = paintedCache.get(cards);
  if (!painted) {
    painted = cards.map((card) => inflate(card, PAINTED_ROUTE_CLEARANCE));
    paintedCache.set(cards, painted);
  }

  return painted;
}

/** Checks whether route bounds overlap or touch. */
export function rectanglesMeet(left: GraphRect, right: GraphRect): boolean {
  return (
    left.left <= right.left + right.width &&
    left.left + left.width >= right.left &&
    left.top <= right.top + right.height &&
    left.top + left.height >= right.top
  );
}

/** Checks straight-line traversal through the obstacles. */
export function clearLine(start: Point, end: Point, cards: readonly Rect[], portalOwner?: string): boolean {
  return !cards.some((card) => card.id !== portalOwner && lineHits(start, end, card));
}

function lineHits(start: Point, end: Point, card: Rect): boolean {
  // Clip the segment's parameter interval against the card on each axis.
  // The same parameter must satisfy both axes to enter the card.
  let low = 0;
  let high = 1;
  for (const [from, to, minimum, maximum] of [
    [start.x, end.x, card.left, card.right],
    [start.y, end.y, card.top, card.bottom],
  ]) {
    const delta = to - from;
    if (Math.abs(delta) < EPSILON) {
      // A parallel segment either misses this axis's interior or survives the whole interval.
      if (from <= minimum || from >= maximum) {
        return false;
      }

      continue;
    }

    // For x = 0 to 10, card edges at x = 3 and x = 7 allow t from 0.3 to 0.7 on this axis.
    const first = (minimum - from) / delta;
    const last = (maximum - from) / delta;
    // Sort the two crossings because a negative delta reverses their order.
    low = Math.max(low, Math.min(first, last));
    high = Math.min(high, Math.max(first, last));
    if (low >= high - EPSILON) {
      return false;
    }
  }

  return low < high && high > 0 && low < 1;
}
