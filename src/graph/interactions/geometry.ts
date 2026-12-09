import type { Point } from "../../contracts/document.js";
import type { GraphViewport } from "../types.js";
import { worldPoint } from "../geometry.js";

/** Smallest supported interactive canvas scale. */
export const MIN_GRAPH_SCALE = 0.45;
/** Largest supported interactive canvas scale. */
export const MAX_GRAPH_SCALE = 1.8;

/** Canvas padding used when fitting the entire graph. */
export const GRAPH_FIT_PADDING = 28;

const WHEEL_ZOOM_FACTORS = { in: 1.08, out: 0.92 } as const;
const VIEWPORT_PROPERTIES = ["x", "y", "scale"] as const;

/** Reads a detached finite transform, rejecting unsupported scales and inherited coordinates. */
export function parseGraphViewport(value: unknown): GraphViewport | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  if (!VIEWPORT_PROPERTIES.every((key) => Object.hasOwn(candidate, key))) {
    return null;
  }

  const { x, y, scale } = candidate;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof scale !== "number" ||
    ![x, y, scale].every(Number.isFinite) ||
    scale < MIN_GRAPH_SCALE ||
    scale > MAX_GRAPH_SCALE
  ) {
    return null;
  }

  return { x, y, scale };
}

/** Changes zoom around a fixed canvas point while preserving its world position. */
export function zoomAt(viewport: GraphViewport, point: Point, deltaY: number): GraphViewport {
  const factor = deltaY < 0 ? WHEEL_ZOOM_FACTORS.in : WHEEL_ZOOM_FACTORS.out;
  const scale = Math.max(MIN_GRAPH_SCALE, Math.min(MAX_GRAPH_SCALE, viewport.scale * factor));
  // Surface position equals world position times scale plus translation. Solve it for the new translation.
  const world = worldPoint(point, viewport);
  return { x: point.x - world.x * scale, y: point.y - world.y * scale, scale };
}

/** Resolves one shared drag delta, optionally snapping the anchor node to the grid. */
export function dragDelta(start: Point, delta: Point, enabled: boolean, size: number): Point {
  if (!enabled || !Number.isFinite(size) || size <= 0) {
    return { ...delta };
  }

  // Round the destination, then subtract the starting point to get one delta for the drag group.
  return {
    x: Math.round((start.x + delta.x) / size) * size - start.x,
    y: Math.round((start.y + delta.y) / size) * size - start.y,
  };
}

/** Fits world bounds into a canvas without changing authored positions. */
export function fitBounds(
  bounds: { left: number; top: number; width: number; height: number },
  width: number,
  height: number,
  padding: number = GRAPH_FIT_PADDING,
): GraphViewport {
  // The tighter axis sets the zoom. Center the world bounds after clamping to the supported zoom range.
  const scale = Math.max(
    MIN_GRAPH_SCALE,
    Math.min(MAX_GRAPH_SCALE, Math.min(width / (bounds.width + padding * 2), height / (bounds.height + padding * 2))),
  );
  return {
    x: width / 2 - (bounds.left + bounds.width / 2) * scale,
    y: height / 2 - (bounds.top + bounds.height / 2) * scale,
    scale,
  };
}
