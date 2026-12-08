import type { EditorSelection, Point, PortReference } from "../../contracts/document.js";
import type { GraphViewport } from "../types.js";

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
  readonly kind: "nodes" | "marquee" | "pan" | "connection" | "connection-marker";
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
  | { readonly type: "move"; readonly pointerId: number; readonly point: Point; readonly changeId: string }
  | { readonly type: "cancel"; readonly pointerId?: number };

/** Pure gesture transition: unrelated pointers are ignored and changed documents retire previews. */
export function reduceGesture<T extends PointerGesture>(state: T | null, event: GestureEvent): T | null {
  if (!state || (event.pointerId !== undefined && event.pointerId !== state.pointerId)) {
    return state;
  }

  if (event.type === "cancel" || event.changeId !== state.changeId) {
    return null;
  }

  const delta = { x: event.point.x - state.start.x, y: event.point.y - state.start.y };
  return { ...state, current: event.point, moved: state.moved || Math.abs(delta.x) > 4 || Math.abs(delta.y) > 4 };
}
