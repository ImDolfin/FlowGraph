import type { EditorDocument, Point, PortReference } from "../../contracts/index.js";
import type { GraphViewport } from "./types.js";

/** Display width shared by graph cards and deterministic fallback placement. */
export const GRAPH_NODE_WIDTH = 144;

/** Maximum canvas width available for a connection caption. */
export const GRAPH_CAPTION_MAX_WIDTH = 240;

/** Coordinate axes used to measure connection routes. */
export const ROUTE_AXIS = Object.freeze({ x: "x", y: "y" } as const);

/** Absolute SVG path commands emitted for graph routes. */
export const ROUTE_COMMAND = Object.freeze({ move: "M", line: "L", cubic: "C" } as const);

const FALLBACK_NODE_GRID = { columns: 4, origin: 48, columnSpacing: 290, rowSpacing: 260 } as const;
const CONNECTION_CONTROL_REACH = { horizontalRatio: 0.45, minimum: 68 } as const;
const CUBIC_MIDPOINT_WEIGHTS = { endpointDivisor: 8, handleWeight: 0.375 } as const;
const CAPTION_GAP_PADDING = 12;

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
  const { columns, origin, columnSpacing, rowSpacing } = FALLBACK_NODE_GRID;
  return authored ?? {
    x: origin + (index % columns) * columnSpacing,
    y: origin + Math.floor(index / columns) * rowSpacing,
  };
}

function connectionControlOffset(start: Point, end: Point): number {
  // Keep a minimum horizontal control offset when ports share an x coordinate.
  const { horizontalRatio, minimum } = CONNECTION_CONTROL_REACH;
  return Math.max(Math.abs(end.x - start.x) * horizontalRatio, minimum);
}

/** Converts a surface-relative point to authored canvas coordinates. */
export function worldPoint(point: Point, viewport: GraphViewport): Point {
  return { x: (point.x - viewport.x) / viewport.scale, y: (point.y - viewport.y) / viewport.scale };
}

/** Builds a route cubic; an optional top coordinate bends self-routes above their owning card. */
export function connectionCurve(start: Point, end: Point, loopTop?: number): string {
  const offset = connectionControlOffset(start, end);
  return (
    `${ROUTE_COMMAND.move} ${start.x} ${start.y} ${ROUTE_COMMAND.cubic} ${start.x + offset} ${loopTop ?? start.y}, ` +
    `${end.x - offset} ${loopTop ?? end.y}, ${end.x} ${end.y}`
  );
}

/** Resolves a marker point on the rendered cubic, including backward and close-spaced routes. */
export function connectionMidpoint(start: Point, end: Point, loopTop?: number): Point {
  const offset = connectionControlOffset(start, end);
  // At t = 0.5 the endpoint weights are 1/8 and the handle weights are 3/8.
  // Using the rendered handles keeps the marker on loops as well as ordinary curves.
  const { endpointDivisor, handleWeight } = CUBIC_MIDPOINT_WEIGHTS;
  return {
    x: start.x / endpointDivisor + (start.x + offset) * handleWeight + (end.x - offset) * handleWeight +
      end.x / endpointDivisor,
    y: start.y / endpointDivisor + (loopTop ?? start.y) * handleWeight + (loopTop ?? end.y) * handleWeight +
      end.y / endpointDivisor,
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
      return {
        x: left / 2 + right / 2,
        maxWidth: Math.max(0, Math.min(GRAPH_CAPTION_MAX_WIDTH, right - left - CAPTION_GAP_PADDING)),
      };
    }
  }

  return { x: midpoint.x, maxWidth: GRAPH_CAPTION_MAX_WIDTH };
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
