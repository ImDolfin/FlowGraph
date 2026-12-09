import type { Point } from "../../contracts/document.js";
import type { RouteCubic, Rect, RoutedConnection } from "./route-types.js";
import { type GraphConnectionStyle, GRAPH_CONNECTION_STYLE } from "../types.js";
import { ROUTE_BOUNDS_ERROR } from "./route-settings.js";
import { ownedRoutes, retentionOrigins } from "./route-state.js";
import { ROUTE_COMMAND, GRAPH_CAPTION_MAX_WIDTH } from "../geometry.js";
import { curveLength, cubicPoint, cubicTangent } from "./route-cubics.js";

const CAPTION_VERTICAL_MARGIN = 24;

const CAPTION_VERTICAL_MARGINS = [32, CAPTION_VERTICAL_MARGIN] as const;

const CAPTION_HORIZONTAL_MARGIN = 12;

const CAPTION_EXTRA_HORIZONTAL_MARGIN = 8;

const CAPTION_SEARCH_STEPS = 32;

const CAPTION_SCORE_WEIGHTS = { width: 0.2, horizontal: 32, centerDistance: 0.12 } as const;

/** Builds detached route geometry and records its retention origin. */
export function assemble(
  points: readonly Point[],
  curves: readonly RouteCubic[],
  cards: readonly Rect[],
  clearance: number,
  topology: string,
  obstructed: boolean,
  retainedMarker?: RoutedConnection["marker"],
  style: GraphConnectionStyle = GRAPH_CONNECTION_STYLE.curved,
  forcedPlacement?: { readonly point: Point; readonly width: number; readonly curve: number; readonly t: number },
): RoutedConnection {
  const start = points[0];
  const end = points[points.length - 1];
  const path = routePath(points, curves, style);
  const placement = forcedPlacement ?? curveMarker(curves, cards, retainedMarker);

  const extent = [start, end, ...curves.flatMap((curve) => [curve.start, curve.control1, curve.control2, curve.end])];
  const left = Math.min(...extent.map((point) => point.x));
  const right = Math.max(...extent.map((point) => point.x));
  const top = Math.min(...extent.map((point) => point.y));
  const bottom = Math.max(...extent.map((point) => point.y));
  if (!Number.isFinite(right - left) || !Number.isFinite(bottom - top)) {
    throw new TypeError(ROUTE_BOUNDS_ERROR);
  }

  const route: RoutedConnection = {
    style,
    path,
    midpoint: placement?.point ?? { x: start.x / 2 + end.x / 2, y: start.y / 2 + end.y / 2 },
    captionMaxWidth: obstructed ? 0 : (placement?.width ?? 0),
    bounds: { left, top, width: right - left, height: bottom - top },
    points: points.map((point) => ({ ...point })),
    curves: curves.map((curve) => ({
      start: { ...curve.start },
      control1: { ...curve.control1 },
      control2: { ...curve.control2 },
      end: { ...curve.end },
    })),
    topology,
    clearance,
    ...(placement ? { marker: { curve: placement.curve, t: placement.t } } : {}),
    obstructed: obstructed || !placement,
  };

  ownedRoutes.add(route);
  retentionOrigins.set(route, { start: { ...start }, end: { ...end } });
  return route;
}

function routePath(points: readonly Point[], curves: readonly RouteCubic[], style: GraphConnectionStyle): string {
  const start = points[0];
  let path = `${ROUTE_COMMAND.move} ${start.x} ${start.y}`;
  const entireAxis =
    curves.length > 0 &&
    (curves.every((curve) => [curve.start, curve.control1, curve.control2, curve.end].every((point) => point.y === start.y)) ||
      curves.every((curve) => [curve.start, curve.control1, curve.control2, curve.end].every((point) => point.x === start.x)));

  if (style === GRAPH_CONNECTION_STYLE.orthogonal) {
    for (const point of points.slice(1)) {
      path += ` ${ROUTE_COMMAND.line} ${point.x} ${point.y}`;
    }
  } else if (entireAxis) {
    for (const curve of curves) {
      path += ` ${ROUTE_COMMAND.line} ${curve.end.x} ${curve.end.y}`;
    }
  } else {
    for (const curve of curves) {
      path +=
        ` ${ROUTE_COMMAND.cubic} ${curve.control1.x} ${curve.control1.y} ${curve.control2.x} ${curve.control2.y}` +
        ` ${curve.end.x} ${curve.end.y}`;
    }
  }

  return path;
}

function curveMarker(
  curves: readonly RouteCubic[],
  cards: readonly Rect[],
  previous?: RoutedConnection["marker"],
): { point: Point; width: number; curve: number; t: number } | undefined {
  const retained = retainedCurveMarker(curves, cards, previous);
  if (retained) {
    return retained;
  }

  const lengths = curves.map((curve) => curveLength(curve));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  // Try extra clearance first and relax it only if no sampled point fits.
  for (const margin of CAPTION_VERTICAL_MARGINS) {
    let distanceBefore = 0;
    let best: { point: Point; width: number; curve: number; t: number } | undefined;
    let bestScore = -Infinity;
    for (const [index, curve] of curves.entries()) {
      for (let step = 1; step < CAPTION_SEARCH_STEPS; ++step) {
        const t = step / CAPTION_SEARCH_STEPS;
        const point = cubicPoint(curve, t);
        const preferredWidth = captionSpace(point, cards, margin);
        if (preferredWidth === undefined) {
          continue;
        }

        // Breathing room chooses the point; the normal safe box determines visible text capacity.
        const width = margin === CAPTION_VERTICAL_MARGIN ? preferredWidth : captionSpace(point, cards)!;
        const tangent = cubicTangent(curve, t);
        // Normalize the tangent so a steep section scores the same regardless of curve speed.
        const horizontal = Math.abs(tangent.x) / (Math.hypot(tangent.x, tangent.y) || 1);
        // Use the section's length times t as an estimate of travel within that section.
        const score =
          preferredWidth * CAPTION_SCORE_WEIGHTS.width +
          horizontal * CAPTION_SCORE_WEIGHTS.horizontal -
          Math.abs(distanceBefore + lengths[index] * t - total / 2) * CAPTION_SCORE_WEIGHTS.centerDistance;
        if (score > bestScore) {
          bestScore = score;
          best = { point, width, curve: index, t };
        }
      }

      distanceBefore += lengths[index];
    }

    if (best) {
      return best;
    }
  }

  return undefined;
}

function retainedCurveMarker(curves: readonly RouteCubic[], cards: readonly Rect[], previous: RoutedConnection["marker"]) {
  if (!previous || !curves[previous.curve] || !(previous.t >= 0 && previous.t <= 1)) {
    return undefined;
  }

  // Retain the same curve parameter while the caption still clears nearby cards.
  const point = cubicPoint(curves[previous.curve], previous.t);
  const width = captionSpace(point, cards);
  return width === undefined ? undefined : { point, width, ...previous };
}

/** Measures horizontal caption space clear of nearby cards. */
export function captionSpace(
  point: Point,
  cards: readonly Rect[],
  verticalMargin: number = CAPTION_VERTICAL_MARGIN,
): number | undefined {
  const horizontalMargin =
    CAPTION_HORIZONTAL_MARGIN + (verticalMargin > CAPTION_VERTICAL_MARGIN ? CAPTION_EXTRA_HORIZONTAL_MARGIN : 0);
  let left = point.x - GRAPH_CAPTION_MAX_WIDTH / 2;
  let right = point.x + GRAPH_CAPTION_MAX_WIDTH / 2;
  for (const card of cards) {
    // Only cards intersecting the caption's vertical band can narrow its horizontal room.
    if (point.y <= card.top - verticalMargin || point.y >= card.bottom + verticalMargin) {
      continue;
    }

    if (point.x >= card.right + horizontalMargin) {
      left = Math.max(left, card.right + horizontalMargin);
    } else if (point.x <= card.left - horizontalMargin) {
      right = Math.min(right, card.left - horizontalMargin);
    } else {
      return undefined;
    }
  }

  // Center the caption on its marker. The tighter side limits both halves.
  return Math.max(0, Math.min(GRAPH_CAPTION_MAX_WIDTH, 2 * Math.min(point.x - left, right - point.x)));
}
