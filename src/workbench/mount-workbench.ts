import type { DockSide, PanelSchema } from "../contracts/panels.js";
import { DocumentModel } from "../editing/document-model.js";
import { cloneJson } from "../contracts/serialization.js";
import type { Annotation, Diagnostic, ObservationFrame } from "../contracts/providers.js";
import type { JsonObject } from "../contracts/json.js";
import type { CustomPanelSnapshot } from "../panels/types.js";
import { CustomPanelController } from "../panels/controller.js";
import { CUSTOM_PANEL_CSS } from "../panels/styles.js";
import { WorkbenchObservations } from "./observations.js";
import type { GraphViewSnapshot, GraphViewport } from "../graph/types.js";
import { GraphController } from "../graph/interaction-controller.js";
import { GraphCatalog } from "../graph/catalog.js";
import { InspectorController } from "../inspector/controller.js";
import { INSPECTOR_CSS } from "../inspector/styles.js";
import {
  buildReorderedPanelKeys, hasPanelDragStarted, remapDockSpansToPanelOrder,
  resolveDockThicknessResize, resolvePanelDockLayout, resolvePanelDockTarget,
  resolvePanelReorderTarget, resolveSharedDockResize,
  type PanelDockLayout, type ResolvedDockedPanel
} from "./layout/panel-docking.js";
import { buildPanelResizeChanges, type Rect } from "./layout/panel-layout-placement.js";
import { DOCK_SIDES, getDockThicknessDimension, isDockSide, isDockSpanResizeEdge, type DockEdge, type PanelDropTarget, type ResizeEdge } from "./layout/types.js";
import { createKeyboardShortcutHandler } from "./keyboard-shortcuts.js";
import { EXECUTION_TIMELINE_ROW_OPTIONS, GRAPH_GRID_SIZE_OPTIONS, restoreWorkbenchPreferences } from "./preferences.js";
import { initialPanel, initialUi, restoreUi, saveUi, type MutableUiState } from "./storage.js";
import { restoreViewport, saveViewport } from "./viewport-storage.js";
import { WORKBENCH_CSS } from "./styles.js";
import type { Workbench, WorkbenchOptions, WorkbenchPreferences, WorkbenchUiSnapshot } from "./types.js";

interface PanelElements {
  readonly definition: PanelSchema;
  readonly element: HTMLElement;
  readonly header: HTMLElement;
  readonly body: HTMLElement;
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

/** Mounts an independently owned schema-defined workbench shell under the supplied container. */
export function mountWorkbench(container: HTMLElement, options: WorkbenchOptions): Workbench {
  return new MountedWorkbench(container, options);
}

class MountedWorkbench implements Workbench {
  readonly root: HTMLElement;
  readonly model: DocumentModel;
  private readonly document: Document;
  private readonly window: Window & typeof globalThis;
  private readonly shadow: ShadowRoot;
  private readonly frame: HTMLElement;
  private readonly toolbar: HTMLElement;
  private readonly toolbarControls: HTMLElement;
  private readonly workspace: HTMLElement;
  private readonly toggles: HTMLElement;
  private readonly snap: HTMLInputElement;
  private readonly grid: HTMLSelectElement;
  private readonly motion: HTMLInputElement;
  private readonly timelineRows: HTMLSelectElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly compass: HTMLElement;
  private readonly preview: HTMLElement;
  private readonly listeners: AbortController;
  private readonly panels = new Map<string, PanelElements>();
  private readonly options: WorkbenchOptions;
  private readonly prefix: string;
  private ui: MutableUiState;
  private observer: ResizeObserver | null = null;
  private pendingFrame = 0;
  private nextPanelId = 0;
  private disposed = false;
  private gesture: Gesture | null = null;
  private geometry: PanelDockLayout = { graphRect: { left: 0, top: 0, width: 0, height: 0 }, panels: [] };
  private graphController: GraphController | null = null;
  private graphBody: HTMLElement | null = null;
  private graphDocumentId: string | null = null;
  private annotations: readonly Annotation[] = [];
  private diagnostics: readonly Diagnostic[] = [];
  private readonly catalogs = new Map<string, { body: HTMLElement; view: GraphCatalog }>();
  private readonly inspectors = new Map<string, { body: HTMLElement; target: "document" | "selection"; fieldsKey: string; view: InspectorController }>();
  private readonly customPanels = new Map<string, { body: HTMLElement; view: CustomPanelController }>();
  private readonly observationStatus: HTMLElement;
  private observations: WorkbenchObservations | null = null;
  private panelObservations: Readonly<Record<string, JsonObject>> = {};

  constructor(container: HTMLElement, options: WorkbenchOptions) {
    this.document = container.ownerDocument;
    if (!this.document.defaultView) throw new TypeError("A workbench needs a browser document.");
    this.window = this.document.defaultView as Window & typeof globalThis;
    this.options = { ...options };
    this.model = new DocumentModel(options.schema, options.document, options.documentOptions);
    const schema = this.model.snapshot.schema;
    this.checkDefinitions(schema.panels);
    this.ui = initialUi(schema.panels, options.preferences);
    restoreUi(this.ui, options);
    this.listeners = new this.window.AbortController();
    this.prefix = `flowgraph-${this.window.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
    this.root = this.element("div", "flowgraph-workbench");
    this.root.setAttribute("data-flowgraph-workbench", "");
    this.root.tabIndex = -1;
    this.root.setAttribute("aria-label", "Graph editor");
    this.shadow = this.root.attachShadow({ mode: "open" });
    const style = this.element("style");
    style.textContent = WORKBENCH_CSS + INSPECTOR_CSS + CUSTOM_PANEL_CSS;
    this.frame = this.element("div", "frame");
    this.toolbar = this.element("div", "toolbar");
    this.toolbar.setAttribute("data-toolbar", "");
    this.toolbar.setAttribute("role", "toolbar");
    this.toolbar.setAttribute("aria-label", "Workspace controls");
    this.toolbarControls = this.element("div", "toolbar-group");
    this.undoButton = this.iconButton("↶", "Undo", "undo");
    this.redoButton = this.iconButton("↷", "Redo", "redo");
    this.toggles = this.element("div", "toolbar-group");
    this.toggles.setAttribute("aria-label", "Panels");
    const optionsMenu = this.menu("⚙");
    optionsMenu.details.querySelector("summary")!.setAttribute("aria-label", "Workspace Options");
    optionsMenu.details.querySelector("summary")!.title = "Workspace Options";
    const optionsTitle = this.element("strong"); optionsTitle.textContent = "Workspace Options";
    const graphOptions = this.element("fieldset"), graphLegend = this.element("legend"); graphLegend.textContent = "Graph"; graphOptions.append(graphLegend);
    const interfaceOptions = this.element("fieldset"), interfaceLegend = this.element("legend"); interfaceLegend.textContent = "Interface"; interfaceOptions.append(interfaceLegend);
    optionsMenu.body.append(optionsTitle, graphOptions, interfaceOptions);
    this.snap = this.checkbox("Snap dragged nodes", graphOptions, "snap-grid");
    const gridLabel = this.element("label");
    gridLabel.textContent = "Grid size";
    this.grid = this.element("select");
    this.grid.setAttribute("aria-label", "Grid size");
    this.grid.dataset.preference = "grid-size";
    for (const size of GRAPH_GRID_SIZE_OPTIONS) {
      const option = this.element("option");
      option.value = String(size); option.textContent = String(size); this.grid.append(option);
    }
    gridLabel.append(this.grid); graphOptions.append(gridLabel);
    const timelineLabel = this.element("label"); timelineLabel.textContent = "Timeline rows visible";
    this.timelineRows = this.element("select");
    for (const size of EXECUTION_TIMELINE_ROW_OPTIONS) { const option = this.element("option"); option.value = String(size); option.textContent = `${size} rows`; this.timelineRows.append(option); }
    this.timelineRows.setAttribute("aria-label", "Timeline rows visible"); this.timelineRows.dataset.preference = "timeline-rows";
    timelineLabel.append(this.timelineRows); interfaceOptions.append(timelineLabel);
    this.motion = this.checkbox("Reduce motion", interfaceOptions, "reduce-motion");
    optionsMenu.body.append(this.button("Reset panel layout", "reset-layout"), this.button("Restore default panels", "restore-visibility"), this.button("Clear recent additions", "clear-recent"));
    this.toolbarControls.append(optionsMenu.details, this.iconButton("⊕", "Add node", "add-node"), this.undoButton, this.redoButton,
      this.iconButton("▣", "Copy selection", "copy"), this.iconButton("▧", "Paste selection", "paste"), this.iconButton("◆", "Mark selection", "mark"), this.toggles);
    this.observationStatus = this.element("span"); this.observationStatus.hidden = true;
    this.observationStatus.dataset.observationStatus = ""; this.observationStatus.setAttribute("role", "status");
    const toolbarStart = this.element("div", "toolbar-start");
    const applicationSlot = this.element("slot"); applicationSlot.name = "toolbar-start"; toolbarStart.append(applicationSlot);
    this.toolbar.append(toolbarStart, this.toolbarControls, this.iconButton("−", "Collapse toolbar", "collapse-toolbar"), this.observationStatus);
    this.workspace = this.element("div", "workspace");
    this.compass = this.element("div", "compass");
    this.compass.hidden = true;
    const symbols = { top: "↑", left: "←", right: "→", bottom: "↓" };
    for (const dock of DOCK_SIDES) {
      const target = this.element("div", "dock-target");
      target.dataset.dock = dock; target.dataset.dockSide = dock;
      target.textContent = symbols[dock]; this.compass.append(target);
    }
    this.preview = this.element("div", "dock-preview");
    this.preview.setAttribute("data-dock-preview", ""); this.preview.hidden = true;
    this.frame.append(this.toolbar, this.workspace, this.preview, this.compass);
    this.shadow.append(style, this.frame);
    const toolbarSource = options.toolbarStart ? { element: options.toolbarStart, parent: options.toolbarStart.parentNode, next: options.toolbarStart.nextSibling, slot: options.toolbarStart.getAttribute("slot") } : null;
    try {
      container.append(this.root);
      this.bind();
      this.refresh();
      if (typeof this.window.ResizeObserver === "function") {
        this.observer = new this.window.ResizeObserver(() => this.scheduleLayout());
        this.observer.observe(container); this.observer.observe(this.toolbar);
      }
      if (toolbarSource) { toolbarSource.element.slot = "toolbar-start"; this.root.append(toolbarSource.element); }
    } catch (error) {
      this.dispose();
      if (toolbarSource) {
        if (toolbarSource.parent) toolbarSource.parent.insertBefore(toolbarSource.element, toolbarSource.next?.parentNode === toolbarSource.parent ? toolbarSource.next : null);
        else toolbarSource.element.remove();
        if (toolbarSource.slot === null) toolbarSource.element.removeAttribute("slot"); else toolbarSource.element.setAttribute("slot", toolbarSource.slot);
      }
      throw error;
    }
  }

  get uiSnapshot(): WorkbenchUiSnapshot {
    return JSON.parse(JSON.stringify({ panels: Object.fromEntries(this.ui.panels), panelOrder: this.ui.panelOrder, preferences: this.ui.preferences, compact: this.ui.compact, toolbarCollapsed: this.ui.toolbarCollapsed, activeTabs: this.ui.activeTabs })) as WorkbenchUiSnapshot;
  }

  get graphSnapshot(): GraphViewSnapshot | null { return this.graphController?.snapshot ?? null; }

  refresh(): void {
    this.checkActive();
    const definitions = this.model.snapshot.schema.panels;
    this.checkDefinitions(definitions);
    const ids = new Set(definitions.map(panel => panel.id));
    if (this.gesture) this.cancelGesture();
    for (const [id, elements] of this.panels) if (!ids.has(id)) { this.retirePanelContents(id); elements.element.remove(); this.panels.delete(id); this.ui.panels.delete(id); }
    this.ui.panelOrder = this.ui.panelOrder.filter(id => ids.has(id));
    for (const definition of definitions) {
      if (!this.ui.panels.has(definition.id)) { this.ui.panels.set(definition.id, initialPanel(definition)); this.ui.panelOrder.push(definition.id); }
      let elements = this.panels.get(definition.id);
      if (elements && this.panelContentKind(elements.definition) !== this.panelContentKind(definition)) this.retirePanelContents(definition.id);
      if (!elements) {
        const section = this.element("section", "panel");
        section.dataset.panelId = definition.id;
        section.setAttribute("role", "region");
        const header = this.element("header", "panel-header");
        header.setAttribute("data-panel-header", "");
        const title = this.element("h2");
        title.id = `${this.prefix}-panel-${++this.nextPanelId}`;
        section.setAttribute("aria-labelledby", title.id);
        const close = this.button("×", "hide-panel"); close.setAttribute("aria-label", `Hide ${definition.title}`);
        header.append(title, close);
        const body = this.element("div", "panel-body"); body.setAttribute("data-panel-body", "");
        section.append(header, body);
        for (const edge of [...DOCK_SIDES, "corner"] as const) {
          const handle = this.element("div", "panel-resize"); handle.dataset.edge = edge; handle.dataset.resizeEdge = edge; section.append(handle);
        }
        elements = { definition, element: section, header, body };
        this.panels.set(definition.id, elements); this.workspace.append(section);
      } else {
        elements = { ...elements, definition }; this.panels.set(definition.id, elements);
      }
      elements.header.querySelector("h2")!.textContent = definition.tabGroup?.title ?? definition.title;
      elements.header.querySelector("[data-action=hide-panel]")!.setAttribute("aria-label", `Hide ${definition.title}`);
      elements.element.dataset.panelRole = definition.kind === "builtin" ? definition.role : "custom";
      elements.element.setAttribute("aria-label", definition.title);
    }
    this.synchronizeGroups();
    this.syncGraph();
    this.refreshCatalogs();
    this.refreshInspectors();
    this.refreshCustomPanels();
    this.syncObservations();
    this.renderToggles();
    this.renderLayout();
  }

  panelBody(id: string): HTMLElement { this.checkActive(); return this.panel(id).body; }

  panelSnapshot(id: string): CustomPanelSnapshot | null { this.checkActive(); this.panel(id); return this.customPanels.get(id)?.view.snapshot ?? null; }

  setAnnotations(annotations: readonly Annotation[]): void {
    this.checkActive(); this.annotations = cloneJson(annotations); this.graphController?.setAnnotations(this.annotations);
  }

  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.checkActive(); this.diagnostics = cloneJson(diagnostics); this.graphController?.setDiagnostics(this.diagnostics);
  }

  fitGraph(selectionOnly = false): void { this.checkActive(); this.graphController?.fit(selectionOnly); }
  addNode(type?: string): void { this.checkActive(); if (type) this.graphController?.createNode(type); else this.graphController?.addNode(); }
  copySelection(): void { this.checkActive(); this.graphController?.copySelection(); }
  pasteSelection(): void { this.checkActive(); this.graphController?.pasteSelection(); }
  toggleMark(): void { this.checkActive(); this.graphController?.toggleMark(); }
  clearMarks(): void { this.checkActive(); this.graphController?.clearMarks(); }
  layoutGraph(): void { this.checkActive(); this.graphController?.layoutGraph(); }
  clearRecentAdditions(): void { this.checkActive(); this.graphController?.clearRecentAdditions(); this.refreshCatalogs(); }
  setGraphViewport(viewport: GraphViewport): void { this.checkActive(); this.graphController?.setViewport(viewport); }

  setPanelVisible(id: string, visible: boolean): void {
    this.checkActive(); this.panel(id);
    if (typeof visible !== "boolean") throw new TypeError("Panel visibility must be boolean.");
    if (this.gesture) this.cancelGesture();
    const group = this.panel(id).definition.tabGroup;
    if (group && visible) this.setActiveTab(group.id, id);
    for (const member of this.groupMembers(id)) this.ui.panels.get(member.definition.id)!.visible = visible;
    this.changed();
  }

  dockPanel(id: string, side: DockSide, relativeTo?: string, placement: "before" | "after" = "after"): void {
    this.checkActive(); this.panel(id);
    id = this.groupLeader(id);
    if (relativeTo !== undefined) relativeTo = this.groupLeader(relativeTo);
    if (side !== "floating" && !isDockSide(side)) throw new TypeError("Unknown docking side.");
    if (placement !== "before" && placement !== "after") throw new TypeError("Unknown panel placement.");
    if (relativeTo !== undefined) {
      this.panel(relativeTo);
      if (relativeTo !== id && (side === "floating" || this.ui.panels.get(relativeTo)!.layout.dockTo !== side)) throw new TypeError("Relative panel must occupy the destination edge.");
    }
    if (this.gesture) this.cancelGesture();
    const layout = this.ui.panels.get(id)!.layout;
    const priorSide = layout.dockTo;
    const sameStrip = relativeTo !== undefined && priorSide === side;
    const sourceOrder = [...this.ui.panelOrder];
    const sourceSpans = Object.fromEntries(this.geometry.panels.filter(panel => panel.dockTo === side).map(panel => [panel.panelKey, panel.rect[side === "left" || side === "right" ? "height" : "width"]]));
    layout.dockTo = side === "floating" ? null : side;
    layout.preferredDockTo = layout.dockTo; layout.autoPosition = false;
    if (relativeTo && relativeTo !== id) {
      this.ui.panelOrder = buildReorderedPanelKeys(this.ui.panelOrder, id, relativeTo, placement);
      if (sameStrip) {
        const spans = remapDockSpansToPanelOrder(sourceOrder, this.ui.panelOrder, sourceSpans);
        for (const [key, span] of Object.entries(spans)) this.ui.panels.get(key)!.layout.dockSpan = span!;
      }
    }
    if (!sameStrip) this.clearSpans(priorSide, layout.dockTo);
    this.changed();
  }

  resetLayout(): void {
    this.checkActive(); this.cancelGesture();
    const definitions = this.model.snapshot.schema.panels;
    this.ui.panelOrder = definitions.map(panel => panel.id);
    for (const definition of definitions) this.ui.panels.get(definition.id)!.layout = initialPanel(definition).layout;
    this.changed();
  }

  setPreferences(preferences: Partial<WorkbenchPreferences>): void {
    this.checkActive(); this.ui.preferences = restoreWorkbenchPreferences(preferences, this.ui.preferences); this.changed();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.observations?.dispose(); this.observations = null;
    this.graphController?.dispose(); this.graphController = null; this.graphBody = null;
    for (const catalog of this.catalogs.values()) catalog.view.dispose(); this.catalogs.clear();
    for (const inspector of this.inspectors.values()) inspector.view.dispose(); this.inspectors.clear();
    for (const panel of this.customPanels.values()) panel.view.dispose(); this.customPanels.clear();
    if (this.gesture) this.releasePointer(this.gesture.pointerId);
    this.gesture = null;
    this.listeners.abort(); this.observer?.disconnect(); this.observer = null;
    if (this.pendingFrame) this.window.cancelAnimationFrame(this.pendingFrame);
    this.pendingFrame = 0; this.root.remove(); this.panels.clear();
  }

  private bind(): void {
    const signal = this.listeners.signal;
    this.shadow.addEventListener("click", event => this.handleClick(event), { signal });
    this.shadow.addEventListener("change", event => this.handleChange(event), { signal });
    this.shadow.addEventListener("toggle", event => {
      const menu = event.target as HTMLDetailsElement;
      if (menu.tagName !== "DETAILS" || !menu.closest(".toolbar")) return;
      if (menu.open) for (const other of this.toolbar.querySelectorAll("details")) if (other !== menu) other.open = false;
      this.positionMenus();
    }, { capture: true, signal });
    this.shadow.addEventListener("pointerdown", event => this.beginPointer(event as PointerEvent), { signal });
    this.document.addEventListener("pointermove", event => this.movePointer(event), { signal });
    this.document.addEventListener("pointerup", event => this.endPointer(event), { signal });
    this.document.addEventListener("pointercancel", event => { if (this.gesture?.pointerId === event.pointerId) this.cancelGesture(); }, { signal });
    this.document.addEventListener("click", event => {
      if (!event.composedPath().includes(this.root)) for (const menu of this.toolbar.querySelectorAll("details")) menu.open = false;
    }, { signal });
    const keyboard = createKeyboardShortcutHandler([
      { key: "Escape", allowInTextInput: true, when: () => this.gesture !== null || [...this.toolbar.querySelectorAll("details")].some(menu => menu.open), execute: () => { this.cancelGesture(); for (const menu of this.toolbar.querySelectorAll("details")) menu.open = false; } },
      { key: "z", ctrlOrMeta: true, execute: () => { this.model.undo(); this.refresh(); } },
      { key: "y", ctrlOrMeta: true, execute: () => { this.model.redo(); this.refresh(); } },
      { key: "z", ctrlOrMeta: true, shift: true, execute: () => { this.model.redo(); this.refresh(); } }
    ]);
    this.root.addEventListener("keydown", keyboard, { signal });
    this.window.addEventListener("resize", () => this.scheduleLayout(), { signal });
    this.window.visualViewport?.addEventListener("resize", () => this.scheduleLayout(), { signal });
  }

  private handleClick(event: Event): void {
    const target = event.composedPath()[0] as Element;
    if (!target.closest?.("details")) for (const menu of this.toolbar.querySelectorAll("details")) menu.open = false;
    const button = target.closest?.("button");
    if (!button) return;
    const action = button.getAttribute("data-action");
    if (action === "hide-panel") this.setPanelVisible(button.closest<HTMLElement>("[data-panel-id]")!.dataset.panelId!, false);
    else if (action === "toggle-panel") { const id = button.getAttribute("data-panel-toggle")!; this.setPanelVisible(this.activePanel(id), !this.ui.panels.get(id)!.visible); }
    else if (action === "activate-tab") { const id = button.dataset.panelTab!; this.setPanelVisible(id, true); }
    else if (action === "add-node") this.addNode();
    else if (action === "copy") this.copySelection();
    else if (action === "paste") this.pasteSelection();
    else if (action === "mark") this.toggleMark();
    else if (action === "clear-recent") this.clearRecentAdditions();
    else if (action === "undo") { this.model.undo(); this.refresh(); }
    else if (action === "redo") { this.model.redo(); this.refresh(); }
    else if (action === "reset-layout") this.resetLayout();
    else if (action === "restore-visibility") { for (const panel of this.panels.values()) this.ui.panels.get(panel.definition.id)!.visible = panel.definition.visible !== false; this.changed(); }
    else if (action === "collapse-toolbar") {
      this.ui.toolbarCollapsed = !this.ui.toolbarCollapsed;
      if (this.ui.toolbarCollapsed) for (const menu of this.toolbar.querySelectorAll("details")) menu.open = false;
      this.changed();
    }
  }

  private handleChange(event: Event): void {
    const control = event.composedPath()[0] as HTMLInputElement;
    const preference = control.dataset?.preference;
    if (preference === "snap-grid") this.setPreferences({ snapNodesToGrid: this.snap.checked });
    if (preference === "grid-size") this.setPreferences({ graphGridSize: Number(this.grid.value) });
    if (preference === "reduce-motion") this.setPreferences({ reduceMotion: this.motion.checked });
    if (preference === "timeline-rows") this.setPreferences({ executionTimelineRows: Number(this.timelineRows.value) });
  }

  private renderToggles(): void {
    this.toggles.replaceChildren();
    const shown = new Set<string>();
    for (const definition of this.model.snapshot.schema.panels) {
      const id = this.groupLeader(definition.id);
      if (this.isCentral(id) || shown.has(id)) continue;
      shown.add(id);
      const panel = this.panel(id);
      const toggle = this.button(panel.definition.tabGroup?.title ?? panel.definition.title, "toggle-panel");
      toggle.setAttribute("data-panel-toggle", id); this.toggles.append(toggle);
    }
  }

  private renderLayout(): void {
    if (this.disposed) return;
    const width = this.root.clientWidth, height = this.root.clientHeight;
    const wasCompact = this.ui.compact;
    this.ui.compact = width <= 860;
    if (wasCompact !== this.ui.compact && this.gesture) this.cancelGesture();
    this.frame.classList.toggle("is-compact", this.ui.compact);
    this.frame.classList.toggle("reduce-motion", this.ui.preferences.reduceMotion);
    this.synchronizeGroups();
    this.root.style.setProperty("--grid-size", `${this.ui.preferences.graphGridSize}px`);
    this.root.style.setProperty("--execution-timeline-rows", String(this.ui.preferences.executionTimelineRows));
    this.root.style.setProperty("--workbench-width", `${width}px`);
    this.toolbarControls.hidden = this.ui.toolbarCollapsed;
    const collapse = this.toolbar.querySelector<HTMLButtonElement>("[data-action=collapse-toolbar]")!;
    collapse.textContent = this.ui.toolbarCollapsed ? "+" : "−";
    collapse.setAttribute("aria-label", this.ui.toolbarCollapsed ? "Expand toolbar" : "Collapse toolbar");
    collapse.setAttribute("aria-expanded", String(!this.ui.toolbarCollapsed));
    this.toolbar.classList.toggle("is-collapsed", this.ui.toolbarCollapsed);
    this.toolbar.querySelector<HTMLElement>(".toolbar-start")!.hidden = this.ui.toolbarCollapsed;
    this.snap.checked = this.ui.preferences.snapNodesToGrid;
    this.grid.value = String(this.ui.preferences.graphGridSize); this.grid.disabled = !this.snap.checked;
    this.motion.checked = this.ui.preferences.reduceMotion;
    this.timelineRows.value = String(this.ui.preferences.executionTimelineRows);
    this.undoButton.disabled = !this.model.canUndo; this.redoButton.disabled = !this.model.canRedo;
    const clearance = this.toolbar.offsetHeight;
    const docked = this.ui.panelOrder.flatMap(id => {
      if (this.groupLeader(id) !== id) return [];
      const panel = this.ui.panels.get(id)!;
      return panel.visible && panel.layout.dockTo ? [{ panelKey: id, dockTo: panel.layout.dockTo, preferredSize: { width: panel.layout.width ?? 280, height: panel.layout.height ?? 240 }, dockSpan: panel.layout.dockSpan }] : [];
    });
    this.geometry = resolvePanelDockLayout({ width, height }, clearance, docked);
    const central = this.ui.panelOrder.filter(id => this.isCentral(id));
    const orderedPanels = [...central, ...this.ui.panelOrder.filter(id => !central.includes(id))];
    for (let index = 0; index < orderedPanels.length; index++) {
      const id = orderedPanels[index];
      const panel = this.panel(id), state = this.ui.panels.get(id)!;
      if (this.workspace.children[index] !== panel.element) this.workspace.insertBefore(panel.element, this.workspace.children[index] ?? null);
      panel.element.hidden = !state.visible || this.activePanel(id) !== id;
      panel.element.classList.toggle("graph", this.isCentral(id));
      panel.element.classList.toggle("panel", !this.isCentral(id));
      panel.header.hidden = this.isCentral(id);
      panel.element.classList.toggle("is-floating", !state.layout.dockTo && !this.isCentral(id));
      panel.element.classList.toggle("is-dragging", this.gesture?.id === id && this.gesture.moved);
      if (this.ui.compact) continue;
      const resolved = this.geometry.panels.find(item => item.panelKey === this.groupLeader(id))?.rect;
      if (this.isCentral(id)) this.applyRect(panel.element, this.geometry.graphRect);
      else if (resolved) this.applyRect(panel.element, resolved);
      else {
        const panelWidth = Math.min(state.layout.width ?? 280, Math.max(width, 0));
        const panelHeight = Math.min(state.layout.height ?? 240, Math.max(height - clearance, 0));
        if (state.layout.autoPosition) { const index = this.ui.panelOrder.indexOf(id); state.layout.left = 24 + index * 24; state.layout.top = clearance + 24 + index * 24; }
        const rect = { left: clamp(state.layout.left, 0, Math.max(width - panelWidth, 0)), top: clamp(state.layout.top, clearance, Math.max(height - panelHeight, clearance)), width: panelWidth, height: panelHeight };
        this.applyRect(panel.element, rect);
      }
    }
    for (const toggle of this.toggles.querySelectorAll<HTMLButtonElement>("button")) {
      const id = toggle.getAttribute("data-panel-toggle")!, visible = this.ui.panels.get(id)!.visible;
      toggle.setAttribute("aria-pressed", String(visible));
      toggle.textContent = `[${visible ? "x" : " "}] ${this.panel(id).definition.tabGroup?.title ?? this.panel(id).definition.title}`;
    }
    this.positionMenus();
    this.graphController?.resize();
    for (const inspector of this.inspectors.values()) inspector.view.layout();
    for (const panel of this.customPanels.values()) panel.view.layout();
  }

  private syncGraph(): void {
    const panel = [...this.panels.values()].find(candidate => candidate.definition.kind === "builtin" && candidate.definition.role === "graph");
    const body = panel?.body ?? null;
    if (body !== this.graphBody) {
      this.graphController?.dispose(); this.graphController = null; this.graphBody = body;
      if (body) {
        this.graphController = new GraphController(body, this.model, {
          getPreferences: () => this.ui.preferences,
          onChange: () => { if (!this.disposed) { this.refreshCatalogs(); this.refreshInspectors(); this.refreshCustomPanels(); this.renderLayout(); } },
          storage: this.options.storage,
          storageKey: this.options.storageKey,
          toolbar: [...this.panels.values()].find(candidate => candidate.definition.kind === "builtin" && candidate.definition.role === "navigation")?.body,
          viewport: restoreViewport(this.options, this.model.snapshot.document.id) ?? this.options.viewport,
          onViewportChange: viewport => saveViewport(this.options, this.model.snapshot.document.id, viewport)
        });
        this.graphController.setAnnotations(this.annotations);
        this.graphController.setDiagnostics(this.diagnostics);
      }
    }
    const documentId = this.model.snapshot.document.id;
    if (this.graphController && this.graphDocumentId !== null && this.graphDocumentId !== documentId) {
      saveViewport(this.options, documentId, this.graphController.snapshot.viewport);
    }
    this.graphDocumentId = this.graphController ? documentId : null;
    this.graphController?.setToolbar([...this.panels.values()].find(candidate => candidate.definition.kind === "builtin" && candidate.definition.role === "navigation")?.body);
    this.graphController?.refresh();
  }

  private refreshCatalogs(): void {
    const declarations = [...this.panels.values()].filter(panel => panel.definition.kind === "builtin" && panel.definition.role === "catalog");
    for (const [id, catalog] of this.catalogs) {
      if (!this.graphController || !declarations.some(panel => panel.definition.id === id && panel.body === catalog.body)) {
        catalog.view.dispose(); this.catalogs.delete(id);
      }
    }
    if (!this.graphController) return;
    const snapshot = this.model.snapshot;
    for (const panel of declarations) {
      let catalog = this.catalogs.get(panel.definition.id);
      if (!catalog) {
        catalog = { body: panel.body, view: new GraphCatalog(panel.body, {
          createNode: type => this.graphController?.createNode(type),
          createBlock: (owner, slot, type) => this.graphController?.createBlock(owner, slot, type)
        }) };
        this.catalogs.set(panel.definition.id, catalog);
      }
      catalog.view.refresh(snapshot, panel.definition.kind === "builtin" ? panel.definition.catalog : undefined);
    }
  }

  private refreshInspectors(): void {
    const declarations = [...this.panels.values()].filter(panel => panel.definition.kind === "builtin" && (panel.definition.role === "inspector" || panel.definition.role === "document"));
    for (const [id, inspector] of this.inspectors) {
      const panel = declarations.find(panel => panel.definition.id === id);
      const target = panel?.definition.kind === "builtin" && panel.definition.role === "document" ? "document" : "selection";
      const fieldsKey = JSON.stringify(panel?.definition.kind === "builtin" ? panel.definition.fields ?? null : null);
      if (!panel || panel.body !== inspector.body || inspector.target !== target || inspector.fieldsKey !== fieldsKey) {
        inspector.view.dispose(); this.inspectors.delete(id);
      }
    }
    for (const panel of declarations) {
      let inspector = this.inspectors.get(panel.definition.id);
      if (!inspector) {
        const target = panel.definition.kind === "builtin" && panel.definition.role === "document" ? "document" : "selection";
        inspector = { body: panel.body, target, fieldsKey: JSON.stringify(panel.definition.kind === "builtin" ? panel.definition.fields ?? null : null), view: new InspectorController(panel.body, this.model, {
          target, fields: panel.definition.kind === "builtin" ? panel.definition.fields : undefined, dataOptions: this.options.dataOptions, actions: this.options.actions, operations: this.options.operations,
          onChange: () => { if (!this.disposed) this.refresh(); },
          onBlockCreated: type => this.graphController?.recordBlockAddition(type)
        }) };
        this.inspectors.set(panel.definition.id, inspector);
      }
      inspector.view.refresh();
      if (panel.definition.kind === "builtin" && panel.definition.role === "inspector") panel.header.querySelector("h2")!.textContent = panel.body.querySelector("h3")?.textContent ?? panel.definition.title;
    }
  }

  private refreshCustomPanels(): void {
    const declarations = [...this.panels.values()].filter(panel => panel.definition.kind === "custom");
    for (const [id, panel] of this.customPanels) {
      if (!declarations.some(candidate => candidate.definition.id === id && candidate.body === panel.body)) {
        panel.view.dispose(); this.customPanels.delete(id);
      }
    }
    for (const panel of declarations) {
      if (panel.definition.kind !== "custom") continue;
      let custom = this.customPanels.get(panel.definition.id);
      if (!custom) {
        custom = { body: panel.body, view: new CustomPanelController(panel.body, this.model, panel.definition, {
          dataOptions: this.options.dataOptions, operations: this.options.operations, actions: this.options.actions,
          onChange: () => { if (!this.disposed) this.refresh(); }
        }) };
        this.customPanels.set(panel.definition.id, custom);
        custom.view.setObservation(Object.hasOwn(this.panelObservations, panel.definition.id) ? this.panelObservations[panel.definition.id]! : {});
      }
      custom.view.sync(panel.definition, this.ui.panels.get(panel.definition.id)!.visible && this.activePanel(panel.definition.id) === panel.definition.id);
    }
  }

  private panelContentKind(definition: PanelSchema): string { return definition.kind === "custom" ? "custom" : definition.role; }

  private retirePanelContents(id: string): void {
    const body = this.panels.get(id)?.body;
    if (body && this.graphBody === body) { this.graphController?.dispose(); this.graphController = null; this.graphBody = null; }
    const catalog = this.catalogs.get(id); this.catalogs.delete(id); catalog?.view.dispose();
    const inspector = this.inspectors.get(id); this.inspectors.delete(id); inspector?.view.dispose();
    const custom = this.customPanels.get(id); this.customPanels.delete(id); custom?.view.dispose();
  }

  private syncObservations(): void {
    if (!this.options.observations) return;
    if (!this.observations) this.observations = new WorkbenchObservations(this.options.observations,
      frame => this.acceptObservation(frame),
      error => { if (!this.disposed) { this.observationStatus.textContent = `Observation unavailable: ${error}`; this.observationStatus.hidden = false; } });
    this.observations.sync(this.model.snapshot.document.id);
  }

  private acceptObservation(frame: ObservationFrame): void {
    if (this.disposed) return;
    this.annotations = cloneJson(frame.annotations);
    this.panelObservations = cloneJson(frame.panels ?? {});
    this.graphController?.setAnnotations(this.annotations);
    for (const [id, panel] of this.customPanels) panel.view.setObservation(Object.hasOwn(this.panelObservations, id) ? this.panelObservations[id]! : {});
    this.observationStatus.textContent = ""; this.observationStatus.hidden = true;
  }

  private beginPointer(event: PointerEvent): void {
    if (this.disposed || this.ui.compact || this.gesture || event.button !== 0) return;
    const target = event.composedPath()[0] as Element;
    const section = target.closest?.<HTMLElement>("[data-panel-id]");
    if (!section) return;
    const id = this.groupLeader(section.dataset.panelId!);
    const edgeValue = target.closest<HTMLElement>("[data-resize-edge]")?.dataset.resizeEdge;
    const edge = edgeValue === "corner" || isDockSide(edgeValue) ? edgeValue : undefined;
    const header = target.closest("[data-panel-header]");
    if (!edge && (!header || target.closest("button,input,select,textarea"))) return;
    if (this.isCentral(id)) return;
    const rootRect = this.root.getBoundingClientRect(), rect = section.getBoundingClientRect();
    this.gesture = { kind: edge ? "resize" : "drag", id, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, rect: { left: rect.left - rootRect.left, top: rect.top - rootRect.top, width: rect.width, height: rect.height }, before: this.uiSnapshot, docked: structuredClone(this.geometry.panels), edge, moved: false, drop: null };
    try { this.root.setPointerCapture(event.pointerId); } catch { /* Detached/fake pointer targets need no capture. */ }
    event.preventDefault(); this.root.focus({ preventScroll: true });
  }

  private movePointer(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId || this.disposed) return;
    if (gesture.kind === "drag") this.updateDrag(gesture, event);
    else this.updateResize(gesture, event.clientX - gesture.start.x, event.clientY - gesture.start.y);
  }

  private updateDrag(gesture: Gesture, event: PointerEvent): void {
    if (!gesture.moved && !hasPanelDragStarted(gesture.start, { x: event.clientX, y: event.clientY })) return;
    const layout = this.ui.panels.get(gesture.id)!.layout;
    if (!gesture.moved) {
      gesture.moved = true; const side = layout.dockTo;
      layout.dockTo = null; layout.autoPosition = false; layout.width = gesture.rect.width; layout.height = gesture.rect.height;
      this.clearSpans(side);
    }
    layout.left = gesture.rect.left + event.clientX - gesture.start.x;
    layout.top = gesture.rect.top + event.clientY - gesture.start.y;
    this.renderLayout();
    const rootRect = this.root.getBoundingClientRect();
    const point = { x: event.clientX - rootRect.left, y: event.clientY - rootRect.top };
    const graph = this.geometry.graphRect;
    const left = graph.left + (graph.width - 150) / 2, top = graph.top + (graph.height - 150) / 2;
    this.compass.style.left = `${left}px`; this.compass.style.top = `${top}px`; this.compass.hidden = false;
    const targets = DOCK_SIDES.map(side => ({ dockTo: side, rect: { left: left + (side === "left" ? 0 : side === "right" ? 106 : 53), top: top + (side === "top" ? 0 : side === "bottom" ? 106 : 53), width: 44, height: 44 } }));
    const dock = resolvePanelDockTarget(point, targets);
    gesture.drop = dock ? { kind: "dock", dockTo: dock } : resolvePanelReorderTarget(point, this.geometry.panels, gesture.id);
    for (const target of this.compass.children) target.classList.toggle("is-active", (target as HTMLElement).dataset.dock === gesture.drop?.dockTo);
    this.preview.hidden = gesture.drop === null;
    if (gesture.drop) {
      const drop = gesture.drop;
      const target = drop.kind === "panel" ? this.geometry.panels.find(panel => panel.panelKey === drop.panelKey)!.rect : graph;
      const vertical = drop.dockTo === "left" || drop.dockTo === "right";
      const rect = { ...target };
      if (drop.kind === "panel") {
        if (vertical) { rect.height /= 2; if (drop.placement === "after") rect.top += rect.height; }
        else { rect.width /= 2; if (drop.placement === "after") rect.left += rect.width; }
      } else if (vertical) { rect.width = Math.min(280, rect.width / 2); if (drop.dockTo === "right") rect.left += target.width - rect.width; }
      else { rect.height = Math.min(240, rect.height / 2); if (drop.dockTo === "bottom") rect.top += target.height - rect.height; }
      this.applyRect(this.preview, rect);
    }
  }

  private updateResize(gesture: Gesture, dx: number, dy: number): void {
    gesture.moved = true;
    const layout = this.ui.panels.get(gesture.id)!.layout, edge = gesture.edge!;
    const limits = (_id: string, dimension: "width" | "height") => ({ minimum: dimension === "width" ? 140 : 100, maximum: dimension === "width" ? this.root.clientWidth : this.root.clientHeight - this.toolbar.offsetHeight });
    if (layout.dockTo) {
      if (isDockSpanResizeEdge(layout.dockTo, edge)) {
        const result = resolveSharedDockResize(gesture.docked, gesture.id, edge, dx, dy, limits);
        if (result) {
          for (const panel of gesture.docked) if (panel.dockTo === layout.dockTo) this.ui.panels.get(panel.panelKey)!.layout.dockSpan = panel.rect[result.dimension];
          for (const changed of [result.resizedPanel, result.adjacentPanel]) this.ui.panels.get(changed.panelKey)!.layout.dockSpan = changed.size;
        }
      } else {
        const dimension = getDockThicknessDimension(layout.dockTo);
        const requested = gesture.rect[dimension] + (edge === "left" ? -dx : edge === "right" ? dx : edge === "top" ? -dy : dy);
        const result = resolveDockThicknessResize(gesture.docked, layout.dockTo, requested, limits);
        if (result) for (const id of result.panelKeys) this.ui.panels.get(id)!.layout[result.dimension] = result.size;
      }
    } else {
      const changes = buildPanelResizeChanges(layout, edge, dx, dy, { startLeft: gesture.rect.left, startTop: gesture.rect.top, startWidth: gesture.rect.width, startHeight: gesture.rect.height });
      Object.assign(layout, changes);
      layout.width = clamp(layout.width ?? gesture.rect.width, Math.min(140, this.root.clientWidth), this.root.clientWidth);
      layout.height = clamp(layout.height ?? gesture.rect.height, Math.min(100, this.root.clientHeight), this.root.clientHeight);
      layout.autoPosition = false;
    }
    this.renderLayout();
  }

  private endPointer(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    this.releasePointer(gesture.pointerId); this.gesture = null;
    this.compass.hidden = true; this.preview.hidden = true;
    if (gesture.kind === "drag" && gesture.moved && gesture.drop) {
      const source = gesture.before.panels[gesture.id].layout;
      if (gesture.drop.kind === "panel" && source.dockTo === gesture.drop.dockTo) {
        this.ui.panelOrder = [...gesture.before.panelOrder];
        this.ui.panels.get(gesture.id)!.layout.dockTo = source.dockTo;
        this.geometry.panels = gesture.docked;
      }
      this.dockPanel(gesture.id, gesture.drop.dockTo, gesture.drop.kind === "panel" ? gesture.drop.panelKey : undefined, gesture.drop.kind === "panel" ? gesture.drop.placement : undefined);
    } else this.changed();
  }

  private cancelGesture(): void {
    const gesture = this.gesture;
    if (!gesture) return;
    this.gesture = null; this.releasePointer(gesture.pointerId);
    this.ui.panelOrder = [...gesture.before.panelOrder];
    this.ui.panels = new Map(Object.entries(gesture.before.panels).map(([id, panel]) => [id, { visible: panel.visible, layout: { ...panel.layout } }]));
    this.compass.hidden = true; this.preview.hidden = true;
    this.renderLayout();
  }

  private releasePointer(id: number): void { try { if (this.root.hasPointerCapture(id)) this.root.releasePointerCapture(id); } catch { /* Disconnected captures are already retired. */ } }

  private isCentral(id: string): boolean {
    const panel = this.panel(id), layout = this.ui.panels.get(id)!.layout;
    return panel.definition.kind === "builtin" && panel.definition.role === "graph" && panel.definition.dock === undefined && layout.autoPosition && layout.dockTo === null;
  }

  private groupMembers(id: string): PanelElements[] {
    const panel = this.panel(id), group = panel.definition.tabGroup;
    return group ? this.ui.panelOrder.map(key => this.panel(key)).filter(candidate => candidate.definition.tabGroup?.id === group.id) : [panel];
  }

  private groupLeader(id: string): string { return this.groupMembers(id)[0]!.definition.id; }

  private activePanel(id: string): string {
    const group = this.panel(id).definition.tabGroup;
    if (!group) return id;
    const members = this.groupMembers(id), active = Object.hasOwn(this.ui.activeTabs, group.id) ? this.ui.activeTabs[group.id] : undefined;
    return members.find(member => member.definition.id === active)?.definition.id ?? members[0]!.definition.id;
  }

  private setActiveTab(group: string, id: string): void {
    Object.defineProperty(this.ui.activeTabs, group, { value: id, enumerable: true, writable: true, configurable: true });
  }

  private synchronizeGroups(): void {
    for (const [id, panel] of this.panels) {
      const group = panel.definition.tabGroup;
      if (!group) { panel.header.querySelector(".panel-tabs")?.remove(); continue; }
      const members = this.groupMembers(id), leader = this.ui.panels.get(members[0]!.definition.id)!;
      if (id !== members[0]!.definition.id) { const state = this.ui.panels.get(id)!; state.layout = { ...leader.layout }; state.visible = leader.visible; }
      const active = this.activePanel(id); this.setActiveTab(group.id, active);
      let tabs = panel.header.querySelector<HTMLElement>(".panel-tabs");
      const key = JSON.stringify(members.map(member => [member.definition.id, member.definition.title]));
      if (!tabs || tabs.dataset.members !== key) {
        tabs?.remove(); tabs = this.element("div", "panel-tabs"); tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", group.title); tabs.dataset.members = key;
        for (const member of members) {
          const tab = this.button(member.definition.title, "activate-tab"); tab.dataset.panelTab = member.definition.id; tab.setAttribute("role", "tab");
          tab.addEventListener("keydown", event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const index = members.findIndex(candidate => candidate.definition.id === member.definition.id);
            const next = event.key === "Home" ? 0 : event.key === "End" ? members.length - 1 : (index + (event.key === "ArrowLeft" ? -1 : 1) + members.length) % members.length;
            this.setPanelVisible(members[next]!.definition.id, true);
            this.panel(members[next]!.definition.id).header.querySelector<HTMLElement>(`[data-panel-tab="${CSS.escape(members[next]!.definition.id)}"]`)?.focus();
          });
          tabs.append(tab);
        }
        panel.header.insertBefore(tabs, panel.header.querySelector("button"));
      }
      for (const tab of tabs.querySelectorAll<HTMLButtonElement>("button")) { const selected = tab.dataset.panelTab === active; tab.setAttribute("aria-selected", String(selected)); tab.tabIndex = selected ? 0 : -1; }
    }
  }

  private clearSpans(...sides: (DockEdge | null)[]): void { for (const panel of this.ui.panels.values()) if (sides.includes(panel.layout.dockTo)) panel.layout.dockSpan = null; }
  private changed(): void { this.synchronizeGroups(); this.refreshCustomPanels(); this.renderLayout(); saveUi(this.ui, this.options); }
  private scheduleLayout(): void { if (this.disposed || this.pendingFrame) return; this.pendingFrame = this.window.requestAnimationFrame(() => { this.pendingFrame = 0; if (!this.disposed) this.renderLayout(); }); }
  private checkActive(): void { if (this.disposed) throw new Error("This workbench has been disposed."); }
  private panel(id: string): PanelElements { const panel = this.panels.get(id); if (!panel) throw new TypeError("Unknown panel ID."); return panel; }

  private checkDefinitions(definitions: readonly PanelSchema[]): void {
    const ids = new Set<string>(); let graphCount = 0;
    for (const panel of definitions) {
      if (!panel.id || typeof panel.id !== "string" || ids.has(panel.id)) throw new TypeError("Panel IDs must be nonempty and unique.");
      ids.add(panel.id);
      if (panel.tabGroup && (!panel.tabGroup.id || !panel.tabGroup.title)) throw new TypeError("Tab groups need nonempty identities and titles.");
      if (panel.kind === "builtin" && panel.role === "graph") graphCount++;
    }
    if (graphCount > 1) throw new TypeError("A workbench supports at most one graph panel.");
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] { const element = this.document.createElement(tag); if (className) element.className = className; return element; }
  private button(text: string, action: string): HTMLButtonElement { const button = this.element("button"); button.type = "button"; button.textContent = text; button.dataset.action = action; return button; }
  private iconButton(symbol: string, label: string, action: string): HTMLButtonElement { const button = this.button(symbol, action); button.setAttribute("aria-label", label); button.title = label; return button; }
  private menu(title: string): { details: HTMLDetailsElement; body: HTMLElement } { const details = this.element("details"); const summary = this.element("summary"); summary.textContent = title; const body = this.element("div", "menu"); details.append(summary, body); return { details, body }; }
  private checkbox(title: string, parent: HTMLElement, preference: string): HTMLInputElement { const label = this.element("label"); const input = this.element("input"); input.type = "checkbox"; input.setAttribute("aria-label", title); input.dataset.preference = preference; label.append(input, this.document.createTextNode(title)); parent.append(label); return input; }
  private applyRect(element: HTMLElement, rect: Rect): void { element.style.left = `${rect.left}px`; element.style.top = `${rect.top}px`; element.style.width = `${rect.width}px`; element.style.height = `${rect.height}px`; }
  private positionMenus(): void {
    const rootRect = this.root.getBoundingClientRect();
    for (const details of this.toolbar.querySelectorAll("details")) {
      if (!details.open) continue;
      const menu = details.querySelector<HTMLElement>(".menu")!, rect = details.getBoundingClientRect();
      menu.style.left = `${clamp(rect.left - rootRect.left, 8, Math.max(this.root.clientWidth - menu.offsetWidth - 8, 8)) - (rect.left - rootRect.left)}px`;
      menu.style.right = "auto";
      menu.style.maxHeight = `${Math.max(this.root.clientHeight - this.toolbar.offsetHeight - 12, 80)}px`;
      menu.style.overflow = "auto";
    }
  }
}

function clamp(value: number, minimum: number, maximum: number): number { return Math.min(Math.max(value, minimum), Math.max(minimum, maximum)); }
