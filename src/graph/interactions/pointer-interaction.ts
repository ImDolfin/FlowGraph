import { canConnect } from "../../core/connection.js";
import { getDocumentIndex } from "../../core/indexes.js";
import type { Point } from "../../contracts/document.js";
import { PORT_DIRECTION } from "../../contracts/schema.js";
import type { DocumentModel } from "../../editing/document-model.js";
import { HTML_TAG } from "../../ui/runtime-values.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_SELECTORS, closestGraphAttribute } from "../dom-hooks.js";
import type { GraphRenderer } from "../rendering/graph-renderer.js";
import type { GraphCatalogMenus } from "./catalog-menus.js";
import type { GraphDocumentActions } from "./document-actions.js";
import { dragDelta } from "./geometry.js";
import { GraphGestureActions } from "./gesture-actions.js";
import { DRAG_MOVEMENT_THRESHOLD, GESTURE_EVENT, GESTURE_KIND, reduceGesture, type Gesture } from "./gesture-machine.js";
import type { GraphLinkActions } from "./link-actions.js";
import type { GraphInteractionView, GraphProjection } from "./view.js";
import type { GraphWorkspace } from "./workspace.js";

const POINTER_BUTTON = { primary: 0, middle: 1 } as const;
const NON_POINTER_CLICK_DETAIL = 0;
const NO_PROJECTION_FRAME = 0;

interface DragPreferences {
  readonly snapNodesToGrid: boolean;
  readonly graphGridSize: number;
}

/** Owns pointer capture, transient previews and coalesced animation-frame input. */
export class GraphPointerInteraction {
  private gesture: Gesture | null = null;
  private projectionFrame: number = NO_PROJECTION_FRAME;
  private pendingPointer: PointerEvent | null = null;
  private pointerOrigin: Point | null = null;
  private previewPositions = new Map<string, Point>();
  private readonly previewConnectionPositions = new Map<string, Point>();
  private postGestureClick: number | null = null;
  private readonly actions: GraphGestureActions;

  /** Initializes gesture handlers with the current workspace and authoring preferences. */
  constructor(
    private readonly model: DocumentModel,
    private readonly workspace: GraphWorkspace,
    renderer: GraphRenderer,
    private readonly edits: GraphDocumentActions,
    private readonly view: GraphInteractionView,
    private readonly links: GraphLinkActions,
    catalog: GraphCatalogMenus,
    private readonly getPreferences: () => DragPreferences,
    private readonly isDisposed: () => boolean,
  ) {
    this.actions = new GraphGestureActions(model, workspace, renderer, edits, view, links, catalog, (kind, event, point) =>
      this.newGesture(kind, event, point),
    );
  }

  /** Describes the current frame inputs without transferring preview ownership. */
  get projection(): GraphProjection {
    return { gesture: this.gesture, positions: this.previewPositions, connectionPositions: this.previewConnectionPositions };
  }

  /** Whether a pointer operation owns the canvas. */
  get active(): boolean {
    return this.gesture !== null;
  }

  /** Cancels the active gesture only when the matching pointer was cancelled. */
  pointerCancel(event: PointerEvent): void {
    if (this.gesture?.pointerId === event.pointerId) {
      this.cancelGesture();
      this.view.render();
    }
  }

  /** Retires suppression before processing a real new pointer action. */
  retirePostGestureClick(): void {
    this.postGestureClick = null;
  }

  /** Starts a pointer operation and takes capture when needed. */
  pointerDown(event: PointerEvent): void {
    if (this.gesture || (event.button !== POINTER_BUTTON.primary && event.button !== POINTER_BUTTON.middle)) {
      return;
    }

    const target = this.workspace.target(event);
    const portControl = target?.closest<HTMLButtonElement>(GRAPH_DOM_SELECTORS.port);
    if (
      !target ||
      target.closest(`${HTML_TAG.input},${HTML_TAG.select},${HTML_TAG.textarea},${GRAPH_DOM_SELECTORS.contextMenu}`) ||
      (target.closest(HTML_TAG.button) && !portControl) ||
      portControl?.disabled
    ) {
      return;
    }

    this.workspace.menuView.hide();
    const point = this.workspace.surfacePoint(event.clientX, event.clientY);
    const snapshot = this.model.snapshot;
    const port = this.workspace.port(target);
    const gesture = this.actions.startPointerGesture(event, target, point, port, snapshot);
    if (gesture === undefined) {
      return;
    }

    event.preventDefault();
    this.workspace.root.focus({ preventScroll: true });
    this.gesture = gesture;
    if (gesture) {
      try {
        this.workspace.surface.setPointerCapture(event.pointerId);
      } catch {
        /* Detached pointer targets do not require capture. */
      }
    }

    this.view.render();
  }

  /** Queues the newest motion for the next projection frame. */
  pointerMove(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }

    // Measure drag intent in screen pixels before coalescing events. A quick out-and-back still counts.
    if (
      this.pointerOrigin &&
      (Math.abs(event.clientX - this.pointerOrigin.x) > DRAG_MOVEMENT_THRESHOLD ||
        Math.abs(event.clientY - this.pointerOrigin.y) > DRAG_MOVEMENT_THRESHOLD)
    ) {
      gesture.moved = true;
    }

    // Only the latest coordinates survive until the frame. The threshold check above preserves drag intent.
    this.pendingPointer = event;
    this.scheduleProjection();
  }

  /** Applies only the latest input before painting; pointer release uses this synchronously. */
  private applyPointer(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }

    if (gesture.changeId !== this.model.snapshot.changeId) {
      this.cancelGesture();
      return;
    }

    let point = this.workspace.surfacePoint(event.clientX, event.clientY);
    if (gesture.kind === GESTURE_KIND.marquee) {
      // Capture keeps delivering motion outside the canvas. Keep the selection box inside it.
      point = {
        x: Math.max(0, Math.min(this.workspace.surface.clientWidth, point.x)),
        y: Math.max(0, Math.min(this.workspace.surface.clientHeight, point.y)),
      };
    }

    const next = reduceGesture(gesture, {
      type: GESTURE_EVENT.move,
      pointerId: event.pointerId,
      point,
      changeId: this.model.changeId,
    });
    if (!next) {
      this.cancelGesture();
      return;
    }

    gesture.current = next.current;
    gesture.moved = next.moved;
    const delta = { x: point.x - gesture.start.x, y: point.y - gesture.start.y };
    this.projectGesture(gesture, event, point, delta);
  }

  private projectGesture(gesture: Gesture, event: PointerEvent, point: Point, delta: Point): void {
    if (gesture.kind === GESTURE_KIND.pan) {
      this.view.viewport = { ...gesture.viewport, x: gesture.viewport.x + delta.x, y: gesture.viewport.y + delta.y };
    } else if (gesture.kind === GESTURE_KIND.nodes && gesture.anchor) {
      this.projectNodes(gesture, delta);
    } else if (gesture.kind === GESTURE_KIND.connectionMarker && gesture.anchor && gesture.moved) {
      this.projectMarker(gesture, delta);
    } else if (gesture.kind === GESTURE_KIND.marquee) {
      this.workspace.marquee.hidden = !gesture.moved;
      Object.assign(this.workspace.marquee.style, {
        left: `${Math.min(point.x, gesture.start.x)}px`,
        top: `${Math.min(point.y, gesture.start.y)}px`,
        width: `${Math.abs(delta.x)}px`,
        height: `${Math.abs(delta.y)}px`,
      });
    } else if (gesture.kind === GESTURE_KIND.connection && gesture.source) {
      this.projectConnection(gesture, event);
    }
  }

  private projectNodes(gesture: Gesture, delta: Point): void {
    const start = gesture.positions.get(gesture.anchor!)!;
    const preferences = this.getPreferences();
    // Snap the grabbed node in world units. Move the other nodes by that same delta to preserve their spacing.
    const movement = dragDelta(
      start,
      { x: delta.x / this.view.viewport.scale, y: delta.y / this.view.viewport.scale },
      preferences.snapNodesToGrid,
      preferences.graphGridSize,
    );

    this.previewPositions = new Map(
      [...gesture.positions].map(([id, position]) => [id, { x: position.x + movement.x, y: position.y + movement.y }]),
    );
  }

  private projectMarker(gesture: Gesture, delta: Point): void {
    const start = gesture.positions.get(gesture.anchor!)!;
    const preferences = this.getPreferences();
    const movement = dragDelta(
      start,
      { x: delta.x / this.view.viewport.scale, y: delta.y / this.view.viewport.scale },
      preferences.snapNodesToGrid,
      preferences.graphGridSize,
    );

    this.previewConnectionPositions.set(gesture.anchor!, { x: start.x + movement.x, y: start.y + movement.y });
  }

  private projectConnection(gesture: Gesture, event: PointerEvent): void {
    // The canvas owns pointer capture. Hit-test the actual location to find the port under it.
    const hit = this.workspace.hit(event.clientX, event.clientY);
    gesture.target =
      hit && closestGraphAttribute(hit, GRAPH_DOM_ATTRIBUTES.portDirection) === PORT_DIRECTION.input
        ? (this.workspace.port(hit) ?? undefined)
        : undefined;

    const snapshot = this.model.snapshot;
    const permission = gesture.target
      ? canConnect(
          getDocumentIndex(snapshot.schema, snapshot.document),
          this.workspace.toolbarView.connectionType.value,
          gesture.source!,
          gesture.target,
          gesture.connectionId,
        )
      : undefined;

    gesture.valid = permission?.ok ?? false;
    gesture.invalidReason = permission && !permission.ok ? permission.message : undefined;
  }

  /** Coalesces pointer and wheel projection without delaying native scroll suppression. */
  scheduleProjection(): void {
    if (this.isDisposed() || this.projectionFrame) {
      return;
    }

    this.projectionFrame = this.workspace.window.requestAnimationFrame(() => {
      this.projectionFrame = NO_PROJECTION_FRAME;
      const pointer = this.pendingPointer;
      this.pendingPointer = null;
      if (pointer) {
        this.applyPointer(pointer);
      }

      this.view.render(true);
    });
  }

  /** Retires queued input so cancellation or disposal cannot revive a preview. */
  private cancelProjection(): void {
    if (this.projectionFrame) {
      this.workspace.window.cancelAnimationFrame(this.projectionFrame);
      this.projectionFrame = NO_PROJECTION_FRAME;
    }

    this.pendingPointer = null;
  }

  /** Applies final coordinates and commits the matching pointer operation. */
  pointerUp(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }

    // The release may land between frames. Resolve its coordinates before committing the preview.
    this.cancelProjection();
    this.applyPointer(event);
    if (this.gesture !== gesture) {
      return;
    }

    // Give the renderer the final preview before the document update so it can retain the route on commit.
    this.view.render(true);
    if (gesture.moved) {
      this.postGestureClick = gesture.pointerId;
    }

    this.workspace.release(gesture.pointerId);
    this.gesture = null;
    this.pointerOrigin = null;
    this.workspace.marquee.hidden = true;

    this.actions.commitGesture(gesture, event, this.previewPositions, this.previewConnectionPositions);
    this.previewPositions.clear();
    this.previewConnectionPositions.clear();
    this.view.render();
  }

  private newGesture(kind: Gesture["kind"], event: PointerEvent, point: Point): Gesture {
    const snapshot = this.model.snapshot;
    this.pointerOrigin = { x: event.clientX, y: event.clientY };
    return {
      kind,
      pointerId: event.pointerId,
      start: point,
      current: point,
      viewport: { ...this.view.viewport },
      selection: snapshot.selection,
      marks: [...this.edits.marks],
      changeId: snapshot.changeId,
      positions: new Map(),
      moved: false,
      valid: false,
    };
  }

  /** Retires capture and queued input, restoring a cancelled pan. */
  cancelGesture(): void {
    this.cancelProjection();
    this.links.retireReconnect();
    const gesture = this.gesture;
    if (!gesture) {
      return;
    }

    this.gesture = null;
    this.pointerOrigin = null;
    this.workspace.release(gesture.pointerId);
    this.previewPositions.clear();
    this.previewConnectionPositions.clear();
    this.workspace.marquee.hidden = true;
    if (gesture.kind === GESTURE_KIND.pan) {
      this.view.viewport = { ...gesture.viewport };
    }
  }

  /** Consumes a native click generated by a completed drag. */
  suppressPostGestureClick(event: MouseEvent): boolean {
    if (this.postGestureClick === null || !(event.detail > NON_POINTER_CLICK_DETAIL)) {
      return false;
    }

    // Keyboard clicks were excluded above. Older mouse click events may have no pointer ID.
    const pointerId = (event as PointerEvent).pointerId;
    const matches = pointerId === undefined || pointerId === this.postGestureClick;
    this.postGestureClick = null;
    if (matches) {
      event.preventDefault();
      event.stopPropagation();
    }

    return matches;
  }
}
