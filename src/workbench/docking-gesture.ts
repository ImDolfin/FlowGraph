import type { DockSide } from "../contracts/panels.js";
import { clamp } from "../ui/dom.js";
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
  DOCK_SIDES,
  getDockThicknessDimension,
  isDockSide,
  isDockSpanResizeEdge,
  type DockEdge,
  type PanelDropTarget,
  type ResizeEdge,
} from "./layout/types.js";
import type { MutableUiState } from "./storage.js";
import type { WorkbenchUiSnapshot } from "./types.js";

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
  dockPanel(id: string, side: DockSide, relativeTo?: string, placement?: "before" | "after"): void;
  changed(): void;
}

interface Gesture {
  kind: "drag" | "resize";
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
    const section = target.closest?.<HTMLElement>("[data-panel-id]");
    if (!section) {
      return;
    }

    const id = this.host.groupLeader(section.dataset.panelId!);
    const edgeValue = target.closest<HTMLElement>("[data-resize-edge]")?.dataset.resizeEdge;
    const edge = edgeValue === "corner" || isDockSide(edgeValue) ? edgeValue : undefined;
    const header = target.closest("[data-panel-header]");
    if (!edge && (!header || target.closest("button,input,select,textarea"))) {
      return;
    }

    if (this.host.isCentral(id)) {
      return;
    }

    const rootRect = this.host.root.getBoundingClientRect(),
      rect = section.getBoundingClientRect();
    this.gesture = {
      kind: edge ? "resize" : "drag",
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

    if (gesture.kind === "drag") {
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
    if (!gesture.moved) {
      gesture.moved = true;
      const side = layout.dockTo;
      layout.dockTo = null;
      layout.autoPosition = false;
      layout.width = gesture.rect.width;
      layout.height = gesture.rect.height;
      for (const panel of this.host.ui().panels.values()) {
        if (panel.layout.dockTo === side) {
          panel.layout.dockSpan = null;
        }
      }
    }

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
    const left = graph.left + (graph.width - 150) / 2,
      top = graph.top + (graph.height - 150) / 2;
    this.host.compass.style.left = `${left}px`;
    this.host.compass.style.top = `${top}px`;
    this.host.compass.hidden = false;

    const targets = DOCK_SIDES.map((side) => ({
      dockTo: side,
      rect: {
        left: left + (side === "left" ? 0 : side === "right" ? 106 : 53),
        top: top + (side === "top" ? 0 : side === "bottom" ? 106 : 53),
        width: 44,
        height: 44,
      },
    }));
    const dock = resolvePanelDockTarget(point, targets);
    gesture.drop = dock
      ? { kind: "dock", dockTo: dock }
      : resolvePanelReorderTarget(point, this.host.geometry().panels, gesture.id);

    for (const target of this.host.compass.children) {
      target.classList.toggle("is-active", (target as HTMLElement).dataset.dock === gesture.drop?.dockTo);
    }
  }

  private updateDropPreview(gesture: Gesture): void {
    this.host.preview.hidden = gesture.drop === null;
    const graph = this.host.geometry().graphRect;
    if (gesture.drop) {
      const drop = gesture.drop;
      const target =
        drop.kind === "panel"
          ? this.host.geometry().panels.find((panel) => panel.panelKey === drop.panelKey)!.rect
          : graph;
      const vertical = drop.dockTo === "left" || drop.dockTo === "right";
      const rect = { ...target };

      if (drop.kind === "panel") {
        if (vertical) {
          rect.height /= 2;
          if (drop.placement === "after") {
            rect.top += rect.height;
          }
        } else {
          rect.width /= 2;
          if (drop.placement === "after") {
            rect.left += rect.width;
          }
        }
      } else if (vertical) {
        rect.width = Math.min(280, rect.width / 2);
        if (drop.dockTo === "right") {
          rect.left += target.width - rect.width;
        }
      } else {
        rect.height = Math.min(240, rect.height / 2);
        if (drop.dockTo === "bottom") {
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
      minimum: dimension === "width" ? 140 : 100,
      maximum:
        dimension === "width" ? this.host.root.clientWidth : this.host.root.clientHeight - this.host.toolbarHeight(),
    });

    if (isDockSpanResizeEdge(side, edge)) {
      const result = resolveSharedDockResize(gesture.docked, gesture.id, edge, dx, dy, limits);
      if (result) {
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
      const requested =
        gesture.rect[dimension] + (edge === "left" ? -dx : edge === "right" ? dx : edge === "top" ? -dy : dy);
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
    layout.width = clamp(
      layout.width ?? gesture.rect.width,
      Math.min(140, this.host.root.clientWidth),
      this.host.root.clientWidth,
    );
    layout.height = clamp(
      layout.height ?? gesture.rect.height,
      Math.min(100, this.host.root.clientHeight),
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

    if (gesture.kind === "drag" && gesture.moved && gesture.drop) {
      const source = gesture.before.panels[gesture.id].layout;
      if (gesture.drop.kind === "panel" && source.dockTo === gesture.drop.dockTo) {
        this.host.ui().panelOrder = [...gesture.before.panelOrder];
        this.host.ui().panels.get(gesture.id)!.layout.dockTo = source.dockTo;
        this.host.geometry().panels = gesture.docked;
      }

      this.host.dockPanel(
        gesture.id,
        gesture.drop.dockTo,
        gesture.drop.kind === "panel" ? gesture.drop.panelKey : undefined,
        gesture.drop.kind === "panel" ? gesture.drop.placement : undefined,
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
