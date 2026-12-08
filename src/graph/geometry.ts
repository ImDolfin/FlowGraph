import type { EditorDocument, Point, PortReference } from "../contracts/document.js";
import type { GraphViewport } from "./types.js";

/** Display width shared by graph cards and deterministic fallback placement. */
export const GRAPH_NODE_WIDTH = 144;

/** World-space bounds used by selection and navigation. */
export interface GraphRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Reads an authored position, falling back to an unpersisted grid for an unpositioned node. */
export function nodePosition(document: EditorDocument, index: number): Point {
  const authored = document.nodes[index]?.position;
  return authored ?? { x: 48 + (index % 4) * 290, y: 48 + Math.floor(index / 4) * 260 };
}

/** Converts a surface-relative point to authored canvas coordinates. */
export function worldPoint(point: Point, viewport: GraphViewport): Point {
  return { x: (point.x - viewport.x) / viewport.scale, y: (point.y - viewport.y) / viewport.scale };
}

/** Builds a route cubic; an optional top coordinate bends self-routes above their owning card. */
export function connectionCurve(start: Point, end: Point, loopTop?: number): string {
  const offset = Math.max(Math.abs(end.x - start.x) * 0.45, 68);
  return (
    `M ${start.x} ${start.y} C ${start.x + offset} ${loopTop ?? start.y}, ` +
    `${end.x - offset} ${loopTop ?? end.y}, ${end.x} ${end.y}`
  );
}

/** Resolves a marker point on the rendered cubic, including backward and close-spaced routes. */
export function connectionMidpoint(start: Point, end: Point, loopTop?: number): Point {
  const offset = Math.max(Math.abs(end.x - start.x) * 0.45, 68);
  return {
    x: start.x / 8 + (start.x + offset) * 0.375 + (end.x - offset) * 0.375 + end.x / 8,
    y: start.y / 8 + (loopTop ?? start.y) * 0.375 + (loopTop ?? end.y) * 0.375 + end.y / 8,
  };
}

/** Snaps a preview to a named target anchor when available, otherwise retaining its pointer location. */
export function connectionPreviewEnd(
  current: Point,
  target: PortReference | undefined,
  anchor: (nodeId: string, portId: string) => Point | null,
): Point {
  return target ? (anchor(target.nodeId, target.portId) ?? current) : current;
}

/** Centers route text within the horizontal gap between endpoint cards when one is available. */
export function connectionCaptionPlacement(
  midpoint: Point,
  source: GraphRect | null,
  target: GraphRect | null,
): { readonly x: number; readonly maxWidth: number } {
  if (source && target) {
    let left: number | undefined, right: number | undefined;
    if (source.left + source.width <= target.left) {
      left = source.left + source.width;
      right = target.left;
    } else if (target.left + target.width <= source.left) {
      left = target.left + target.width;
      right = source.left;
    }

    if (left !== undefined && right !== undefined) {
      return { x: left / 2 + right / 2, maxWidth: Math.max(0, Math.min(240, right - left - 12)) };
    }
  }

  return { x: midpoint.x, maxWidth: 240 };
}

/** Whether two world-space rectangles overlap, including their boundaries. */
export function intersects(left: GraphRect, right: GraphRect): boolean {
  return (
    left.left <= right.left + right.width &&
    left.left + left.width >= right.left &&
    left.top <= right.top + right.height &&
    left.top + left.height >= right.top
  );
}
