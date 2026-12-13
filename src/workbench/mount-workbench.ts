import type { DocumentModel, EditorSession, CustomPanelSnapshot } from "../application/index.js";
import type { GraphViewport, GraphViewSnapshot } from "./graph/types.js";
import { CommandRegistry } from "./ui/commands.js";
import { randomDomIdSuffix } from "./ui/dom.js";
import { registerWorkbenchCommands } from "./command-bindings.js";
import { DockingGesture } from "./docking-gesture.js";
import { DOCK_PLACEMENT, type DockPlacement } from "./layout/types.js";
import { WorkbenchPanelShells, checkPanelDefinitions } from "./panel-shells.js";
import { restoreWorkbenchPreferences } from "./preferences.js";
import { initialUi, restoreUi, saveUi, type MutableUiState } from "./storage.js";
import { createWorkbenchChrome } from "./workbench-chrome.js";
import { WorkbenchContent } from "./workbench-content.js";
import { WorkbenchEvents } from "./events.js";
import { WorkbenchLayout } from "./workbench-layout.js";
import { attachWorkbench, createWorkbenchEditor, prepareWorkbenchOptions } from "./workbench-mount.js";
import { WorkbenchToolbarController } from "./workbench-toolbar-controller.js";
import { WORKBENCH_EVENT } from "./types.js";
import type { Workbench, WorkbenchEventMap, WorkbenchGraph, WorkbenchOptions, WorkbenchPreferences } from "./types.js";
import type { WorkbenchUiSnapshot } from "./types.js";
import { PANEL_KIND, PANEL_ROLE, type DockSide, type Annotation, type Diagnostic } from "../contracts/index.js";

const WORKBENCH_ID_PREFIX = "flowgraph-";

/** Mounts an independently owned schema-defined workbench shell under the supplied container. */
export function mountWorkbench(container: HTMLElement, options: WorkbenchOptions): Workbench {
  return new MountedWorkbench(container, prepareWorkbenchOptions(options));
}

class MountedWorkbench implements Workbench {
  readonly root: HTMLElement;
  readonly #editor: EditorSession;
  readonly model: DocumentModel;
  readonly commands: CommandRegistry<Workbench> = new CommandRegistry<Workbench>(() => this);
  private readonly window: Window & typeof globalThis;
  private readonly options: WorkbenchOptions;
  private readonly ui: MutableUiState;
  private readonly listeners: AbortController;
  private readonly docking: DockingGesture;
  private readonly panels: WorkbenchPanelShells;
  private readonly toolbar: WorkbenchToolbarController;
  private readonly layout: WorkbenchLayout;
  private readonly content: WorkbenchContent;
  private readonly events: WorkbenchEvents<WorkbenchEventMap>;
  private readonly observationStatus: HTMLElement;
  private disposed = false;
  private pendingModelUpdate = false;
  private schemaUpdate = false;

  constructor(container: HTMLElement, options: WorkbenchOptions) {
    const document = container.ownerDocument;
    if (!document.defaultView) {
      throw new TypeError("A workbench needs a browser document.");
    }

    this.window = document.defaultView;
    this.events = new WorkbenchEvents<WorkbenchEventMap>(this.window, () => this.disposed);
    this.options = { ...options };
    this.#editor = createWorkbenchEditor(options);
    this.model = this.#editor.model;
    this.content = this.createContent(options);
    const definitions = this.model.snapshot.schema.panels;
    checkPanelDefinitions(definitions);
    this.ui = initialUi(definitions, options.preferences);
    restoreUi(this.ui, options);
    this.listeners = new this.window.AbortController();
    const prefix = `${WORKBENCH_ID_PREFIX}${this.window.crypto?.randomUUID?.() ?? randomDomIdSuffix()}`;
    const chrome = createWorkbenchChrome(document, options.preferencePresets);
    this.root = chrome.root;
    this.observationStatus = chrome.toolbar.observationStatus;
    this.panels = new WorkbenchPanelShells(
      document,
      chrome.workspace,
      this.ui,
      prefix,
      (id) => this.content.retire(id),
      (id) => this.setPanelVisible(id, true),
    );
    this.docking = this.createDockingGesture(chrome);
    this.toolbar = this.createToolbar(document, chrome);
    this.layout = new WorkbenchLayout(
      this.window,
      { ...chrome, toolbar: chrome.toolbar.toolbar },
      this.ui,
      this.panels,
      this.docking,
      this.toolbar,
      () => this.disposed,
      () => this.content.layout(),
    );
    this.mount(container, options);
  }

  private createToolbar(document: Document, chrome: ReturnType<typeof createWorkbenchChrome>): WorkbenchToolbarController {
    return new WorkbenchToolbarController(
      document,
      this.window,
      this.root,
      chrome.shadow,
      chrome.toolbar,
      this.ui,
      this.panels,
      this.docking,
      this.commands,
      {
        setPanelVisible: (id, visible) => this.setPanelVisible(id, visible),
        setPreferences: (preferences) => this.setPreferences(preferences),
        changed: () => this.changed(),
        scheduleLayout: () => this.layout.schedule(),
      },
    );
  }

  private createContent(options: WorkbenchOptions): WorkbenchContent {
    // These callbacks read shell and UI state later, once mounted views need it.
    return new WorkbenchContent(
      this.#editor,
      this.options,
      {
        preferences: () => this.ui.preferences,
        navigationBody: () =>
          [...this.panels.values()].find(
            (panel) => panel.definition.kind === PANEL_KIND.builtin && panel.definition.role === PANEL_ROLE.navigation,
          )?.body,
        graphChanged: () => this.scheduleModelUpdate(false),
        viewportChanged: (viewport) => this.events.emit(WORKBENCH_EVENT.viewport, viewport),
      },
      () => options.panelRenderers,
    );
  }

  private createDockingGesture(chrome: ReturnType<typeof createWorkbenchChrome>): DockingGesture {
    return new DockingGesture({
      root: this.root,
      compass: chrome.compass,
      preview: chrome.preview,
      toolbarHeight: () => chrome.toolbar.toolbar.offsetHeight,
      ui: () => this.ui,
      geometry: () => this.layout.geometry,
      snapshot: () => this.uiSnapshot,
      disposed: () => this.disposed,
      groupLeader: (id) => this.panels.groupLeader(id),
      isCentral: (id) => this.panels.isCentral(id),
      renderLayout: () => this.layout.render(),
      changed: () => this.changed(),
      dockPanel: (id, side, relativeTo, placement) => this.dockPanel(id, side, relativeTo, placement),
    });
  }

  private mount(container: HTMLElement, options: WorkbenchOptions): void {
    attachWorkbench(
      container,
      this.root,
      options,
      () => {
        this.commands.subscribe(() => this.layout.schedule(), this.listeners.signal);
        registerWorkbenchCommands(this.commands);
        this.toolbar.bind(this.listeners.signal);
        this.#editor.feedback.subscribe((feedback) => {
          this.observationStatus.hidden = feedback.observationError === null;
          this.observationStatus.textContent =
            feedback.observationError === null ? "" : `Observation unavailable: ${feedback.observationError}`;
          this.syncContent();
        });
        this.refresh();
        if (options.observations) {
          this.#editor.feedback.connect(options.observations);
        }

        this.model.subscribe((change) => {
          this.scheduleModelUpdate(change.schemaChanged);
          this.events.emit(WORKBENCH_EVENT.change, change);
        }, this.listeners.signal);
        this.layout.observe(container);
      },
      () => this.dispose(),
    );
  }

  get uiSnapshot(): WorkbenchUiSnapshot {
    return JSON.parse(
      JSON.stringify({
        panels: Object.fromEntries(this.ui.panels),
        panelOrder: this.ui.panelOrder,
        preferences: this.ui.preferences,
        compact: this.ui.compact,
        toolbarCollapsed: this.ui.toolbarCollapsed,
        activeTabs: this.ui.activeTabs,
      }),
    ) as WorkbenchUiSnapshot;
  }

  get graphSnapshot(): GraphViewSnapshot | null {
    return this.content.graphSnapshot;
  }

  get graph(): WorkbenchGraph | null {
    return this.content.graph(() => this.syncContent());
  }

  on<K extends keyof WorkbenchEventMap>(
    event: K,
    listener: (value: WorkbenchEventMap[K]) => void,
    signal?: AbortSignal,
  ): () => void {
    return this.events.on(event, listener, signal);
  }

  private scheduleModelUpdate(schemaChanged: boolean): void {
    if (this.disposed) {
      return;
    }

    // Remember any schema change in this batch, even when later notifications concern document data.
    this.schemaUpdate ||= schemaChanged;
    if (this.pendingModelUpdate) {
      return;
    }

    this.pendingModelUpdate = true;
    this.window.queueMicrotask(() => {
      // Clear the queued flag before refreshing so changes emitted during refresh can schedule the next batch.
      this.pendingModelUpdate = false;
      if (this.disposed) {
        return;
      }

      const schemaChanged = this.schemaUpdate;
      this.schemaUpdate = false;
      if (schemaChanged) {
        this.refresh();
      } else {
        this.syncContent();

        this.layout.schedule();
      }

      this.commands.invalidate();
    });
  }

  refresh(): void {
    this.checkActive();
    const definitions = this.model.snapshot.schema.panels;
    checkPanelDefinitions(definitions);
    this.cancelGesture();
    this.panels.sync(definitions);
    this.panels.synchronizeGroups();
    this.syncContent();
    this.content.graphController?.refresh();

    this.toolbar.renderToggles(this.model.snapshot.schema.panels);
    this.layout.render();
  }

  panelBody(id: string): HTMLElement {
    this.checkActive();
    return this.panels.panel(id).body;
  }

  panelSnapshot(id: string): CustomPanelSnapshot | null {
    this.checkActive();
    this.panels.panel(id);
    return this.content.panelSnapshot(id);
  }

  setAnnotations(annotations: readonly Annotation[]): void {
    this.checkActive();
    this.#editor.feedback.setAnnotations(annotations);
  }

  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.checkActive();
    this.#editor.feedback.setDiagnostics(diagnostics);
  }

  fitGraph(selectionOnly = false): void {
    this.checkActive();
    this.content.graphController?.fit(selectionOnly);
  }

  addNode(type?: string): void {
    this.checkActive();

    if (type) {
      this.content.graphController?.createNode(type);
    } else {
      this.content.graphController?.addNode();
    }
  }

  copySelection(): void {
    this.checkActive();
    this.content.graphController?.copySelection();
  }

  pasteSelection(): void {
    this.checkActive();
    this.content.graphController?.pasteSelection();
  }

  toggleMark(): void {
    this.checkActive();
    this.content.graphController?.toggleMark();
  }

  clearMarks(): void {
    this.checkActive();
    this.content.graphController?.clearMarks();
  }

  layoutGraph(): void {
    this.checkActive();
    this.content.graphController?.layoutGraph();
  }

  clearRecentAdditions(): void {
    this.checkActive();
    this.content.graphController?.clearRecentAdditions();
    this.syncContent();
  }

  setGraphViewport(viewport: GraphViewport): void {
    this.checkActive();
    this.content.graphController?.setViewport(viewport);
  }

  setPanelVisible(id: string, visible: boolean): void {
    this.checkActive();
    this.panels.setVisible(id, visible, () => this.cancelGesture());
    this.changed();
  }

  dockPanel(id: string, side: DockSide, relativeTo?: string, placement: DockPlacement = DOCK_PLACEMENT.after): void {
    this.checkActive();
    this.layout.dockPanel(id, side, relativeTo, placement);
    this.changed();
  }

  resetLayout(): void {
    this.checkActive();
    this.docking.cancelGesture();
    this.panels.resetLayout(this.model.snapshot.schema.panels);
    this.changed();
  }

  setPreferences(preferences: Partial<WorkbenchPreferences>): void {
    this.checkActive();

    this.ui.preferences = restoreWorkbenchPreferences(preferences, this.ui.preferences);
    this.changed();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.#editor.dispose();
    this.content.dispose();
    this.commands.dispose();
    this.events.dispose();
    this.docking.dispose();
    this.listeners.abort();
    this.layout.dispose();
    this.root.remove();
    this.panels.clear();
  }

  private cancelGesture(): void {
    if (this.docking.gesture) {
      this.docking.cancelGesture();
    }
  }

  private syncContent(): void {
    this.content.sync(this.panels, this.ui);
  }

  private changed(): void {
    this.panels.synchronizeGroups();
    this.syncContent();
    this.layout.render();

    // Persist after layout has applied shared tab geometry and initialized floating positions.
    saveUi(this.ui, this.options);
    this.events.emit(WORKBENCH_EVENT.ui, this.uiSnapshot);
    this.commands.invalidate();
  }

  private checkActive(): void {
    if (this.disposed) {
      throw new Error("This workbench has been disposed.");
    }
  }
}
