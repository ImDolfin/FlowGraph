import { DOCK_SIDE, type DockSide } from "../contracts/index.js";
import { clamp } from "./ui/dom.js";
import { WORKBENCH_ATTRIBUTE } from "./dom-hooks.js";
import { hideDockingTargets, updateDockingTargets, type DockingDrop, type DockingTargetsHost } from "./docking-targets.js";
import {
  hasPanelDragStarted,
  resolveSharedDockResize,
  resolveDockThicknessResize,
  type ResolvedDockedPanel,
} from "./layout/panel-docking.js";
import { buildPanelResizeChanges, type Rect } from "./layout/panel-layout-placement.js";
import {
  CORNER_RESIZE_EDGE,
  PANEL_DROP_KIND,
  getDockThicknessDimension,
  isDockSide,
  isDockSpanResizeEdge,
  type DockEdge,
  type DockPlacement,
  type ResizeEdge,
} from "./layout/types.js";
import type { MutableUiState } from "./storage.js";
import type { WorkbenchUiSnapshot } from "./types.js";

const GESTURE_KIND = Object.freeze({ drag: "drag", resize: "resize" } as const);
const PANEL_RESIZE_MINIMUM = { width: 140, height: 100 } as const;

interface DockingHost extends DockingTargetsHost {
  toolbarHeight(): number;
  ui(): MutableUiState;
  snapshot(): WorkbenchUiSnapshot;
  disposed(): boolean;
  isCentral(id: string): boolean;
  groupSize(id: string): number;
  detachTab(id: string, rect: Rect): void;
  renderLayout(): void;
  dockPanel(id: string, side: DockSide, relativeTo?: string, placement?: DockPlacement): void;
  mergePanels(sourceId: string, targetId: string): void;
  changed(foreground?: string): void;
}

interface Gesture {
  kind: (typeof GESTURE_KIND)[keyof typeof GESTURE_KIND];
  windowId: string;
  activeId: string;
  tabId: string | null;
  pointerId: number;
  start: { x: number; y: number };
  rect: Rect;
  before: WorkbenchUiSnapshot;
  docked: ResolvedDockedPanel[];
  edge?: ResizeEdge;
  moved: boolean;
  removedSlot: boolean;
  drop: DockingDrop | null;
}

/** Drives pointer docking over the pure layout operations. */
export class DockingGesture {
  /** Current gesture tracked by the layout and keyboard handlers. */
  gesture: Gesture | null = null;
  private suppressClick = false;

  /** Connects pointer gestures to a single workbench mount. */
  constructor(private readonly host: DockingHost) {}

  /** Captures the initial pointer and window state for a drag or resize. */
  beginPointer(event: PointerEvent): void {
    this.suppressClick = false;
    if (this.host.disposed() || this.host.ui().compact || this.gesture || event.button !== 0) {
      return;
    }

    const target = event.composedPath()[0] as Element;
    const section = target.closest?.<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.panelId}]`);
    if (!section || !this.host.root.shadowRoot?.contains(section)) {
      return;
    }

    const activeId = section.getAttribute(WORKBENCH_ATTRIBUTE.panelId)!;
    const id = this.host.groupLeader(activeId);
    const edgeValue = target
      .closest<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.resizeEdge}]`)
      ?.getAttribute(WORKBENCH_ATTRIBUTE.resizeEdge);
    const edge = edgeValue === CORNER_RESIZE_EDGE || isDockSide(edgeValue) ? edgeValue : undefined;
    const header = target.closest(`[${WORKBENCH_ATTRIBUTE.panelHeader}]`);
    const tabId = header
      ? (target.closest(`[${WORKBENCH_ATTRIBUTE.panelTab}]`)?.getAttribute(WORKBENCH_ATTRIBUTE.panelTab) ?? null)
      : null;
    if (!edge && (!header || (tabId === null && target.closest("button,input,select,textarea")))) {
      return;
    }

    if (this.host.isCentral(id) || (tabId !== null && !this.host.canTransfer(id))) {
      return;
    }

    const rootRect = this.host.root.getBoundingClientRect(),
      rect = section.getBoundingClientRect();
    // Store layout coordinates relative to the workbench and keep the starting state for cancellation.
    this.gesture = {
      kind: edge ? GESTURE_KIND.resize : GESTURE_KIND.drag,
      windowId: id,
      activeId,
      tabId: edge ? null : tabId,
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      rect: { left: rect.left - rootRect.left, top: rect.top - rootRect.top, width: rect.width, height: rect.height },
      before: this.host.snapshot(),
      docked: structuredClone(this.host.geometry().panels),
      edge,
      moved: false,
      removedSlot: false,
      drop: null,
    };

    if (tabId === null || edge) {
      this.capturePointer(event);
    }
  }

  /** Moves the captured window or applies its resize. */
  movePointer(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId || this.host.disposed()) {
      return;
    }

    if (gesture.kind === GESTURE_KIND.drag) {
      this.updateDrag(gesture, event);
    } else {
      this.updateResize(gesture, event.clientX - gesture.start.x, event.clientY - gesture.start.y);
    }
  }

  private updateDrag(gesture: Gesture, event: PointerEvent): void {
    if (!gesture.moved && !hasPanelDragStarted(gesture.start, { x: event.clientX, y: event.clientY })) {
      return;
    }

    if (!gesture.moved) {
      this.startDrag(gesture, event);
    }

    if (this.gesture !== gesture) {
      return;
    }

    const layout = this.host.ui().panels.get(gesture.windowId)!.layout;
    layout.left = gesture.rect.left + event.clientX - gesture.start.x;
    layout.top = gesture.rect.top + event.clientY - gesture.start.y;
    this.host.renderLayout();
    if (this.gesture === gesture) {
      gesture.drop = updateDockingTargets(this.host, gesture.windowId, event);
    }
  }

  private startDrag(gesture: Gesture, event: PointerEvent): void {
    gesture.moved = true;
    const source = this.host.ui().panels.get(gesture.windowId)!.layout;
    const side = source.dockTo;
    gesture.removedSlot = gesture.tabId === null || this.host.groupSize(gesture.windowId) === 1;
    if (gesture.tabId !== null) {
      this.capturePointer(event);
      if (this.gesture !== gesture) {
        return;
      }

      this.host.detachTab(gesture.tabId, gesture.rect);
      gesture.windowId = gesture.tabId;
      gesture.activeId = gesture.tabId;
    } else {
      Object.assign(source, { ...gesture.rect, dockTo: null, autoPosition: false });
    }

    if (side && gesture.removedSlot) {
      for (const panel of this.host.ui().panels.values()) {
        if (panel.layout.dockTo === side) {
          panel.layout.dockSpan = null;
        }
      }
    }
  }

  private capturePointer(event: PointerEvent): void {
    try {
      this.host.root.setPointerCapture(event.pointerId);
    } catch {
      /* Detached or synthetic pointer targets need no capture. */
    }

    event.preventDefault();
    this.host.root.focus({ preventScroll: true });
  }

  private updateResize(gesture: Gesture, dx: number, dy: number): void {
    gesture.moved = true;
    const layout = this.host.ui().panels.get(gesture.windowId)!.layout;
    if (layout.dockTo) {
      this.resizeDocked(gesture, dx, dy, layout.dockTo);
    } else {
      this.resizeFloating(gesture, dx, dy);
    }

    this.host.renderLayout();
  }

  private resizeDocked(gesture: Gesture, dx: number, dy: number, side: DockEdge): void {
    const layout = this.host.ui().panels.get(gesture.windowId)!.layout;
    const edge = gesture.edge!;
    const limits = (_id: string, dimension: "width" | "height") => ({
      minimum: PANEL_RESIZE_MINIMUM[dimension],
      maximum: dimension === "width" ? this.host.root.clientWidth : this.host.root.clientHeight - this.host.toolbarHeight(),
    });

    if (isDockSpanResizeEdge(side, edge)) {
      const result = resolveSharedDockResize(gesture.docked, gesture.windowId, edge, dx, dy, limits);
      if (result) {
        // Seed every slot from its starting size. The layout uses custom spans only when the strip has a full set.
        for (const panel of gesture.docked) {
          if (panel.dockTo === layout.dockTo) {
            this.host.ui().panels.get(panel.panelKey)!.layout.dockSpan = panel.rect[result.dimension];
          }
        }

        for (const changed of [result.resizedPanel, result.adjacentPanel]) {
          this.host.ui().panels.get(changed.panelKey)!.layout.dockSpan = changed.size;
        }
      }
    } else {
      const dimension = getDockThicknessDimension(side);
      // Dragging a leading edge toward the origin increases thickness.
      const delta = edge === DOCK_SIDE.left ? -dx : edge === DOCK_SIDE.right ? dx : edge === DOCK_SIDE.top ? -dy : dy;
      const requested = gesture.rect[dimension] + delta;
      const result = resolveDockThicknessResize(gesture.docked, side, requested, limits);
      if (result) {
        for (const id of result.panelKeys) {
          this.host.ui().panels.get(id)!.layout[result.dimension] = result.size;
        }
      }
    }
  }

  private resizeFloating(gesture: Gesture, dx: number, dy: number): void {
    const layout = this.host.ui().panels.get(gesture.windowId)!.layout;
    const edge = gesture.edge!;
    const changes = buildPanelResizeChanges(layout, edge, dx, dy, {
      startLeft: gesture.rect.left,
      startTop: gesture.rect.top,
      startWidth: gesture.rect.width,
      startHeight: gesture.rect.height,
    });

    Object.assign(layout, changes);
    // In a viewport smaller than the resize minimum, the viewport size takes precedence.
    layout.width = clamp(
      layout.width ?? gesture.rect.width,
      Math.min(PANEL_RESIZE_MINIMUM.width, this.host.root.clientWidth),
      this.host.root.clientWidth,
    );
    layout.height = clamp(
      layout.height ?? gesture.rect.height,
      Math.min(PANEL_RESIZE_MINIMUM.height, this.host.root.clientHeight),
      this.host.root.clientHeight,
    );
    layout.autoPosition = false;
  }

  /** Commits the current pointer gesture and its resolved drop. */
  endPointer(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }

    this.retireGesture(gesture);
    if (gesture.tabId !== null && !gesture.moved) {
      return;
    }

    const drop = gesture.drop;
    if (!drop) {
      this.host.changed(gesture.kind === GESTURE_KIND.drag ? gesture.activeId : undefined);
      return;
    }

    if (drop.kind === "merge") {
      if (gesture.tabId === null) {
        this.restorePanels(gesture.before);
      }

      this.host.mergePanels(gesture.activeId, drop.panelKey);
      return;
    }

    const source = gesture.before.panels[gesture.windowId].layout;
    if (gesture.removedSlot && drop.kind === PANEL_DROP_KIND.panel && source.dockTo === drop.dockTo) {
      // Reorder with the original slots when the drag temporarily removed one.
      this.host.ui().panelOrder = [...gesture.before.panelOrder];
      this.host.ui().panels.get(gesture.windowId)!.layout.dockTo = source.dockTo;
      this.host.geometry().panels = gesture.docked;
    }

    this.host.dockPanel(
      gesture.windowId,
      drop.dockTo,
      drop.kind === PANEL_DROP_KIND.panel ? drop.panelKey : undefined,
      drop.kind === PANEL_DROP_KIND.panel ? drop.placement : undefined,
    );
  }

  /** Restores the presentation captured at pointer down. */
  cancelGesture(): void {
    const gesture = this.gesture;
    if (!gesture) {
      return;
    }

    this.retireGesture(gesture);
    if (gesture.moved) {
      this.restorePanels(gesture.before);
      this.host.renderLayout();
    }
  }

  /** Consumes the native follow-up click of a moved panel gesture. */
  consumeClick(event: Event): boolean {
    const target = event.composedPath()[0] as Element;
    if (
      !this.suppressClick ||
      (event as MouseEvent).detail === 0 ||
      !target?.closest?.(`[${WORKBENCH_ATTRIBUTE.panelHeader}]`)
    ) {
      return false;
    }

    this.suppressClick = false;
    event.preventDefault();
    return true;
  }

  /** Returns committed content visibility while a tab tear-off is previewed. */
  committedVisibility(id: string): boolean | undefined {
    const gesture = this.gesture;
    if (!gesture?.moved || gesture.tabId === null || !Object.hasOwn(gesture.before.panels, id)) {
      return undefined;
    }

    const { visible, tabGroupId } = gesture.before.panels[id];
    return visible && (tabGroupId == null || gesture.before.activeTabs?.[tabGroupId] === id);
  }

  private restorePanels(before: WorkbenchUiSnapshot): void {
    this.host.ui().panelOrder = [...before.panelOrder];
    this.host.ui().panels = new Map(
      Object.entries(before.panels).map(([id, panel]) => [
        id,
        { visible: panel.visible, layout: { ...panel.layout }, tabGroupId: panel.tabGroupId ?? null },
      ]),
    );
    this.host.ui().activeTabs = Object.assign(Object.create(null), before.activeTabs);
  }

  private retireGesture(gesture: Gesture): void {
    this.gesture = null;
    this.suppressClick = gesture.kind === GESTURE_KIND.drag && gesture.moved;
    this.releasePointer(gesture.pointerId);
    hideDockingTargets(this.host);
  }

  private releasePointer(id: number): void {
    try {
      if (this.host.root.hasPointerCapture(id)) {
        this.host.root.releasePointerCapture(id);
      }
    } catch {
      /* Disconnected captures are already retired. */
    }
  }

  /** Releases a capture that outlives the mount. */
  dispose(): void {
    if (this.gesture) {
      this.releasePointer(this.gesture.pointerId);
    }

    this.gesture = null;
  }
}
