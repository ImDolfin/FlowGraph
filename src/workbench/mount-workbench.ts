import {
  HTML_TAG,
  TAB_INDEX,
  ARIA_ATTRIBUTE,
  DOM_EVENT,
  HTML_TAG_NAME,
  KEYBOARD_KEY,
  ARIA_ROLE,
  INPUT_TYPE,
  CSS_VALUE,
  SLOT_ATTRIBUTE,
  TAB_NAVIGATION_KEYS,
} from "../ui/runtime-values.js";
import { DockingGesture } from "./docking-gesture.js";
import { RUNTIME_EVENT } from "../contracts/runtime-values.js";
import { createWorkbenchToolbar } from "./toolbar.js";
import { createPanelShell, type PanelElements } from "./panel-shell.js";
import { DOCK_SIDE, PANEL_KIND, PANEL_ROLE, type DockSide, type PanelSchema } from "../contracts/panels.js";
import { DocumentModel } from "../editing/document-model.js";
import { EditorServices } from "../services/editor-services.js";
import { shareFrozen } from "../core/immutable.js";
import { element as createElement, clamp, randomDomIdSuffix } from "../ui/dom.js";
import { cloneJson } from "../contracts/serialization.js";
import type { Annotation, Diagnostic, ObservationFrame } from "../contracts/providers.js";
import type { JsonObject } from "../contracts/json.js";
import type { CustomPanelSnapshot } from "../panels/types.js";
import { CUSTOM_PANEL_CSS } from "../panels/styles.js";
import { PANEL_CSS_PROPERTY } from "../panels/dom-hooks.js";
import { WorkbenchObservations } from "./observations.js";
import { GRAPH_CONNECTION_STYLE, type GraphViewSnapshot, type GraphViewport } from "../graph/types.js";
import { INSPECTOR_CSS } from "../inspector/styles.js";
import {
  buildReorderedPanelKeys,
  remapDockSpansToPanelOrder,
  resolvePanelDockLayout,
  type PanelDockLayout,
} from "./layout/panel-docking.js";
import type { Rect } from "./layout/panel-layout-placement.js";
import {
  DOCK_PLACEMENT,
  DOCK_SIDES,
  PANEL_GEOMETRY_FIELD,
  isDockSide,
  type DockEdge,
  type DockPlacement,
} from "./layout/types.js";
import { createKeyboardShortcutHandler } from "./keyboard-shortcuts.js";
import { restoreWorkbenchPreferences } from "./preferences.js";
import { initialPanel, initialUi, restoreUi, saveUi, type MutableUiState } from "./storage.js";
import { PanelContentRegistry } from "./panel-content.js";
import { BuiltinPanelFactories } from "./panel-factories.js";
import { CommandRegistry } from "../ui/commands.js";
import { registerWorkbenchCommands, TOOLBAR_COMMANDS } from "./command-bindings.js";
import {
  PREFERENCE_CONTROL,
  TOOLBAR_COLLAPSE_LABEL,
  TOOLBAR_START_SLOT,
  WORKBENCH_ACTION,
  WORKBENCH_ATTRIBUTE,
  WORKBENCH_CLASS,
  WORKBENCH_CSS_PROPERTY,
  type WorkbenchAction,
} from "./dom-hooks.js";
import { WORKBENCH_CSS } from "./styles.js";
import { WORKBENCH_EVENT } from "./types.js";
import type {
  Workbench,
  WorkbenchOptions,
  WorkbenchPreferences,
  WorkbenchUiSnapshot,
  WorkbenchGraph,
  WorkbenchEventMap,
} from "./types.js";

const COMPACT_WORKBENCH_MAX_WIDTH = 860;
const PANEL_FALLBACK_SIZE = { width: 280, height: 240 } as const;
const FLOATING_PANEL_CASCADE = { inset: 24, step: 24 } as const;
const TOOLBAR_MENU_BOUNDS = { horizontalInset: 8, bottomInset: 12, minimumHeight: 80 } as const;
const WORKBENCH_ID_PREFIX = "flowgraph-";
const PANEL_ID_AFFIX = "-panel-";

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
  private readonly connectionStyle: HTMLSelectElement;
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
  private readonly docking: DockingGesture;
  private get gesture() {
    return this.docking.gesture;
  }

  private geometry: PanelDockLayout = { graphRect: { left: 0, top: 0, width: 0, height: 0 }, panels: [] };
  private readonly content: PanelContentRegistry;
  private readonly builtins: BuiltinPanelFactories;
  private readonly services: EditorServices;
  readonly commands: CommandRegistry<Workbench> = new CommandRegistry<Workbench>(() => this);
  private readonly events = new Map<keyof WorkbenchEventMap, Set<(value: never) => void>>();
  private readonly eventSubscriptions = new Set<() => void>();
  private pendingModelUpdate = false;
  private schemaUpdate = false;
  private annotations: readonly Annotation[] = Object.freeze([]);
  private diagnostics: readonly Diagnostic[] = Object.freeze([]);
  private readonly observationStatus: HTMLElement;
  private observations: WorkbenchObservations | null = null;
  private panelObservations: Readonly<Record<string, JsonObject>> = {};

  constructor(container: HTMLElement, options: WorkbenchOptions) {
    this.document = container.ownerDocument;
    if (!this.document.defaultView) {
      throw new TypeError("A workbench needs a browser document.");
    }

    this.window = this.document.defaultView as Window & typeof globalThis;
    this.options = { ...options };
    this.model = new DocumentModel(options.schema, options.document, options.documentOptions);
    this.services = new EditorServices(this.options);
    this.builtins = this.createBuiltinFactories();
    this.content = new PanelContentRegistry([...(options.panelRenderers ?? []), ...this.builtins.factories()]);
    this.ui = this.createInitialUi(options);
    restoreUi(this.ui, options);
    this.listeners = new this.window.AbortController();
    this.prefix = `${WORKBENCH_ID_PREFIX}${this.window.crypto?.randomUUID?.() ?? randomDomIdSuffix()}`;

    this.root = this.element(HTML_TAG.div, WORKBENCH_CLASS.root);
    this.configureRoot();
    this.shadow = this.root.attachShadow({ mode: "open" });
    const style = this.element(HTML_TAG.style);
    style.textContent = WORKBENCH_CSS + INSPECTOR_CSS + CUSTOM_PANEL_CSS;
    this.frame = this.element(HTML_TAG.div, WORKBENCH_CLASS.frame);
    ({
      toolbar: this.toolbar,
      toolbarControls: this.toolbarControls,
      undoButton: this.undoButton,
      redoButton: this.redoButton,
      toggles: this.toggles,
      snap: this.snap,
      grid: this.grid,
      connectionStyle: this.connectionStyle,
      timelineRows: this.timelineRows,
      motion: this.motion,
      observationStatus: this.observationStatus,
    } = createWorkbenchToolbar(this.document));
    this.workspace = this.element(HTML_TAG.div, WORKBENCH_CLASS.workspace);
    this.compass = this.element(HTML_TAG.div, WORKBENCH_CLASS.compass);
    this.compass.hidden = true;
    this.populateCompass();
    this.preview = this.element(HTML_TAG.div, WORKBENCH_CLASS.dockPreview);
    this.preview.setAttribute(WORKBENCH_ATTRIBUTE.dockPreview, "");
    this.preview.hidden = true;
    this.frame.append(this.toolbar, this.workspace, this.preview, this.compass);
    this.shadow.append(style, this.frame);
    this.docking = this.createDockingGesture();
    this.mount(container, options);
  }

  private createInitialUi(options: WorkbenchOptions): MutableUiState {
    const schema = this.model.snapshot.schema;
    this.checkDefinitions(schema.panels);
    return initialUi(schema.panels, options.preferences);
  }

  private configureRoot(): void {
    this.root.setAttribute(WORKBENCH_ATTRIBUTE.root, "");
    this.root.tabIndex = TAB_INDEX.programmaticOnly;
    this.root.setAttribute(ARIA_ATTRIBUTE.label, "Graph editor");
  }

  private createBuiltinFactories(): BuiltinPanelFactories {
    return new BuiltinPanelFactories({
      services: this.services,
      options: this.options,
      preferences: () => this.ui.preferences,
      navigationBody: () =>
        [...this.panels.values()].find(
          (panel) => panel.definition.kind === PANEL_KIND.builtin && panel.definition.role === PANEL_ROLE.navigation,
        )?.body,
      graphChanged: () => this.scheduleModelUpdate(false),
      viewportChanged: (viewport) => this.emit(WORKBENCH_EVENT.viewport, viewport),
    });
  }

  private createDockingGesture(): DockingGesture {
    return new DockingGesture({
      root: this.root,
      compass: this.compass,
      preview: this.preview,
      toolbarHeight: () => this.toolbar.offsetHeight,
      ui: () => this.ui,
      geometry: () => this.geometry,
      snapshot: () => this.uiSnapshot,
      disposed: () => this.disposed,
      groupLeader: (id) => this.groupLeader(id),
      isCentral: (id) => this.isCentral(id),
      renderLayout: () => this.renderLayout(),
      changed: () => this.changed(),
      dockPanel: (id, side, relativeTo, placement) => this.dockPanel(id, side, relativeTo, placement),
    });
  }

  private populateCompass(): void {
    const symbols = { top: "↑", left: "←", right: "→", bottom: "↓" };
    for (const dock of DOCK_SIDES) {
      const target = this.element(HTML_TAG.div, WORKBENCH_CLASS.dockTarget);
      target.setAttribute(WORKBENCH_ATTRIBUTE.dock, dock);
      target.setAttribute(WORKBENCH_ATTRIBUTE.dockSide, dock);
      target.textContent = symbols[dock];
      this.compass.append(target);
    }
  }

  private mount(container: HTMLElement, options: WorkbenchOptions): void {
    const toolbarSource = options.toolbarStart
      ? {
          element: options.toolbarStart,
          parent: options.toolbarStart.parentNode,
          next: options.toolbarStart.nextSibling,
          slot: options.toolbarStart.getAttribute(SLOT_ATTRIBUTE),
        }
      : null;

    try {
      container.append(this.root);
      this.commands.subscribe(() => this.scheduleLayout(), this.listeners.signal);
      registerWorkbenchCommands(this.commands);
      this.bind();
      this.refresh();
      this.model.subscribe((change) => {
        this.scheduleModelUpdate(change.schemaChanged);
        this.emit(WORKBENCH_EVENT.change, change);
      }, this.listeners.signal);
      this.observeLayout(container);

      if (toolbarSource) {
        toolbarSource.element.slot = TOOLBAR_START_SLOT;
        this.root.append(toolbarSource.element);
      }
    } catch (error) {
      this.dispose();
      if (toolbarSource) {
        if (toolbarSource.parent) {
          toolbarSource.parent.insertBefore(
            toolbarSource.element,
            toolbarSource.next?.parentNode === toolbarSource.parent ? toolbarSource.next : null,
          );
        } else {
          toolbarSource.element.remove();
        }

        if (toolbarSource.slot === null) {
          toolbarSource.element.removeAttribute(SLOT_ATTRIBUTE);
        } else {
          toolbarSource.element.setAttribute(SLOT_ATTRIBUTE, toolbarSource.slot);
        }
      }

      throw error;
    }
  }

  private observeLayout(container: HTMLElement): void {
    if (typeof this.window.ResizeObserver === "function") {
      this.observer = new this.window.ResizeObserver(() => this.scheduleLayout());
      this.observer.observe(container);
      this.observer.observe(this.toolbar);
    }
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
    return this.builtins.graph?.snapshot ?? null;
  }

  get graph(): WorkbenchGraph | null {
    const graph = this.builtins.graph;
    if (!graph) {
      return null;
    }

    return {
      get snapshot() {
        return graph.snapshot;
      },
      fit: (selected) => graph.fit(selected),
      addNode: (type) => {
        if (type) {
          graph.createNode(type);
        } else {
          graph.addNode();
        }
      },
      copy: () => graph.copySelection(),
      paste: () => graph.pasteSelection(),
      toggleMark: () => graph.toggleMark(),
      clearMarks: () => graph.clearMarks(),
      layout: () => graph.layoutGraph(),
      clearRecentAdditions: () => {
        graph.clearRecentAdditions();
        this.syncContent();
      },
      setViewport: (viewport) => graph.setViewport(viewport),
      execute: (action) => graph.execute(action),
      canExecute: (action) => graph.canExecute(action),
    };
  }

  on<K extends keyof WorkbenchEventMap>(
    event: K,
    listener: (value: WorkbenchEventMap[K]) => void,
    signal?: AbortSignal,
  ): () => void {
    if (this.disposed || signal?.aborted) {
      return () => undefined;
    }

    let listeners = this.events.get(event);
    if (!listeners) {
      listeners = new Set();
      this.events.set(event, listeners);
    }

    const entry = ((value: WorkbenchEventMap[K]) => listener(value)) as (value: never) => void;
    listeners.add(entry);
    const remove = () => {
      listeners!.delete(entry);
      this.eventSubscriptions.delete(remove);
      signal?.removeEventListener(RUNTIME_EVENT.abort, remove);
    };
    this.eventSubscriptions.add(remove);
    signal?.addEventListener(RUNTIME_EVENT.abort, remove, { once: true });

    return remove;
  }

  private emit<K extends keyof WorkbenchEventMap>(event: K, value: WorkbenchEventMap[K]): void {
    for (const listener of [...(this.events.get(event) ?? [])]) {
      if (this.disposed || !this.events.get(event)?.has(listener)) {
        continue;
      }

      try {
        listener(value as never);
      } catch (error) {
        this.window.reportError?.(error);
      }
    }
  }

  private scheduleModelUpdate(schemaChanged: boolean): void {
    if (this.disposed) {
      return;
    }

    this.schemaUpdate ||= schemaChanged;
    if (this.pendingModelUpdate) {
      return;
    }

    this.pendingModelUpdate = true;
    this.window.queueMicrotask(() => {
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
        this.syncObservations();
        this.scheduleLayout();
      }

      this.commands.invalidate();
    });
  }

  refresh(): void {
    this.checkActive();
    const definitions = this.model.snapshot.schema.panels;
    this.checkDefinitions(definitions);
    const ids = new Set(definitions.map((panel) => panel.id));
    if (this.gesture) {
      this.docking.cancelGesture();
    }

    this.removeObsoletePanels(ids);
    for (const definition of definitions) {
      if (!this.ui.panels.has(definition.id)) {
        this.ui.panels.set(definition.id, initialPanel(definition));
        this.ui.panelOrder.push(definition.id);
      }

      let elements = this.panels.get(definition.id);
      if (elements && this.panelContentKind(elements.definition) !== this.panelContentKind(definition)) {
        this.retirePanelContents(definition.id);
      }

      if (!elements) {
        const section = createPanelShell(this.document, definition, `${this.prefix}${PANEL_ID_AFFIX}${++this.nextPanelId}`);
        elements = section;
        this.panels.set(definition.id, elements);
        this.workspace.append(elements.element);
      } else {
        elements = { ...elements, definition };
        this.panels.set(definition.id, elements);
      }

      elements.header.querySelector(HTML_TAG.h2)!.textContent = definition.tabGroup?.title ?? definition.title;
      elements.header
        .querySelector(`[${WORKBENCH_ATTRIBUTE.action}=${WORKBENCH_ACTION.hidePanel}]`)!
        .setAttribute(ARIA_ATTRIBUTE.label, `Hide ${definition.title}`);
      const role = definition.kind === PANEL_KIND.builtin ? definition.role : PANEL_KIND.custom;
      elements.element.setAttribute(WORKBENCH_ATTRIBUTE.panelRole, role);
      elements.element.setAttribute(ARIA_ATTRIBUTE.label, definition.title);
    }

    this.synchronizeGroups();
    this.syncContent();
    this.builtins.graph?.refresh();
    this.syncObservations();
    this.renderToggles();
    this.renderLayout();
  }

  private removeObsoletePanels(ids: ReadonlySet<string>): void {
    for (const [id, elements] of this.panels) {
      if (!ids.has(id)) {
        this.retirePanelContents(id);
        elements.element.remove();
        this.panels.delete(id);
        this.ui.panels.delete(id);
      }
    }

    this.ui.panelOrder = this.ui.panelOrder.filter((id) => ids.has(id));
  }

  panelBody(id: string): HTMLElement {
    this.checkActive();
    return this.panel(id).body;
  }

  panelSnapshot(id: string): CustomPanelSnapshot | null {
    this.checkActive();
    this.panel(id);
    return this.builtins.snapshot(id);
  }

  setAnnotations(annotations: readonly Annotation[]): void {
    this.checkActive();

    this.annotations = shareFrozen(cloneJson(annotations));
    this.syncContent();
  }

  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.checkActive();

    this.diagnostics = shareFrozen(cloneJson(diagnostics));
    this.syncContent();
  }

  fitGraph(selectionOnly = false): void {
    this.checkActive();
    this.builtins.graph?.fit(selectionOnly);
  }

  addNode(type?: string): void {
    this.checkActive();

    if (type) {
      this.builtins.graph?.createNode(type);
    } else {
      this.builtins.graph?.addNode();
    }
  }

  copySelection(): void {
    this.checkActive();
    this.builtins.graph?.copySelection();
  }

  pasteSelection(): void {
    this.checkActive();
    this.builtins.graph?.pasteSelection();
  }

  toggleMark(): void {
    this.checkActive();
    this.builtins.graph?.toggleMark();
  }

  clearMarks(): void {
    this.checkActive();
    this.builtins.graph?.clearMarks();
  }

  layoutGraph(): void {
    this.checkActive();
    this.builtins.graph?.layoutGraph();
  }

  clearRecentAdditions(): void {
    this.checkActive();
    this.builtins.graph?.clearRecentAdditions();
    this.syncContent();
  }

  setGraphViewport(viewport: GraphViewport): void {
    this.checkActive();
    this.builtins.graph?.setViewport(viewport);
  }

  setPanelVisible(id: string, visible: boolean): void {
    this.checkActive();
    this.panel(id);
    if (typeof visible !== "boolean") {
      throw new TypeError("Panel visibility must be boolean.");
    }

    if (this.gesture) {
      this.docking.cancelGesture();
    }

    const group = this.panel(id).definition.tabGroup;
    if (group && visible) {
      this.setActiveTab(group.id, id);
    }

    for (const member of this.groupMembers(id)) {
      this.ui.panels.get(member.definition.id)!.visible = visible;
    }

    this.changed();
  }

  dockPanel(id: string, side: DockSide, relativeTo?: string, placement: DockPlacement = DOCK_PLACEMENT.after): void {
    this.checkActive();
    this.panel(id);
    id = this.groupLeader(id);
    if (relativeTo !== undefined) {
      relativeTo = this.groupLeader(relativeTo);
    }

    this.checkDockPlacement(id, side, relativeTo, placement);
    if (this.gesture) {
      this.docking.cancelGesture();
    }

    const layout = this.ui.panels.get(id)!.layout;
    const priorSide = layout.dockTo;
    const sameStrip = relativeTo !== undefined && priorSide === side;
    const sourceOrder = [...this.ui.panelOrder];
    const sourceSpans = Object.fromEntries(
      this.geometry.panels
        .filter((panel) => panel.dockTo === side)
        .map((panel) => {
          const dimension = side === DOCK_SIDE.left || side === DOCK_SIDE.right
            ? PANEL_GEOMETRY_FIELD.height
            : PANEL_GEOMETRY_FIELD.width;
          return [panel.panelKey, panel.rect[dimension]];
        }),
    );

    layout.dockTo = side === DOCK_SIDE.floating ? null : side;
    layout.preferredDockTo = layout.dockTo;
    layout.autoPosition = false;

    if (relativeTo && relativeTo !== id) {
      this.ui.panelOrder = buildReorderedPanelKeys(this.ui.panelOrder, id, relativeTo, placement);
      if (sameStrip) {
        const spans = remapDockSpansToPanelOrder(sourceOrder, this.ui.panelOrder, sourceSpans);
        for (const [key, span] of Object.entries(spans)) {
          this.ui.panels.get(key)!.layout.dockSpan = span!;
        }
      }
    }

    if (!sameStrip) {
      this.clearSpans(priorSide, layout.dockTo);
    }

    this.changed();
  }

  private checkDockPlacement(
    id: string,
    side: DockSide,
    relativeTo: string | undefined,
    placement: DockPlacement,
  ): void {
    if (side !== DOCK_SIDE.floating && !isDockSide(side)) {
      throw new TypeError("Unknown docking side.");
    }

    if (placement !== DOCK_PLACEMENT.before && placement !== DOCK_PLACEMENT.after) {
      throw new TypeError("Unknown panel placement.");
    }

    if (relativeTo !== undefined) {
      this.panel(relativeTo);
      if (relativeTo !== id && (side === DOCK_SIDE.floating || this.ui.panels.get(relativeTo)!.layout.dockTo !== side)) {
        throw new TypeError("Relative panel must occupy the destination edge.");
      }
    }
  }

  resetLayout(): void {
    this.checkActive();
    this.docking.cancelGesture();

    const definitions = this.model.snapshot.schema.panels;
    this.ui.panelOrder = definitions.map((panel) => panel.id);
    for (const definition of definitions) {
      this.ui.panels.get(definition.id)!.layout = initialPanel(definition).layout;
    }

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
    this.observations?.dispose();
    this.observations = null;
    this.content.dispose();
    this.commands.dispose();

    for (const remove of [...this.eventSubscriptions]) {
      remove();
    }

    this.events.clear();

    this.docking.dispose();
    this.listeners.abort();
    this.observer?.disconnect();
    this.observer = null;

    if (this.pendingFrame) {
      this.window.cancelAnimationFrame(this.pendingFrame);
    }

    this.pendingFrame = 0;

    this.root.remove();
    this.panels.clear();
  }

  private bind(): void {
    const signal = this.listeners.signal;
    this.shadow.addEventListener(DOM_EVENT.click, (event) => this.handleClick(event), { signal });
    this.shadow.addEventListener(DOM_EVENT.change, (event) => this.handleChange(event), { signal });
    this.shadow.addEventListener(
      DOM_EVENT.toggle,
      (event) => {
        const menu = event.target as HTMLDetailsElement;
        if (menu.tagName !== HTML_TAG_NAME.details || !menu.closest(`.${WORKBENCH_CLASS.toolbar}`)) {
          return;
        }

        if (menu.open) {
          for (const other of this.toolbar.querySelectorAll(HTML_TAG.details)) {
            if (other !== menu) {
              other.open = false;
            }
          }
        }

        this.positionMenus();
      },
      { capture: true, signal },
    );
    this.shadow.addEventListener(DOM_EVENT.pointerDown, (event) => this.docking.beginPointer(event as PointerEvent), {
      signal,
    });

    this.bindDocumentEvents(signal);
    this.bindKeyboard(signal);

    this.window.addEventListener(DOM_EVENT.resize, () => this.scheduleLayout(), { signal });
    this.window.visualViewport?.addEventListener(DOM_EVENT.resize, () => this.scheduleLayout(), { signal });
  }

  private bindDocumentEvents(signal: AbortSignal): void {
    this.document.addEventListener(DOM_EVENT.pointerMove, (event) => this.docking.movePointer(event), { signal });
    this.document.addEventListener(DOM_EVENT.pointerUp, (event) => this.docking.endPointer(event), { signal });
    this.document.addEventListener(
      DOM_EVENT.pointerCancel,
      (event) => {
        if (this.gesture?.pointerId === event.pointerId) {
          this.docking.cancelGesture();
        }
      },
      { signal },
    );

    this.document.addEventListener(
      DOM_EVENT.click,
      (event) => {
        if (!event.composedPath().includes(this.root)) {
          for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
            menu.open = false;
          }
        }
      },
      { signal },
    );
  }

  private bindKeyboard(signal: AbortSignal): void {
    const keyboard = createKeyboardShortcutHandler([
      {
        key: KEYBOARD_KEY.escape,
        allowInTextInput: true,
        when: () => this.gesture !== null || [...this.toolbar.querySelectorAll(HTML_TAG.details)].some((menu) => menu.open),
        execute: () => {
          this.docking.cancelGesture();
          for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
            menu.open = false;
          }
        },
      },
    ]);

    this.root.addEventListener(
      DOM_EVENT.keydown,
      (event) => {
        if (!keyboard(event)) {
          this.commands.handleKey(event);
        }
      },
      { signal },
    );
  }

  private handleClick(event: Event): void {
    const target = event.composedPath()[0] as Element;
    if (!target.closest?.(HTML_TAG.details)) {
      for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
        menu.open = false;
      }
    }

    const button = target.closest?.(HTML_TAG.button);
    if (!button) {
      return;
    }

    const action = button.getAttribute(WORKBENCH_ATTRIBUTE.action);
    const command = action ? TOOLBAR_COMMANDS[action] : undefined;
    if (action === WORKBENCH_ACTION.hidePanel) {
      const panel = button.closest<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.panelId}]`)!;
      this.setPanelVisible(panel.getAttribute(WORKBENCH_ATTRIBUTE.panelId)!, false);
    } else if (action === WORKBENCH_ACTION.togglePanel) {
      const id = button.getAttribute(WORKBENCH_ATTRIBUTE.panelToggle)!;
      this.setPanelVisible(this.activePanel(id), !this.ui.panels.get(id)!.visible);
    } else if (action === WORKBENCH_ACTION.activateTab) {
      const id = button.getAttribute(WORKBENCH_ATTRIBUTE.panelTab)!;
      this.setPanelVisible(id, true);
    } else if (command) {
      this.commands.execute(command);
    } else if (action === WORKBENCH_ACTION.restoreVisibility) {
      for (const panel of this.panels.values()) {
        this.ui.panels.get(panel.definition.id)!.visible = panel.definition.visible !== false;
      }

      this.changed();
    } else if (action === WORKBENCH_ACTION.collapseToolbar) {
      this.ui.toolbarCollapsed = !this.ui.toolbarCollapsed;
      if (this.ui.toolbarCollapsed) {
        for (const menu of this.toolbar.querySelectorAll(HTML_TAG.details)) {
          menu.open = false;
        }
      }

      this.changed();
    }
  }

  private handleChange(event: Event): void {
    const control = event.composedPath()[0] as HTMLInputElement;
    const preference = control.getAttribute?.(WORKBENCH_ATTRIBUTE.preference);

    if (preference === PREFERENCE_CONTROL.snapGrid) {
      this.setPreferences({ snapNodesToGrid: this.snap.checked });
    }

    if (preference === PREFERENCE_CONTROL.gridSize) {
      this.setPreferences({ graphGridSize: Number(this.grid.value) });
    }

    if (preference === PREFERENCE_CONTROL.connectionStyle) {
      this.setPreferences({ connectionStyle: this.connectionStyle.value as WorkbenchPreferences["connectionStyle"] });
    }

    if (preference === PREFERENCE_CONTROL.reduceMotion) {
      this.setPreferences({ reduceMotion: this.motion.checked });
    }

    if (preference === PREFERENCE_CONTROL.listRows) {
      this.setPreferences({ listVisibleRows: Number(this.timelineRows.value) });
    }
  }

  private renderToggles(): void {
    this.toggles.replaceChildren();
    const shown = new Set<string>();
    for (const definition of this.model.snapshot.schema.panels) {
      const id = this.groupLeader(definition.id);
      if (this.isCentral(id) || shown.has(id)) {
        continue;
      }

      shown.add(id);
      const panel = this.panel(id);
      const toggle = this.button(panel.definition.tabGroup?.title ?? panel.definition.title, WORKBENCH_ACTION.togglePanel);
      toggle.setAttribute(WORKBENCH_ATTRIBUTE.panelToggle, id);
      this.toggles.append(toggle);
    }
  }

  private renderLayout(): void {
    if (this.disposed) {
      return;
    }

    const width = this.root.clientWidth,
      height = this.root.clientHeight;
    const wasCompact = this.ui.compact;
    this.ui.compact = width <= COMPACT_WORKBENCH_MAX_WIDTH;
    if (wasCompact !== this.ui.compact && this.gesture) {
      this.docking.cancelGesture();
    }

    this.frame.classList.toggle(WORKBENCH_CLASS.compact, this.ui.compact);
    this.frame.classList.toggle(WORKBENCH_CLASS.reduceMotion, this.ui.preferences.reduceMotion);
    this.synchronizeGroups();
    this.updateToolbarLayout(width);

    const clearance = this.toolbar.offsetHeight;
    const docked = this.ui.panelOrder.flatMap((id) => {
      if (this.groupLeader(id) !== id) {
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
    this.geometry = resolvePanelDockLayout({ width, height }, clearance, docked);
    this.layoutPanels(width, height, clearance);

    this.updateToggleVisibility();
    this.positionMenus();
    this.content.layout();
  }

  private updateToggleVisibility(): void {
    for (const toggle of this.toggles.querySelectorAll<HTMLButtonElement>(HTML_TAG.button)) {
      const id = toggle.getAttribute(WORKBENCH_ATTRIBUTE.panelToggle)!,
        visible = this.ui.panels.get(id)!.visible;
      toggle.setAttribute(ARIA_ATTRIBUTE.pressed, String(visible));
      const title = this.panel(id).definition.tabGroup?.title ?? this.panel(id).definition.title;
      toggle.textContent = `[${visible ? "x" : " "}] ${title}`;
    }
  }

  private updateToolbarLayout(width: number): void {
    this.root.style.setProperty(WORKBENCH_CSS_PROPERTY.gridSize, `${this.ui.preferences.graphGridSize}px`);
    this.root.style.setProperty(PANEL_CSS_PROPERTY.listRows, String(this.ui.preferences.listVisibleRows));
    this.root.style.setProperty(WORKBENCH_CSS_PROPERTY.legacyListRows, String(this.ui.preferences.listVisibleRows));
    this.root.style.setProperty(WORKBENCH_CSS_PROPERTY.workbenchWidth, `${width}px`);

    this.toolbarControls.hidden = this.ui.toolbarCollapsed;
    const collapse = this.toolbar.querySelector<HTMLButtonElement>(
      `[${WORKBENCH_ATTRIBUTE.action}=${WORKBENCH_ACTION.collapseToolbar}]`,
    )!;
    collapse.textContent = this.ui.toolbarCollapsed ? "+" : "−";
    collapse.setAttribute(ARIA_ATTRIBUTE.label, this.ui.toolbarCollapsed ? "Expand toolbar" : TOOLBAR_COLLAPSE_LABEL);
    collapse.setAttribute(ARIA_ATTRIBUTE.expanded, String(!this.ui.toolbarCollapsed));
    this.toolbar.classList.toggle(WORKBENCH_CLASS.toolbarCollapsed, this.ui.toolbarCollapsed);
    this.toolbar.querySelector<HTMLElement>(`.${WORKBENCH_CLASS.toolbarStart}`)!.hidden = this.ui.toolbarCollapsed;

    this.snap.checked = this.ui.preferences.snapNodesToGrid;
    this.grid.value = String(this.ui.preferences.graphGridSize);
    this.grid.disabled = !this.snap.checked;
    this.connectionStyle.value = this.ui.preferences.connectionStyle ?? GRAPH_CONNECTION_STYLE.curved;
    this.motion.checked = this.ui.preferences.reduceMotion;
    this.timelineRows.value = String(this.ui.preferences.executionTimelineRows);

    for (const button of this.toolbar.querySelectorAll<HTMLButtonElement>(`button[${WORKBENCH_ATTRIBUTE.action}]`)) {
      const id = TOOLBAR_COMMANDS[button.getAttribute(WORKBENCH_ATTRIBUTE.action)!];
      if (id) {
        button.disabled = !this.commands.enabled(id);
      }
    }
  }

  private layoutPanels(width: number, height: number, clearance: number): void {
    const central = this.ui.panelOrder.filter((id) => this.isCentral(id));
    const orderedPanels = [...central, ...this.ui.panelOrder.filter((id) => !central.includes(id))];

    for (let index = 0; index < orderedPanels.length; index++) {
      const id = orderedPanels[index];
      this.layoutPanel(id, index, width, height, clearance);
    }
  }

  private layoutPanel(id: string, index: number, width: number, height: number, clearance: number): void {
    const panel = this.panel(id),
      state = this.ui.panels.get(id)!;
    if (this.workspace.children[index] !== panel.element) {
      this.workspace.insertBefore(panel.element, this.workspace.children[index] ?? null);
    }

    panel.element.hidden = !state.visible || this.activePanel(id) !== id;
    panel.element.classList.toggle(WORKBENCH_CLASS.graphPanel, this.isCentral(id));
    panel.element.classList.toggle(WORKBENCH_CLASS.panel, !this.isCentral(id));
    panel.header.hidden = this.isCentral(id);
    panel.element.classList.toggle(WORKBENCH_CLASS.panelFloating, !state.layout.dockTo && !this.isCentral(id));
    panel.element.classList.toggle(WORKBENCH_CLASS.panelDragging, this.gesture?.id === id && this.gesture.moved);

    if (this.ui.compact) {
      return;
    }

    const resolved = this.geometry.panels.find((item) => item.panelKey === this.groupLeader(id))?.rect;
    if (this.isCentral(id)) {
      this.applyRect(panel.element, this.geometry.graphRect);
    } else if (resolved) {
      this.applyRect(panel.element, resolved);
    } else {
      const panelWidth = Math.min(state.layout.width ?? PANEL_FALLBACK_SIZE.width, Math.max(width, 0));
      const panelHeight = Math.min(state.layout.height ?? PANEL_FALLBACK_SIZE.height, Math.max(height - clearance, 0));
      if (state.layout.autoPosition) {
        const index = this.ui.panelOrder.indexOf(id);
        const { inset, step } = FLOATING_PANEL_CASCADE;
        const shift = index * step;
        state.layout.left = inset + shift;
        state.layout.top = clearance + inset + shift;
      }

      const rect = {
        left: clamp(state.layout.left, 0, Math.max(width - panelWidth, 0)),
        top: clamp(state.layout.top, clearance, Math.max(height - panelHeight, clearance)),
        width: panelWidth,
        height: panelHeight,
      };
      this.applyRect(panel.element, rect);
    }
  }

  private syncContent(): void {
    this.content.sync(
      [...this.panels.values()],
      (definition) => ({
        model: this.model,
        definition,
        preferences: Object.freeze({ ...this.ui.preferences }),
        annotations: this.annotations,
        diagnostics: this.diagnostics,
      }),
      (id) => this.ui.panels.get(id)!.visible && this.activePanel(id) === id,
    );

    for (const panel of this.panels.values()) {
      if (panel.definition.kind === PANEL_KIND.builtin && panel.definition.role === PANEL_ROLE.inspector) {
        panel.header.querySelector(HTML_TAG.h2)!.textContent =
          panel.body.querySelector(HTML_TAG.h3)?.textContent ?? panel.definition.title;
      }
    }
  }

  private panelContentKind(definition: PanelSchema): string {
    return definition.kind === PANEL_KIND.custom ? PANEL_KIND.custom : definition.role;
  }

  private retirePanelContents(id: string): void {
    this.content.retire(id);
  }

  private syncObservations(): void {
    if (!this.options.observations) {
      return;
    }

    if (!this.observations) {
      this.observations = new WorkbenchObservations(
        { subscribe: (id, publish, signal) => this.services.subscribeObservations(id, publish, signal) },
        (frame) => this.acceptObservation(frame),
        (error) => {
          if (!this.disposed) {
            this.observationStatus.textContent = `Observation unavailable: ${error}`;
            this.observationStatus.hidden = false;
          }
        },
      );
    }

    this.observations.sync(this.model.snapshot.document.id);
  }

  private acceptObservation(frame: ObservationFrame): void {
    if (this.disposed) {
      return;
    }

    this.annotations = shareFrozen(cloneJson(frame.annotations));
    this.panelObservations = cloneJson(frame.panels ?? {});
    this.builtins.setObservations(this.panelObservations);
    this.syncContent();

    this.observationStatus.textContent = "";
    this.observationStatus.hidden = true;
  }

  private isCentral(id: string): boolean {
    const panel = this.panel(id),
      layout = this.ui.panels.get(id)!.layout;
    return (
      panel.definition.kind === PANEL_KIND.builtin &&
      panel.definition.role === PANEL_ROLE.graph &&
      panel.definition.dock === undefined &&
      layout.autoPosition &&
      layout.dockTo === null
    );
  }

  private groupMembers(id: string): PanelElements[] {
    const panel = this.panel(id),
      group = panel.definition.tabGroup;
    return group
      ? this.ui.panelOrder
          .map((key) => this.panel(key))
          .filter((candidate) => candidate.definition.tabGroup?.id === group.id)
      : [panel];
  }

  private groupLeader(id: string): string {
    return this.groupMembers(id)[0]!.definition.id;
  }

  private activePanel(id: string): string {
    const group = this.panel(id).definition.tabGroup;
    if (!group) {
      return id;
    }

    const members = this.groupMembers(id),
      active = Object.hasOwn(this.ui.activeTabs, group.id) ? this.ui.activeTabs[group.id] : undefined;
    return members.find((member) => member.definition.id === active)?.definition.id ?? members[0]!.definition.id;
  }

  private setActiveTab(group: string, id: string): void {
    Object.defineProperty(this.ui.activeTabs, group, {
      value: id,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  private synchronizeGroups(): void {
    for (const [id, panel] of this.panels) {
      const group = panel.definition.tabGroup;
      if (!group) {
        panel.header.querySelector(`.${WORKBENCH_CLASS.panelTabs}`)?.remove();
        continue;
      }

      const members = this.groupMembers(id),
        leader = this.ui.panels.get(members[0]!.definition.id)!;
      if (id !== members[0]!.definition.id) {
        const state = this.ui.panels.get(id)!;
        state.layout = { ...leader.layout };
        state.visible = leader.visible;
      }

      const active = this.activePanel(id);
      this.setActiveTab(group.id, active);
      const tabs = this.ensureGroupTabs(panel, group.title, members);
      for (const tab of tabs.querySelectorAll<HTMLButtonElement>(HTML_TAG.button)) {
        const selected = tab.getAttribute(WORKBENCH_ATTRIBUTE.panelTab) === active;
        tab.setAttribute(ARIA_ATTRIBUTE.selected, String(selected));
        tab.tabIndex = selected ? TAB_INDEX.inOrder : TAB_INDEX.programmaticOnly;
      }
    }
  }

  private ensureGroupTabs(
    panel: PanelElements,
    title: string,
    members: ReturnType<MountedWorkbench["groupMembers"]>,
  ): HTMLElement {
    let tabs = panel.header.querySelector<HTMLElement>(`.${WORKBENCH_CLASS.panelTabs}`);
    const key = JSON.stringify(members.map((member) => [member.definition.id, member.definition.title]));
    if (!tabs || tabs.getAttribute(WORKBENCH_ATTRIBUTE.tabMembers) !== key) {
      tabs?.remove();
      tabs = this.element(HTML_TAG.div, WORKBENCH_CLASS.panelTabs);
      tabs.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tablist);
      tabs.setAttribute(ARIA_ATTRIBUTE.label, title);
      tabs.setAttribute(WORKBENCH_ATTRIBUTE.tabMembers, key);
      for (const member of members) {
        const tab = this.button(member.definition.title, WORKBENCH_ACTION.activateTab);
        tab.setAttribute(WORKBENCH_ATTRIBUTE.panelTab, member.definition.id);
        tab.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tab);
        tab.addEventListener(DOM_EVENT.keydown, (event) => this.handleTabKey(event, members, member));
        tabs.append(tab);
      }

      panel.header.insertBefore(tabs, panel.header.querySelector(HTML_TAG.button));
    }

    return tabs;
  }

  private handleTabKey(
    event: KeyboardEvent,
    members: ReturnType<MountedWorkbench["groupMembers"]>,
    member: PanelElements,
  ): void {
    if (!TAB_NAVIGATION_KEYS.includes(event.key)) {
      return;
    }

    event.preventDefault();
    const index = members.findIndex((candidate) => candidate.definition.id === member.definition.id);
    const next =
      event.key === KEYBOARD_KEY.home
        ? 0
        : event.key === KEYBOARD_KEY.end
          ? members.length - 1
          : (index + (event.key === KEYBOARD_KEY.arrowLeft ? -1 : 1) + members.length) % members.length;

    this.setPanelVisible(members[next]!.definition.id, true);
    this.panel(members[next]!.definition.id)
      .header.querySelector<HTMLElement>(
        `[${WORKBENCH_ATTRIBUTE.panelTab}="${CSS.escape(members[next]!.definition.id)}"]`,
      )
      ?.focus();
  }

  private clearSpans(...sides: (DockEdge | null)[]): void {
    for (const panel of this.ui.panels.values()) {
      if (sides.includes(panel.layout.dockTo)) {
        panel.layout.dockSpan = null;
      }
    }
  }

  private changed(): void {
    this.synchronizeGroups();
    this.syncContent();
    this.renderLayout();

    saveUi(this.ui, this.options);
    this.emit(WORKBENCH_EVENT.ui, this.uiSnapshot);
    this.commands.invalidate();
  }

  private scheduleLayout(): void {
    if (this.disposed || this.pendingFrame) {
      return;
    }

    this.pendingFrame = this.window.requestAnimationFrame(() => {
      this.pendingFrame = 0;
      if (!this.disposed) {
        this.renderLayout();
      }
    });
  }

  private checkActive(): void {
    if (this.disposed) {
      throw new Error("This workbench has been disposed.");
    }
  }

  private panel(id: string): PanelElements {
    const panel = this.panels.get(id);
    if (!panel) {
      throw new TypeError("Unknown panel ID.");
    }

    return panel;
  }

  private checkDefinitions(definitions: readonly PanelSchema[]): void {
    const ids = new Set<string>();
    let graphCount = 0;
    for (const panel of definitions) {
      if (!panel.id || typeof panel.id !== "string" || ids.has(panel.id)) {
        throw new TypeError("Panel IDs must be nonempty and unique.");
      }

      ids.add(panel.id);
      if (panel.tabGroup && (!panel.tabGroup.id || !panel.tabGroup.title)) {
        throw new TypeError("Tab groups need nonempty identities and titles.");
      }

      if (panel.kind === PANEL_KIND.builtin && panel.role === PANEL_ROLE.graph) {
        graphCount++;
      }
    }

    if (graphCount > 1) {
      throw new TypeError("A workbench supports at most one graph panel.");
    }
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
    return createElement(this.document, tag, className);
  }

  private button(text: string, action: WorkbenchAction): HTMLButtonElement {
    const button = this.element(HTML_TAG.button);
    button.type = INPUT_TYPE.button;
    button.textContent = text;
    button.setAttribute(WORKBENCH_ATTRIBUTE.action, action);
    return button;
  }

  private applyRect(element: HTMLElement, rect: Rect): void {
    element.style.left = `${rect.left}px`;
    element.style.top = `${rect.top}px`;
    element.style.width = `${rect.width}px`;
    element.style.height = `${rect.height}px`;
  }

  private positionMenus(): void {
    const rootRect = this.root.getBoundingClientRect();
    for (const details of this.toolbar.querySelectorAll(HTML_TAG.details)) {
      if (!details.open) {
        continue;
      }

      const menu = details.querySelector<HTMLElement>(`.${WORKBENCH_CLASS.menu}`)!,
        rect = details.getBoundingClientRect();
      const { horizontalInset, bottomInset, minimumHeight } = TOOLBAR_MENU_BOUNDS;
      const anchorLeft = rect.left - rootRect.left;
      const maximumLeft = Math.max(this.root.clientWidth - menu.offsetWidth - horizontalInset, horizontalInset);
      const left = clamp(anchorLeft, horizontalInset, maximumLeft) - anchorLeft;

      menu.style.left = `${left}px`;
      menu.style.right = CSS_VALUE.auto;
      const maximumHeight = Math.max(this.root.clientHeight - this.toolbar.offsetHeight - bottomInset, minimumHeight);
      menu.style.maxHeight = `${maximumHeight}px`;
      menu.style.overflow = CSS_VALUE.auto;
    }
  }
}
