import type { Point, Annotation, Diagnostic } from "../../contracts/index.js";
import { GraphAuthoring, type DocumentModel, type DocumentSnapshot, type GraphBlockOwner } from "../../application/index.js";
import { CommandRegistry } from "../ui/commands.js";
import type { KeyValueStorage } from "../ui/dom.js";
import { GraphCatalogMenus } from "./interactions/catalog-menus.js";
import { registerGraphCommands } from "./interactions/command-bindings.js";
import { GraphDocumentActions } from "./interactions/document-actions.js";
import { GraphInputBindings } from "./interactions/input-bindings.js";
import { GraphLinkActions } from "./interactions/link-actions.js";
import { resolveGraphNavigation } from "./interactions/navigation-options.js";
import { GraphPointerInteraction } from "./interactions/pointer-interaction.js";
import { RecentDefinitions } from "./interactions/recent-definitions.js";
import { checkedViewport, GraphInteractionView } from "./interactions/view.js";
import { GraphWorkspace } from "./interactions/workspace.js";
import { GraphRenderer } from "./rendering/graph-renderer.js";
import {
  INITIAL_GRAPH_VIEWPORT,
  type GraphConnectionStyle,
  type GraphNavigationOptions,
  type GraphViewport,
  type GraphViewSnapshot,
} from "./types.js";

/** Graph display preferences, independent of workbench composition. */
export interface GraphViewOptions {
  readonly snapNodesToGrid: boolean;
  readonly graphGridSize: number;
  /** Route presentation for this workspace; omitted values use curved connections. */
  readonly connectionStyle?: GraphConnectionStyle;
}

/** Focused dependencies of one graph view; storage contains only recent definition keys. */
export interface GraphControllerOptions {
  readonly getPreferences: () => GraphViewOptions;
  /** Authoring commands for the supplied document model. */
  readonly authoring?: GraphAuthoring;
  readonly onChange?: () => void;
  readonly storage?: KeyValueStorage;
  readonly storageKey?: string;
  /** Optional owned region for graph navigation controls outside the canvas. */
  readonly toolbar?: HTMLElement;
  /** Initial canvas transform; mounting never fits or moves an existing document. */
  readonly viewport?: GraphViewport;
  /** Canvas scale, fitting and retention overrides for this instance. */
  readonly navigation?: GraphNavigationOptions;
  /** Receives detached transforms only when navigation changes the owned viewport. */
  readonly onViewportChange?: (viewport: GraphViewport) => void;
}

/** Owns graph gestures and commands while all authored changes use DocumentModel transactions. */
export class GraphController {
  private readonly workspace: GraphWorkspace;
  private readonly listeners: AbortController;
  private readonly renderer: GraphRenderer;
  private readonly edits: GraphDocumentActions;
  private readonly view: GraphInteractionView;
  private readonly catalog: GraphCatalogMenus;
  private readonly pointer: GraphPointerInteraction;
  private readonly commands = new CommandRegistry<GraphController>(() => this);
  private pendingModelUpdate = false;
  private disposed = false;

  /** Creates scoped controls and event handlers beneath an owned graph content region. */
  constructor(
    container: HTMLElement,
    private readonly model: DocumentModel,
    options: GraphControllerOptions,
  ) {
    const document = container.ownerDocument;
    if (!document.defaultView) {
      throw new TypeError("A graph view needs a browser document.");
    }

    const window = document.defaultView;
    this.listeners = new window.AbortController();
    const viewport = options.viewport ? checkedViewport(options.viewport) : { ...INITIAL_GRAPH_VIEWPORT };
    const navigation = resolveGraphNavigation(options.navigation);
    const recentStore = new RecentDefinitions(navigation.recentDefinitionLimit, options.storage, options.storageKey);
    this.workspace = new GraphWorkspace(container, document, window, options.toolbar);

    let renderer: GraphRenderer | undefined;
    try {
      renderer = new GraphRenderer(this.workspace.host, () => this.view.resize());
      this.renderer = renderer;
      this.workspace.attach(renderer.surface);

      this.edits = this.createEdits(options, () => links.retireReconnect());
      this.view = this.createView(renderer, viewport, navigation, options);
      const links = new GraphLinkActions(model, renderer, this.workspace.status, this.edits);
      this.catalog = new GraphCatalogMenus(model, this.workspace, this.edits, links, recentStore, {
        viewport: () => this.view.viewport,
        cancelGesture: () => this.pointer.cancelGesture(),
        checkActive: () => this.checkActive(),
      });
      this.pointer = new GraphPointerInteraction(
        model,
        this.workspace,
        renderer,
        this.edits,
        this.view,
        links,
        this.catalog,
        () => options.getPreferences(),
        () => this.disposed,
      );

      this.activate(links);
    } catch (error) {
      this.listeners.abort();
      this.commands.dispose();
      renderer?.dispose();
      this.workspace.remove();
      throw error;
    }
  }

  private createEdits(options: GraphControllerOptions, retireReconnect: () => void): GraphDocumentActions {
    const authoring = options.authoring ?? new GraphAuthoring(this.model);
    return new GraphDocumentActions(this.model, authoring, this.workspace, {
      cancelGesture: () => this.pointer.cancelGesture(),
      retireReconnect,
      render: () => this.view.render(),
      invalidateCommands: () => this.commands.invalidate(),
      onChange: () => options.onChange?.(),
      isActive: () => !this.disposed,
    });
  }

  private createView(
    renderer: GraphRenderer,
    viewport: GraphViewport,
    navigation: Readonly<Required<GraphNavigationOptions>>,
    options: GraphControllerOptions,
  ): GraphInteractionView {
    return new GraphInteractionView(this.model, renderer, this.edits, viewport, navigation, {
      connectionStyle: () => options.getPreferences().connectionStyle,
      projection: () => this.pointer.projection,
      cancelGesture: () => this.pointer.cancelGesture(),
      refreshControls: (snapshot) => {
        this.updateToolbar(snapshot);
        this.commands.invalidate();
      },
      onViewportChange: (viewport) => options.onViewportChange?.(viewport),
      isDisposed: () => this.disposed,
    });
  }

  private activate(links: GraphLinkActions): void {
    registerGraphCommands(this.commands, {
      picker: this.workspace.toolbarView.picker,
      model: this.model,
      catalog: this.catalog,
      edits: this.edits,
      links,
      view: this.view,
      checkActive: () => this.checkActive(),
    });
    const input = new GraphInputBindings(this.model, this.workspace, this.edits, this.view, links, this.catalog, this.pointer, {
      execute: (action) => this.execute(action),
      handleKey: (event) => this.commands.handleKey(event),
      updateToolbar: () => this.updateToolbar(),
    });
    input.bind(this.listeners.signal);
    this.view.render();
    this.subscribeModel();
  }

  /** Executes a graph command using the same enablement as its controls. */
  execute(action: string): boolean {
    this.checkActive();
    return this.commands.execute(action);
  }

  /** Reports whether a graph command can currently run. */
  canExecute(action: string): boolean {
    return !this.disposed && this.commands.enabled(action);
  }

  /** Returns detached viewport and navigation availability. */
  get snapshot(): GraphViewSnapshot {
    return this.view.snapshot;
  }

  /** Reconciles external model changes and retires a transient pointer gesture. */
  refresh(): void {
    this.checkActive();
    this.pointer.cancelGesture();
    this.catalog.hideMenu();
    this.view.render();
  }

  /** Recomputes measured anchors and applies any deferred viewport restoration. */
  resize(): void {
    this.view.resize();
  }

  /** Remeasures the current graph projection after a font change, including active gestures. */
  invalidateMeasurements(): void {
    this.checkActive();
    this.renderer.invalidateTypography();
    this.view.render(true);
  }

  /** Replaces detached annotations without changing authored content or history. */
  setAnnotations(annotations: readonly Annotation[]): void {
    this.checkActive();
    this.view.setAnnotations(annotations);
  }

  /** Replaces detached validation messages without changing authored content or history. */
  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.checkActive();
    this.view.setDiagnostics(diagnostics);
  }

  /** Opens the complete schema catalog at the graph's creation point. */
  addNode(): void {
    this.catalog.addNode();
  }

  /** Copies marked nodes, or the selected nodes or blocks when no marks apply. */
  copySelection(): void {
    this.checkActive();
    this.edits.copy();
  }

  /** Pastes the instance-owned clipboard through the ordinary edit boundary. */
  pasteSelection(): void {
    this.checkActive();
    this.edits.paste();
  }

  /** Toggles the primary node's mark while retaining primary selection. */
  toggleMark(): void {
    this.checkActive();
    this.edits.toggleMark();
  }

  /** Clears group marks without changing the selected inspector target. */
  clearMarks(): void {
    this.checkActive();
    this.edits.clearMarks();
  }

  /** Applies a stable route-layer layout as one undoable document transaction. */
  layoutGraph(): void {
    this.checkActive();
    this.edits.layoutGraph();
  }

  /** Clears only this instance's recent node and block creation choices. */
  clearRecentAdditions(): void {
    this.catalog.clearRecentAdditions();
  }

  /** Records an accepted block creation from another editor surface without changing selection or history. */
  recordBlockAddition(type: string): void {
    this.catalog.recordBlockAddition(type);
  }

  /** Restores a finite canvas transform without changing authored coordinates or history. */
  setViewport(viewport: GraphViewport): void {
    this.checkActive();
    this.view.setViewport(viewport);
  }

  /** Moves the owned navigation controls without replacing their elements. */
  setToolbar(destination?: HTMLElement): void {
    this.checkActive();
    this.workspace.setToolbar(destination);
  }

  /** Creates a catalog node through the shared edit boundary and records successful type usage. */
  createNode(type: string, position?: Point): void {
    this.catalog.createNode(type, position);
  }

  /** Creates a node- or connection-owned block through the shared edit boundary. */
  createBlock(owner: GraphBlockOwner, slot: string, type: string): void {
    this.catalog.createBlock(owner, slot, type);
  }

  /** Records navigation and fits all nodes or the selected elements' owning nodes. */
  fit(selectionOnly = false): void {
    this.checkActive();
    this.view.fit(selectionOnly);
  }

  /** Releases scoped handlers, transient capture and owned graph DOM. Safe to repeat. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.pointer.cancelGesture();
    this.catalog.hideMenu();
    this.disposed = true;
    this.listeners.abort();
    this.commands.dispose();
    this.renderer.dispose();
    this.workspace.remove();
  }

  private subscribeModel(): void {
    this.model.subscribe(() => {
      if (this.edits.localMutation || this.disposed) {
        return;
      }

      this.pointer.cancelGesture();
      this.catalog.hideMenu();
      if (this.pendingModelUpdate) {
        return;
      }

      // Coalesce external model notifications into one render of the latest snapshot.
      this.pendingModelUpdate = true;
      this.workspace.window.queueMicrotask(() => {
        this.pendingModelUpdate = false;
        if (!this.disposed) {
          this.view.render();
        }
      });
    }, this.listeners.signal);
  }

  private updateToolbar(snapshot: DocumentSnapshot = this.model.snapshot): void {
    this.workspace.toolbarView.update(snapshot, (action) => this.commands.enabled(action));
  }

  private checkActive(): void {
    if (this.disposed) {
      throw new Error("This graph view has been disposed.");
    }
  }
}
