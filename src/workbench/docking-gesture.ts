import { DOCK_SIDE, type DockSide } from "../contracts/panels.js";
import { clamp } from "../ui/dom.js";
import { WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS } from "./dom-hooks.js";
import {
  DOCK_COMPASS_SIZE,
  DOCK_TARGET_CENTER_OFFSET,
  DOCK_TARGET_FAR_OFFSET,
  DOCK_TARGET_SIZE,
} from "./layout/dock-compass.js";
import {
  hasPanelDragStarted,
  resolvePanelDockTarget,
  resolvePanelReorderTarget,
  resolveSharedDockResize,
  resolveDockThicknessResize,
  type PanelDockLayout,
  type ResolvedDockedPanel,
} from "./layout/panel-docking.js";
import { buildPanelResizeChanges, type Rect } from "./layout/panel-layout-placement.js";
import {
  CORNER_RESIZE_EDGE,
  DOCK_PLACEMENT,
  DOCK_SIDES,
  PANEL_DROP_KIND,
  getDockThicknessDimension,
  isDockSide,
  isDockSpanResizeEdge,
  type DockEdge,
  type DockPlacement,
  type PanelDropTarget,
  type ResizeEdge,
} from "./layout/types.js";
import type { MutableUiState } from "./storage.js";
import type { WorkbenchUiSnapshot } from "./types.js";

const GESTURE_KIND = Object.freeze({ drag: "drag", resize: "resize" } as const);
const EDGE_DROP_PREVIEW_MAX_SIZE = { width: 280, height: 240 } as const;
const DOCK_TARGET_OFFSETS = {
  [DOCK_SIDE.left]: { left: 0, top: DOCK_TARGET_CENTER_OFFSET },
  [DOCK_SIDE.right]: { left: DOCK_TARGET_FAR_OFFSET, top: DOCK_TARGET_CENTER_OFFSET },
  [DOCK_SIDE.top]: { left: DOCK_TARGET_CENTER_OFFSET, top: 0 },
  [DOCK_SIDE.bottom]: { left: DOCK_TARGET_CENTER_OFFSET, top: DOCK_TARGET_FAR_OFFSET },
} as const;
const PANEL_RESIZE_MINIMUM = { width: 140, height: 100 } as const;

interface DockingHost {
  readonly root: HTMLElement;
  readonly compass: HTMLElement;
  readonly preview: HTMLElement;
  toolbarHeight(): number;
  ui(): MutableUiState;
  geometry(): PanelDockLayout;
  snapshot(): WorkbenchUiSnapshot;
  disposed(): boolean;
  groupLeader(id: string): string;
  isCentral(id: string): boolean;
  renderLayout(): void;
  dockPanel(id: string, side: DockSide, relativeTo?: string, placement?: DockPlacement): void;
  changed(): void;
}

interface Gesture {
  kind: (typeof GESTURE_KIND)[keyof typeof GESTURE_KIND];
  id: string;
  pointerId: number;
  start: { x: number; y: number };
  rect: Rect;
  before: WorkbenchUiSnapshot;
  docked: ResolvedDockedPanel[];
  edge?: ResizeEdge;
  moved: boolean;
  drop: PanelDropTarget | null;
}

/** Drives pointer docking over the pure layout operations. */
export class DockingGesture {
  gesture: Gesture | null = null;
  constructor(private readonly host: DockingHost) {}

  beginPointer(event: PointerEvent): void {
    if (this.host.disposed() || this.host.ui().compact || this.gesture || event.button !== 0) {
      return;
    }

    const target = event.composedPath()[0] as Element;
    const section = target.closest?.<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.panelId}]`);
    if (!section) {
      return;
    }

    const id = this.host.groupLeader(section.getAttribute(WORKBENCH_ATTRIBUTE.panelId)!);
    const edgeValue = target
      .closest<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.resizeEdge}]`)
      ?.getAttribute(WORKBENCH_ATTRIBUTE.resizeEdge);
    const edge = edgeValue === CORNER_RESIZE_EDGE || isDockSide(edgeValue) ? edgeValue : undefined;
    const header = target.closest(`[${WORKBENCH_ATTRIBUTE.panelHeader}]`);
    if (!edge && (!header || target.closest("button,input,select,textarea"))) {
      return;
    }

    if (this.host.isCentral(id)) {
      return;
    }

    const rootRect = this.host.root.getBoundingClientRect(),
      rect = section.getBoundingClientRect();
    // Store layout coordinates relative to the workbench and keep the starting state for cancellation.
    this.gesture = {
      kind: edge ? GESTURE_KIND.resize : GESTURE_KIND.drag,
      id,
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      rect: { left: rect.left - rootRect.left, top: rect.top - rootRect.top, width: rect.width, height: rect.height },
      before: this.host.snapshot(),
      docked: structuredClone(this.host.geometry().panels),
      edge,
      moved: false,
      drop: null,
    };

    try {
      this.host.root.setPointerCapture(event.pointerId);
    } catch {
      /* Detached/fake pointer targets need no capture. */
    }

    event.preventDefault();
    this.host.root.focus({ preventScroll: true });
  }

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

    const layout = this.host.ui().panels.get(gesture.id)!.layout;
    // Keep the measured rectangle when a docked panel starts floating under the pointer.
    if (!gesture.moved) {
      gesture.moved = true;
      const side = layout.dockTo;
      layout.dockTo = null;
      layout.autoPosition = false;
      layout.width = gesture.rect.width;
      layout.height = gesture.rect.height;
      // Removing a slot invalidates the strip's previous proportions.
      for (const panel of this.host.ui().panels.values()) {
        if (panel.layout.dockTo === side) {
          panel.layout.dockSpan = null;
        }
      }
    }

    // Add total pointer travel to the starting rectangle to preserve where the header was grabbed.
    layout.left = gesture.rect.left + event.clientX - gesture.start.x;
    layout.top = gesture.rect.top + event.clientY - gesture.start.y;

    this.host.renderLayout();
    this.updateDropTarget(gesture, event);
    this.updateDropPreview(gesture);
  }

  private updateDropTarget(gesture: Gesture, event: PointerEvent): void {
    const rootRect = this.host.root.getBoundingClientRect();
    const point = { x: event.clientX - rootRect.left, y: event.clientY - rootRect.top };
    const graph = this.host.geometry().graphRect;
    // Center on the remaining graph area, which can move as docks change.
    const left = graph.left + (graph.width - DOCK_COMPASS_SIZE) / 2,
      top = graph.top + (graph.height - DOCK_COMPASS_SIZE) / 2;
    this.host.compass.style.left = `${left}px`;
    this.host.compass.style.top = `${top}px`;
    this.host.compass.hidden = false;

    const targets = DOCK_SIDES.map((side) => ({
      dockTo: side,
      rect: {
        left: left + DOCK_TARGET_OFFSETS[side].left,
        top: top + DOCK_TARGET_OFFSETS[side].top,
        width: DOCK_TARGET_SIZE,
        height: DOCK_TARGET_SIZE,
      },
    }));
    const dock = resolvePanelDockTarget(point, targets);
    gesture.drop = dock
      ? { kind: PANEL_DROP_KIND.dock, dockTo: dock }
      : resolvePanelReorderTarget(point, this.host.geometry().panels, gesture.id);

    for (const target of this.host.compass.children) {
      const side = target.getAttribute(WORKBENCH_ATTRIBUTE.dock) ?? undefined;
      target.classList.toggle(WORKBENCH_CLASS.dockTargetActive, side === gesture.drop?.dockTo);
    }
  }

  private updateDropPreview(gesture: Gesture): void {
    this.host.preview.hidden = gesture.drop === null;
    const graph = this.host.geometry().graphRect;
    if (gesture.drop) {
      const drop = gesture.drop;
      const target =
        drop.kind === PANEL_DROP_KIND.panel
          ? this.host.geometry().panels.find((panel) => panel.panelKey === drop.panelKey)!.rect
          : graph;
      const vertical = drop.dockTo === DOCK_SIDE.left || drop.dockTo === DOCK_SIDE.right;
      const rect = { ...target };

      // Insertion previews use half the target slot. Edge previews hug the chosen side of the graph.
      if (drop.kind === PANEL_DROP_KIND.panel) {
        if (vertical) {
          rect.height /= 2;
          if (drop.placement === DOCK_PLACEMENT.after) {
            rect.top += rect.height;
          }
        } else {
          rect.width /= 2;
          if (drop.placement === DOCK_PLACEMENT.after) {
            rect.left += rect.width;
          }
        }
      } else if (vertical) {
        rect.width = Math.min(EDGE_DROP_PREVIEW_MAX_SIZE.width, rect.width / 2);
        if (drop.dockTo === DOCK_SIDE.right) {
          rect.left += target.width - rect.width;
        }
      } else {
        rect.height = Math.min(EDGE_DROP_PREVIEW_MAX_SIZE.height, rect.height / 2);
        if (drop.dockTo === DOCK_SIDE.bottom) {
          rect.top += target.height - rect.height;
        }
      }

      applyRect(this.host.preview, rect);
    }
  }

  private updateResize(gesture: Gesture, dx: number, dy: number): void {
    gesture.moved = true;
    const layout = this.host.ui().panels.get(gesture.id)!.layout;
    if (layout.dockTo) {
      this.resizeDocked(gesture, dx, dy, layout.dockTo);
    } else {
      this.resizeFloating(gesture, dx, dy);
    }

    this.host.renderLayout();
  }

  private resizeDocked(gesture: Gesture, dx: number, dy: number, side: DockEdge): void {
    const layout = this.host.ui().panels.get(gesture.id)!.layout;
    const edge = gesture.edge!;
    const limits = (_id: string, dimension: "width" | "height") => ({
      minimum: PANEL_RESIZE_MINIMUM[dimension],
      maximum:
        dimension === "width" ? this.host.root.clientWidth : this.host.root.clientHeight - this.host.toolbarHeight(),
    });

    if (isDockSpanResizeEdge(side, edge)) {
      const result = resolveSharedDockResize(gesture.docked, gesture.id, edge, dx, dy, limits);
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
    const layout = this.host.ui().panels.get(gesture.id)!.layout;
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

  endPointer(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }

    this.releasePointer(gesture.pointerId);
    this.gesture = null;
    this.host.compass.hidden = true;
    this.host.preview.hidden = true;

    if (gesture.kind === GESTURE_KIND.drag && gesture.moved && gesture.drop) {
      const source = gesture.before.panels[gesture.id].layout;
      if (gesture.drop.kind === PANEL_DROP_KIND.panel && source.dockTo === gesture.drop.dockTo) {
        // Use the original dock slots for same-strip reordering. The drag temporarily removed one of them.
        this.host.ui().panelOrder = [...gesture.before.panelOrder];
        this.host.ui().panels.get(gesture.id)!.layout.dockTo = source.dockTo;
        this.host.geometry().panels = gesture.docked;
      }

      this.host.dockPanel(
        gesture.id,
        gesture.drop.dockTo,
        gesture.drop.kind === PANEL_DROP_KIND.panel ? gesture.drop.panelKey : undefined,
        gesture.drop.kind === PANEL_DROP_KIND.panel ? gesture.drop.placement : undefined,
      );
    } else {
      this.host.changed();
    }
  }

  cancelGesture(): void {
    const gesture = this.gesture;
    if (!gesture) {
      return;
    }

    this.gesture = null;
    this.releasePointer(gesture.pointerId);

    this.host.ui().panelOrder = [...gesture.before.panelOrder];
    this.host.ui().panels = new Map(
      Object.entries(gesture.before.panels).map(([id, panel]) => [
        id,
        { visible: panel.visible, layout: { ...panel.layout } },
      ]),
    );

    this.host.compass.hidden = true;
    this.host.preview.hidden = true;
    this.host.renderLayout();
  }

  releasePointer(id: number): void {
    try {
      if (this.host.root.hasPointerCapture(id)) {
        this.host.root.releasePointerCapture(id);
      }
    } catch {
      /* Disconnected captures are already retired. */
    }
  }

  dispose(): void {
    if (this.gesture) {
      this.releasePointer(this.gesture.pointerId);
    }

    this.gesture = null;
  }
}

function applyRect(element: HTMLElement, rect: Rect): void {
  element.style.left = `${rect.left}px`;
  element.style.top = `${rect.top}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
}
