import { DOCK_SIDE, type DockSide } from "../contracts/index.js";
import { clamp } from "./ui/dom.js";
import type { DockingGesture } from "./docking-gesture.js";
import { WORKBENCH_CLASS } from "./dom-hooks.js";
import { buildReorderedPanelKeys, remapDockSpansToPanelOrder, resolvePanelDockLayout } from "./layout/panel-docking.js";
import type { PanelDockLayout } from "./layout/panel-docking.js";
import type { Rect } from "./layout/panel-layout-placement.js";
import { DOCK_PLACEMENT, PANEL_GEOMETRY_FIELD, isDockSide, type DockEdge, type DockPlacement } from "./layout/types.js";
import type { WorkbenchPanelShells } from "./panel-shells.js";
import type { MutableUiState } from "./storage.js";
import type { WorkbenchToolbarController } from "./workbench-toolbar-controller.js";

const COMPACT_WORKBENCH_MAX_WIDTH = 860;
const PANEL_FALLBACK_SIZE = { width: 280, height: 240 } as const;
const FLOATING_PANEL_CASCADE = { inset: 24, step: 24 } as const;

interface LayoutElements {
  readonly root: HTMLElement;
  readonly frame: HTMLElement;
  readonly workspace: HTMLElement;
  readonly toolbar: HTMLElement;
}

/** Owns dock geometry, panel arrangement and layout scheduling. */
export class WorkbenchLayout {
  private observer: ResizeObserver | null = null;
  private pendingFrame = 0;
  private foregroundPanel: string | null = null;
  private currentGeometry: PanelDockLayout = { graphRect: { left: 0, top: 0, width: 0, height: 0 }, panels: [] };

  /** Operates on one workspace in its mounting window. */
  constructor(
    private readonly window: Window & typeof globalThis,
    private readonly elements: LayoutElements,
    private readonly ui: MutableUiState,
    private readonly panels: WorkbenchPanelShells,
    private readonly docking: DockingGesture,
    private readonly toolbar: WorkbenchToolbarController,
    private readonly disposed: () => boolean,
    private readonly layoutContent: () => void,
  ) {}

  /** Returns the last resolved dock rectangles. */
  get geometry(): PanelDockLayout {
    return this.currentGeometry;
  }

  /** Watches the host and the toolbar for size changes. */
  observe(container: HTMLElement): void {
    if (typeof this.window.ResizeObserver === "function") {
      this.observer = new this.window.ResizeObserver(() => this.schedule());
      this.observer.observe(container);
      this.observer.observe(this.elements.toolbar);
    }
  }

  /** Coalesces geometry changes into one animation frame. */
  schedule(): void {
    if (this.disposed() || this.pendingFrame) {
      return;
    }

    this.pendingFrame = this.window.requestAnimationFrame(() => {
      this.pendingFrame = 0;
      if (!this.disposed()) {
        this.render();
      }
    });
  }

  /** Releases size observation and cancels queued geometry work. */
  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;

    if (this.pendingFrame) {
      this.window.cancelAnimationFrame(this.pendingFrame);
    }

    this.pendingFrame = 0;
  }

  /** Moves a panel to an edge or undocks it, preserving slot proportions when reordered. */
  dockPanel(id: string, side: DockSide, relativeTo?: string, placement: DockPlacement = DOCK_PLACEMENT.after): void {
    this.panels.panel(id);
    id = this.panels.groupLeader(id);
    if (relativeTo !== undefined) {
      relativeTo = this.panels.groupLeader(relativeTo);
    }

    this.checkDockPlacement(id, side, relativeTo, placement);
    if (this.docking.gesture) {
      this.docking.cancelGesture();
    }

    const layout = this.ui.panels.get(id)!.layout;
    const priorSide = layout.dockTo;
    const sameStrip = relativeTo !== undefined && priorSide === side;
    const sourceOrder = [...this.ui.panelOrder];
    // Read the measured slots before changing membership or order. Saved spans may differ after fitting.
    const sourceSpans = Object.fromEntries(
      this.currentGeometry.panels
        .filter((panel) => panel.dockTo === side)
        .map((panel) => {
          const dimension =
            side === DOCK_SIDE.left || side === DOCK_SIDE.right ? PANEL_GEOMETRY_FIELD.height : PANEL_GEOMETRY_FIELD.width;
          return [panel.panelKey, panel.rect[dimension]];
        }),
    );

    layout.dockTo = side === DOCK_SIDE.floating ? null : side;
    layout.preferredDockTo = layout.dockTo;
    layout.autoPosition = false;

    if (relativeTo && relativeTo !== id) {
      this.ui.panelOrder = this.reorderWindow(id, relativeTo, placement);
      if (sameStrip) {
        const spans = remapDockSpansToPanelOrder(sourceOrder, this.ui.panelOrder, sourceSpans);
        for (const [key, span] of Object.entries(spans)) {
          this.ui.panels.get(key)!.layout.dockSpan = span!;
        }
      }
    }

    if (!sameStrip) {
      // Moving across strips changes their slot counts, so both strips return to the default proportions.
      this.clearSpans(priorSide, layout.dockTo);
    }
  }

  /** Combines panel windows, preserving the destination's layout. */
  mergePanels(sourceId: string, targetId: string): boolean {
    this.panels.checkTransfer(sourceId, targetId);
    this.docking.cancelGesture();
    return this.panels.merge(sourceId, targetId);
  }

  /** Floats one panel at a small offset from its current window. */
  detachPanel(id: string): boolean {
    this.panels.checkTransfer(id);
    this.docking.cancelGesture();
    const panel = this.ui.panels.get(id)!;
    if (panel.tabGroupId === null && panel.layout.dockTo === null) {
      return false;
    }

    const active = this.panels.panel(this.panels.activePanel(id));
    const measured = active.element.getBoundingClientRect();
    const root = this.elements.root.getBoundingClientRect();
    const useMeasured = !this.ui.compact && measured.width > 0 && measured.height > 0;
    const rect = useMeasured
      ? { left: measured.left - root.left, top: measured.top - root.top, width: measured.width, height: measured.height }
      : {
          left: panel.layout.left,
          top: panel.layout.top,
          width: panel.layout.width ?? PANEL_FALLBACK_SIZE.width,
          height: panel.layout.height ?? PANEL_FALLBACK_SIZE.height,
        };
    const side = panel.layout.dockTo;
    if (side && this.panels.groupIds(id).length === 1) {
      this.clearSpans(side);
    }

    this.panels.detach(id, {
      ...rect,
      left: rect.left + FLOATING_PANEL_CASCADE.step,
      top: rect.top + FLOATING_PANEL_CASCADE.step,
    });
    return true;
  }

  private reorderWindow(id: string, relativeTo: string, placement: DockPlacement): string[] {
    const [leader, ...tabs] = this.panels.groupIds(id);
    const order = this.ui.panelOrder.filter((key) => !tabs.includes(key));
    const reordered = buildReorderedPanelKeys(order, leader!, relativeTo, placement);
    reordered.splice(reordered.indexOf(leader!) + 1, 0, ...tabs);
    return reordered;
  }

  private checkDockPlacement(id: string, side: DockSide, relativeTo: string | undefined, placement: DockPlacement): void {
    if (side !== DOCK_SIDE.floating && !isDockSide(side)) {
      throw new TypeError("Unknown docking side.");
    }

    if (placement !== DOCK_PLACEMENT.before && placement !== DOCK_PLACEMENT.after) {
      throw new TypeError("Unknown panel placement.");
    }

    if (relativeTo !== undefined) {
      this.panels.panel(relativeTo);
      if (relativeTo !== id && (side === DOCK_SIDE.floating || this.ui.panels.get(relativeTo)!.layout.dockTo !== side)) {
        throw new TypeError("Relative panel must occupy the destination edge.");
      }
    }
  }

  /** Resolves shell geometry and optionally raises a floating panel. */
  render(foreground?: string): void {
    if (this.disposed()) {
      return;
    }

    if (foreground !== undefined) {
      this.foregroundPanel = foreground;
    }

    const width = this.elements.root.clientWidth,
      height = this.elements.root.clientHeight;
    const wasCompact = this.ui.compact;
    this.ui.compact = width <= COMPACT_WORKBENCH_MAX_WIDTH;
    if (wasCompact !== this.ui.compact && this.docking.gesture) {
      this.docking.cancelGesture();
    }

    this.elements.frame.classList.toggle(WORKBENCH_CLASS.compact, this.ui.compact);
    this.elements.frame.classList.toggle(WORKBENCH_CLASS.reduceMotion, this.ui.preferences.reduceMotion);
    this.toolbar.updateToolbarLayout(width);

    // Measure after updating the toolbar because collapsing or wrapping it changes the space available to panels.
    const clearance = this.elements.toolbar.offsetHeight;
    if (!this.ui.compact) {
      this.initializeFloatingPositions(clearance);
    }

    this.panels.synchronizeGroups();
    const docked = this.ui.panelOrder.flatMap((id) => {
      // A tab group fills one slot even when a different member supplies the visible content.
      if (this.panels.groupLeader(id) !== id) {
        return [];
      }

      const panel = this.ui.panels.get(id)!;
      return panel.visible && panel.layout.dockTo
        ? [
            {
              panelKey: id,
              dockTo: panel.layout.dockTo,
              preferredSize: {
                width: panel.layout.width ?? PANEL_FALLBACK_SIZE.width,
                height: panel.layout.height ?? PANEL_FALLBACK_SIZE.height,
              },
              dockSpan: panel.layout.dockSpan,
            },
          ]
        : [];
    });
    this.currentGeometry = resolvePanelDockLayout({ width, height }, clearance, docked);
    this.layoutPanels(width, height, clearance);

    this.toolbar.updateToggleVisibility();
    this.toolbar.positionMenus();
    this.layoutContent();
  }

  private initializeFloatingPositions(clearance: number): void {
    const { inset, step } = FLOATING_PANEL_CASCADE;
    for (const [index, id] of this.ui.panelOrder.entries()) {
      const { layout } = this.ui.panels.get(id)!;
      if (!layout.autoPosition || layout.dockTo || this.panels.isCentral(id) || this.panels.groupLeader(id) !== id) {
        continue;
      }

      // Save the initial coordinates with the window once, including when its leader or tab order changes later.
      const shift = index * step;
      layout.left = inset + shift;
      layout.top = clearance + inset + shift;
      layout.autoPosition = false;
    }
  }

  private layoutPanels(width: number, height: number, clearance: number): void {
    const central = this.ui.panelOrder.filter((id) => this.panels.isCentral(id));
    const windows = this.ui.panelOrder.filter((id) => this.panels.groupLeader(id) === id);
    const members = windows.flatMap((id) => this.panels.groupIds(id));
    const orderedPanels = [...central, ...members.filter((id) => !central.includes(id))];

    for (let index = 0; index < orderedPanels.length; index++) {
      const id = orderedPanels[index];
      this.layoutPanel(id, index, width, height, clearance);
    }
  }

  private layoutPanel(id: string, index: number, width: number, height: number, clearance: number): void {
    const panel = this.panels.panel(id),
      state = this.ui.panels.get(id)!;
    // Move existing shells into layout order to retain their mounted contents.
    if (this.elements.workspace.children[index] !== panel.element) {
      this.elements.workspace.insertBefore(panel.element, this.elements.workspace.children[index] ?? null);
    }

    panel.element.hidden = !state.visible || this.panels.activePanel(id) !== id;
    panel.element.classList.toggle(WORKBENCH_CLASS.graphPanel, this.panels.isCentral(id));
    panel.element.classList.toggle(WORKBENCH_CLASS.panel, !this.panels.isCentral(id));
    panel.header.hidden = this.panels.isCentral(id);
    const floating = !state.layout.dockTo && !this.panels.isCentral(id);
    panel.element.classList.toggle(WORKBENCH_CLASS.panelFloating, floating);
    panel.element.classList.toggle(WORKBENCH_CLASS.panelForeground, floating && id === this.foregroundPanel);
    const gesture = this.docking.gesture;
    const leader = this.panels.groupLeader(id);
    panel.element.classList.toggle(WORKBENCH_CLASS.panelDragging, gesture?.windowId === leader && gesture.moved);

    // Compact panels use CSS flow. Keep desktop coordinates available for when the host grows.
    if (this.ui.compact) {
      return;
    }

    const resolved = this.currentGeometry.panels.find((item) => item.panelKey === leader)?.rect;
    if (this.panels.isCentral(id)) {
      this.applyRect(panel.element, this.currentGeometry.graphRect);
    } else if (resolved) {
      this.applyRect(panel.element, resolved);
    } else {
      const panelWidth = Math.min(state.layout.width ?? PANEL_FALLBACK_SIZE.width, Math.max(width, 0));
      const panelHeight = Math.min(state.layout.height ?? PANEL_FALLBACK_SIZE.height, Math.max(height - clearance, 0));
      // Clamp the displayed rectangle to the space beneath the toolbar, preserving the saved size.
      const rect = {
        left: clamp(state.layout.left, 0, Math.max(width - panelWidth, 0)),
        top: clamp(state.layout.top, clearance, Math.max(height - panelHeight, clearance)),
        width: panelWidth,
        height: panelHeight,
      };
      this.applyRect(panel.element, rect);
    }
  }

  private clearSpans(...sides: (DockEdge | null)[]): void {
    for (const panel of this.ui.panels.values()) {
      if (sides.includes(panel.layout.dockTo)) {
        panel.layout.dockSpan = null;
      }
    }
  }

  private applyRect(element: HTMLElement, rect: Rect): void {
    element.style.left = `${rect.left}px`;
    element.style.top = `${rect.top}px`;
    element.style.width = `${rect.width}px`;
    element.style.height = `${rect.height}px`;
  }
}
