import type { EditorSelection, Point, PortReference } from "../../../contracts/index.js";
import type { GraphViewport } from "../types.js";

/** Movement on either axis must exceed this distance to start a drag. */
export const DRAG_MOVEMENT_THRESHOLD = 4;

/** Active graph pointer operations. */
export const GESTURE_KIND = Object.freeze({
  nodes: "nodes",
  marquee: "marquee",
  pan: "pan",
  connection: "connection",
  connectionMarker: "connection-marker",
} as const);

/** Events consumed by the graph gesture reducer. */
export const GESTURE_EVENT = Object.freeze({ move: "move", cancel: "cancel" } as const);

/** Pointer motion shared by pan, node, marquee and connection gestures. */
export interface PointerGesture {
  readonly pointerId: number;
  readonly start: Point;
  readonly current: Point;
  readonly moved: boolean;
  readonly changeId: string;
}

/** Explicit active graph gesture; null represents idle. */
export interface Gesture extends PointerGesture {
  readonly kind: (typeof GESTURE_KIND)[keyof typeof GESTURE_KIND];
  readonly viewport: GraphViewport;
  readonly selection: EditorSelection;
  readonly marks: readonly string[];
  readonly positions: ReadonlyMap<string, Point>;
  readonly anchor?: string;
  readonly additive?: boolean;
  readonly source?: PortReference;
  readonly connectionId?: string;
  moved: boolean;
  current: Point;
  target?: PortReference;
  valid: boolean;
  invalidReason?: string;
}

export type GestureEvent =
  | { readonly type: typeof GESTURE_EVENT.move; readonly pointerId: number; readonly point: Point; readonly changeId: string }
  | { readonly type: typeof GESTURE_EVENT.cancel; readonly pointerId?: number };

/** Pure gesture transition: unrelated pointers are ignored and changed documents retire previews. */
export function reduceGesture<T extends PointerGesture>(state: T | null, event: GestureEvent): T | null {
  if (!state || (event.pointerId !== undefined && event.pointerId !== state.pointerId)) {
    return state;
  }

  if (event.type === GESTURE_EVENT.cancel || event.changeId !== state.changeId) {
    return null;
  }

  const delta = { x: event.point.x - state.start.x, y: event.point.y - state.start.y };
  return {
    ...state,
    current: event.point,
    // Once a drag starts, returning to the origin still counts as a drag.
    moved: state.moved || Math.abs(delta.x) > DRAG_MOVEMENT_THRESHOLD || Math.abs(delta.y) > DRAG_MOVEMENT_THRESHOLD,
  };
}
