import type { Point } from "../../../contracts/index.js";
import type { GraphNavigationOptions, GraphViewport } from "../types.js";
import { worldPoint, type GraphRect } from "../geometry.js";

/** Canvas dimensions in surface pixels. */
export interface CanvasSize {
  /** Available horizontal extent. */
  readonly width: number;
  /** Available vertical extent. */
  readonly height: number;
}

/** Effective scale range for one scene and canvas size. */
export interface ScaleRange {
  /** Lowest interactive scale for the current content. */
  readonly minimumScale: number;
  /** Highest supported scale. */
  readonly maximumScale: number;
}

const WHEEL_ZOOM_FACTORS = { in: 1.08, out: 0.92 } as const;
const VIEWPORT_PROPERTIES = ["x", "y", "scale"] as const;

/**
 * Reads a detached transform from own properties.
 * @param value Candidate viewport data.
 * @returns A finite transform with positive scale, or null for malformed data.
 */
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
    scale <= 0
  ) {
    return null;
  }

  return { x, y, scale };
}

/**
 * Applies bounded wheel zoom around a canvas point.
 * @param viewport Current transform.
 * @param point Fixed canvas point.
 * @param deltaY Wheel delta controlling the zoom direction.
 * @param range Effective interaction limits.
 * @returns The zoomed transform.
 */
export function zoomAt(viewport: GraphViewport, point: Point, deltaY: number, range: ScaleRange): GraphViewport {
  if (deltaY === 0) {
    return viewport;
  }

  const factor = deltaY < 0 ? WHEEL_ZOOM_FACTORS.in : WHEEL_ZOOM_FACTORS.out;
  const scale = clampScale(viewport.scale * factor, range);
  if ((deltaY > 0 && scale > viewport.scale) || (deltaY < 0 && scale < viewport.scale)) {
    return viewport;
  }

  return scaleAt(viewport, point, scale);
}

/**
 * Constrains the viewport scale while keeping the canvas center fixed in world coordinates.
 * @param viewport Requested transform.
 * @param size Canvas dimensions.
 * @param range Effective interaction limits.
 * @returns The constrained transform, unchanged when its scale is in range.
 */
export function clampViewport(viewport: GraphViewport, size: CanvasSize, range: ScaleRange): GraphViewport {
  return scaleAt(viewport, { x: size.width / 2, y: size.height / 2 }, clampScale(viewport.scale, range));
}

function clampScale(scale: number, range: ScaleRange): number {
  return Math.max(range.minimumScale, Math.min(range.maximumScale, scale));
}

function scaleAt(viewport: GraphViewport, point: Point, scale: number): GraphViewport {
  if (scale === viewport.scale) {
    return viewport;
  }

  const world = worldPoint(point, viewport);
  return { x: point.x - world.x * scale, y: point.y - world.y * scale, scale };
}

/**
 * Resolves one shared drag delta, optionally snapping the anchor node to the grid.
 * @param start Anchor node's starting world position.
 * @param delta Requested movement in world coordinates.
 * @param enabled Whether grid snapping is enabled.
 * @param size Grid spacing in world units.
 * @returns The movement vector for the entire drag group.
 */
export function dragDelta(start: Point, delta: Point, enabled: boolean, size: number): Point {
  if (!enabled || !Number.isFinite(size) || size <= 0) {
    return { ...delta };
  }

  return {
    x: snappedDelta(start.x, delta.x, size),
    y: snappedDelta(start.y, delta.y, size),
  };
}

function snappedDelta(start: number, delta: number, size: number): number {
  const snapped = Math.round((start + delta) / size) * size - start;
  return Number.isFinite(snapped) ? snapped : delta;
}

/**
 * Finds the largest allowed scale that fits the given world bounds.
 * @param bounds World-space content bounds.
 * @param size Canvas dimensions.
 * @param padding Padding per edge in surface pixels.
 * @param maximumScale Configured scale ceiling.
 * @returns The fitted scale, or null if no positive scale fits.
 */
export function fitScale(bounds: GraphRect, size: CanvasSize, padding: number, maximumScale: number): number | null {
  if (size.width <= 0 || size.height <= 0) {
    return null;
  }

  const horizontal = bounds.width === 0 ? Infinity : (size.width - padding * 2) / bounds.width;
  const vertical = bounds.height === 0 ? Infinity : (size.height - padding * 2) / bounds.height;
  const scale = Math.min(maximumScale, horizontal, vertical);
  return scale > 0 ? scale : null;
}

/**
 * Fits and centers world bounds in a canvas.
 * @param bounds World-space content bounds.
 * @param size Canvas dimensions.
 * @param padding Padding per edge in surface pixels.
 * @param maximumScale Configured scale ceiling.
 * @returns The fitted transform, or null if no usable fit exists.
 */
export function fitBounds(bounds: GraphRect, size: CanvasSize, padding: number, maximumScale: number): GraphViewport | null {
  const scale = fitScale(bounds, size, padding, maximumScale);
  if (scale === null) {
    return null;
  }

  return parseGraphViewport({
    x: size.width / 2 - (bounds.left + bounds.width / 2) * scale,
    y: size.height / 2 - (bounds.top + bounds.height / 2) * scale,
    scale,
  });
}

/**
 * Resolves the interactive scale range for the current graph and canvas.
 * @param bounds World-space content bounds, or null for an empty graph.
 * @param size Canvas dimensions.
 * @param options Resolved navigation settings.
 * @returns The maximum scale and a floor that accommodates fitting.
 */
export function viewportScaleRange(
  bounds: GraphRect | null,
  size: CanvasSize,
  options: Readonly<Required<GraphNavigationOptions>>,
): ScaleRange {
  const { minimumScale, maximumScale, fitPadding, fitSelectionPadding } = options;
  if (!bounds) {
    return options;
  }

  const fitted =
    fitScale(bounds, size, Math.max(fitPadding, fitSelectionPadding), maximumScale) ??
    fitScale(bounds, size, Math.min(fitPadding, fitSelectionPadding), maximumScale);
  return { minimumScale: Math.min(minimumScale, fitted ?? minimumScale), maximumScale };
}

/**
 * Checks that projecting the graph and inverting the canvas remain finite.
 * @param viewport Candidate transform.
 * @param size Canvas dimensions.
 * @param bounds World-space content bounds, or null for an empty graph.
 * @returns Whether graph projection and inverse canvas coordinates are representable.
 */
export function canProjectViewport(viewport: GraphViewport, size: CanvasSize, bounds: GraphRect | null): boolean {
  const { x, y, scale } = viewport;
  return (
    scale > 0 &&
    [
      x,
      y,
      scale,
      -x / scale,
      -y / scale,
      size.width / scale,
      size.height / scale,
      (size.width - x) / scale,
      (size.height - y) / scale,
    ].every(Number.isFinite) &&
    (!bounds ||
      [
        bounds.left * scale + x,
        bounds.top * scale + y,
        (bounds.left + bounds.width) * scale + x,
        (bounds.top + bounds.height) * scale + y,
        bounds.width * scale,
        bounds.height * scale,
      ].every(Number.isFinite))
  );
}
