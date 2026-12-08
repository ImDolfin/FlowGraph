import { ARIA_ATTRIBUTE, ARIA_ROLE, DOM_EVENT, HTML_TAG, KEYBOARD_KEY, TAB_INDEX } from "../ui/runtime-values.js";
import type { Annotation, Diagnostic } from "../contracts/providers.js";
import {
  AUTHORED_PROPERTY,
  ELEMENT_KIND,
  type BlockDocument,
  type EditorSelection,
  type ElementTarget,
  type Point,
  type PortReference,
} from "../contracts/document.js";
import { PORT_DIRECTION, type BlockSlotSchema } from "../contracts/schema.js";
import type { DocumentModel } from "../editing/document-model.js";
import type { DocumentDraft } from "../editing/document-draft.js";
import { cloneJson as clone } from "../contracts/serialization.js";
import { canCreateBlock, canPasteBlocks, getCompatibleNodeInputs, getNodeRules } from "../editing/permissions.js";
import { EDIT_OUTCOME_KIND, type DocumentSnapshot, type GraphClipboard } from "../editing/types.js";
import { isTextEditingTarget, type KeyValueStorage } from "../ui/dom.js";
import { CommandRegistry, type EditorCommand } from "../ui/commands.js";
import { getDocumentIndex } from "../core/indexes.js";
import { GraphNavigationToolbar } from "./navigation-toolbar.js";
import { GraphContextMenu, MENU_ENTRY_KIND, type MenuEntry, type MenuGroup } from "./context-menu.js";
import { canConnect } from "../core/connection.js";
import { NavigationHistory, type Navigation } from "./interactions/navigation-history.js";
import { SelectionController } from "./interactions/selection-controller.js";
import {
  DRAG_MOVEMENT_THRESHOLD,
  GESTURE_EVENT,
  GESTURE_KIND,
  reduceGesture,
  type Gesture,
} from "./interactions/gesture-machine.js";
import { RecentDefinitions } from "./interactions/recent-definitions.js";
import { GRAPH_ACTIONS, GRAPH_BLOCK_ACTIONS, layoutNodes, nudgeNodes, removeSelection } from "./commands.js";
import { GraphRenderer } from "./rendering/graph-renderer.js";
import { GRAPH_NODE_WIDTH, nodePosition, worldPoint, intersects } from "./geometry.js";
import { GRAPH_FIT_PADDING, dragDelta, fitBounds, parseGraphViewport, zoomAt } from "./interactions/geometry.js";
import { GRAPH_MENU_GUTTER, RECENT_DEFINITION_KIND, definitionGroups, recentDefinitions } from "./interactions/menus.js";
import { selectedNodeIds } from "./interactions/selection.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES, GRAPH_DOM_SELECTORS, closestGraphAttribute } from "./dom-hooks.js";
import {
  GRAPH_CONNECTION_STYLE,
  INITIAL_GRAPH_VIEWPORT,
  type GraphConnectionStyle,
  type GraphViewport,
  type GraphViewSnapshot,
} from "./types.js";

const NODE_CREATION_VERTICAL_OFFSET = 44;
const CONNECTED_NODE_DROP_HORIZONTAL_OFFSET = 110;
const KEYBOARD_NUDGE_STEP = { regular: 8, accelerated: 32 } as const;
const NUDGE_KEYS: readonly string[] = [
  KEYBOARD_KEY.arrowLeft, KEYBOARD_KEY.arrowRight, KEYBOARD_KEY.arrowUp, KEYBOARD_KEY.arrowDown,
];
const SELECT_ALL_KEY = "a";
const GRAPH_SHORTCUT = { copy: "Mod+C", paste: "Mod+V", mark: "M", clearMarks: "Shift+M" } as const;
const POINTER_BUTTON = { primary: 0, middle: 1 } as const;
const NON_POINTER_CLICK_DETAIL = 0;
const NO_PROJECTION_FRAME = 0;
const MINIMUM_FIT_EXTENT = 1;
const CONNECTION_MARKER_CARD_CLEARANCE = 10;
const PASTE_OFFSET_STEP = 48;
const FIT_SELECTION_PADDING = 20;
const GRAPH_ENTITY_SELECTOR = [
  GRAPH_DOM_SELECTORS.node,
  GRAPH_DOM_SELECTORS.block,
  GRAPH_DOM_SELECTORS.connection,
].join(",");
const LINK_CONTENT_SELECTOR = [GRAPH_DOM_SELECTORS.block, GRAPH_DOM_SELECTORS.connection].join(",");

const GRAPH_VIEW_LAYOUT = {
  controlsGap: "5px",
  controlsPadding: "4px",
  nodeFilterWidth: "115px",
  pickerMaximumWidth: "150px",
  rendererMinimumHeight: "100px",
  menuLayer: 30,
  menuPadding: "8px",
  menuCornerRadius: "6px",
  menuHeadingMargin: "5px 0",
  menuEntryMargin: "3px 0",
  menuDetailOpacity: 0.7,
  smallTextSize: "12px",
  statusPadding: "0 6px",
  marqueeLayer: 20,
  marqueeAccentWeight: "16%",
} as const;

const GRAPH_VIEW_CSS = `
.${GRAPH_DOM_CLASSES.view} {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}
.${GRAPH_DOM_CLASSES.controls} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${GRAPH_VIEW_LAYOUT.controlsGap};
  padding: ${GRAPH_VIEW_LAYOUT.controlsPadding};
  flex: none;
}
.${GRAPH_DOM_CLASSES.controls} ${HTML_TAG.input} {
  width: ${GRAPH_VIEW_LAYOUT.nodeFilterWidth};
  min-width: 0;
}
.${GRAPH_DOM_CLASSES.controls} ${HTML_TAG.select} {
  max-width: ${GRAPH_VIEW_LAYOUT.pickerMaximumWidth};
  min-width: 0;
}
.${GRAPH_DOM_CLASSES.renderer} {
  position: relative;
  flex: 1;
  min-height: ${GRAPH_VIEW_LAYOUT.rendererMinimumHeight};
  min-width: 0;
  overflow: hidden;
}
.${GRAPH_DOM_CLASSES.contextMenu} {
  position: absolute;
  z-index: ${GRAPH_VIEW_LAYOUT.menuLayer};
  max-width: calc(100% - ${2 * GRAPH_MENU_GUTTER}px);
  max-height: calc(100% - ${2 * GRAPH_MENU_GUTTER}px);
  overflow: auto;
  padding: ${GRAPH_VIEW_LAYOUT.menuPadding};
  background: var(--surface-strong, rgba(14, 16, 31, 0.98));
  border: 1px solid var(--surface-border, rgba(96, 221, 255, 0.18));
  border-radius: ${GRAPH_VIEW_LAYOUT.menuCornerRadius};
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.34);
}
.${GRAPH_DOM_CLASSES.contextMenu} ${HTML_TAG.h3} {
  font-size: ${GRAPH_VIEW_LAYOUT.smallTextSize};
  margin: ${GRAPH_VIEW_LAYOUT.menuHeadingMargin};
}
.${GRAPH_DOM_CLASSES.contextMenu} ${HTML_TAG.button} {
  display: flex;
  flex-direction: column;
  width: 100%;
  text-align: left;
  overflow-wrap: anywhere;
  margin: ${GRAPH_VIEW_LAYOUT.menuEntryMargin};
}
.${GRAPH_DOM_CLASSES.contextMenu} ${HTML_TAG.small} {
  opacity: ${GRAPH_VIEW_LAYOUT.menuDetailOpacity};
}
.${GRAPH_DOM_CLASSES.status} {
  font-size: ${GRAPH_VIEW_LAYOUT.smallTextSize};
  padding: ${GRAPH_VIEW_LAYOUT.statusPadding};
  min-height: 0;
  flex: none;
}
.${GRAPH_DOM_CLASSES.status}:empty {
  display: none;
}
.${GRAPH_DOM_CLASSES.marquee} {
  position: absolute;
  z-index: ${GRAPH_VIEW_LAYOUT.marqueeLayer};
  pointer-events: none;
  background: color-mix(in srgb, var(--accent, #61f3ff) ${GRAPH_VIEW_LAYOUT.marqueeAccentWeight}, transparent);
  border: 1px solid var(--accent, #61f3ff);
}
`;

type Owner = { readonly kind: typeof ELEMENT_KIND.node | typeof ELEMENT_KIND.connection; readonly id: string };
interface Location {
  owner: Owner;
  slot: string;
  blocks: readonly BlockDocument[];
  index: number;
}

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
  readonly onChange?: () => void;
  readonly storage?: KeyValueStorage;
  readonly storageKey?: string;
  /** Optional owned region for graph navigation controls outside the canvas. */
  readonly toolbar?: HTMLElement;
  /** Initial canvas transform; mounting never fits or moves an existing document. */
  readonly viewport?: GraphViewport;
  /** Receives detached transforms only when navigation changes the owned viewport. */
  readonly onViewportChange?: (viewport: GraphViewport) => void;
}

/** Owns graph gestures and commands while all authored changes use DocumentModel transactions. */
export class GraphController {
  private readonly root: HTMLElement;
  private readonly document: Document;
  private readonly window: Window & typeof globalThis;
  private readonly listeners: AbortController;
  private readonly renderer: GraphRenderer;
  private readonly menu: HTMLElement;
  private readonly status: HTMLElement;
  private readonly filter: HTMLInputElement;
  private readonly picker: HTMLSelectElement;
  private readonly connectionType: HTMLSelectElement;
  private readonly toolbarView: GraphNavigationToolbar;
  private readonly menuView: GraphContextMenu;
  private readonly controls: HTMLElement;
  private readonly selectionController = new SelectionController();
  private readonly marks = this.selectionController.marks;
  private readonly commands = new CommandRegistry<GraphController>(() => this);
  private localMutation = false;
  private pendingModelUpdate = false;
  private viewport: GraphViewport = { ...INITIAL_GRAPH_VIEWPORT };
  private lastPublishedViewport: GraphViewport;
  private readonly history = new NavigationHistory();
  private readonly back = this.history.back;
  private readonly forward = this.history.forward;
  private annotations: readonly Annotation[] = [];
  private diagnostics: readonly Diagnostic[] = [];
  private clipboard: GraphClipboard | null = null;
  private pasteCount = 0;
  private readonly recentStore: RecentDefinitions;
  private get recents() {
    return this.recentStore.value;
  }

  private gesture: Gesture | null = null;
  private projectionFrame: number = NO_PROJECTION_FRAME;
  private pendingPointer: PointerEvent | null = null;
  private pointerOrigin: Point | null = null;
  private previewPositions = new Map<string, Point>();
  private readonly previewConnectionPositions = new Map<string, Point>();
  private readonly marquee: HTMLElement;
  private reconnectId: string | undefined;
  private postGestureClick: number | null = null;
  private lastSize: { width: number; height: number } | null = null;
  private disposed = false;

  /** Creates scoped controls and event handlers beneath an owned graph content region. */
  constructor(
    container: HTMLElement,
    private readonly model: DocumentModel,
    private readonly options: GraphControllerOptions,
  ) {
    this.document = container.ownerDocument;
    if (!this.document.defaultView) {
      throw new TypeError("A graph view needs a browser document.");
    }

    this.window = this.document.defaultView as Window & typeof globalThis;
    this.listeners = new this.window.AbortController();
    if (options.viewport) {
      this.viewport = this.validViewport(options.viewport);
    }

    this.lastPublishedViewport = { ...this.viewport };
    this.recentStore = new RecentDefinitions(options.storage, options.storageKey);
    const { root, style } = this.createRoot();
    this.root = root;
    this.toolbarView = new GraphNavigationToolbar(this.document);
    this.controls = this.toolbarView.element;
    this.filter = this.toolbarView.filter;
    this.picker = this.toolbarView.picker;
    this.connectionType = this.toolbarView.connectionType;
    const host = this.element(HTML_TAG.div, GRAPH_DOM_CLASSES.renderer);
    this.menuView = new GraphContextMenu(this.document);
    this.menu = this.menuView.element;
    this.marquee = this.createMarquee();
    this.status = this.element(HTML_TAG.div, GRAPH_DOM_CLASSES.status);
    this.mountRoot(container, style, host, options.toolbar);
    let renderer: GraphRenderer | undefined;
    try {
      renderer = new GraphRenderer(host);
      this.renderer = renderer;
      this.renderer.surface.append(this.marquee);
      this.registerCommands();
      this.bind();
      this.render();
      this.subscribeModel();
    } catch (error) {
      this.listeners.abort();
      this.commands.dispose();
      renderer?.dispose();
      this.controls.remove();
      this.root.remove();
      throw error;
    }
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

  private createRoot(): { root: HTMLElement; style: HTMLElement } {
    const root = this.element(HTML_TAG.div, GRAPH_DOM_CLASSES.view);
    root.tabIndex = TAB_INDEX.inOrder;
    root.setAttribute(ARIA_ATTRIBUTE.label, "Graph workspace");
    const style = this.element(HTML_TAG.style);
    style.textContent = GRAPH_VIEW_CSS;
    return { root, style };
  }

  private mountRoot(container: HTMLElement, style: HTMLElement, host: HTMLElement, toolbar?: HTMLElement): void {
    this.status.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.status);
    this.root.append(style, host, this.status, this.menu);
    if (toolbar) {
      toolbar.append(this.controls);
    } else {
      this.root.insertBefore(this.controls, host);
    }

    container.append(this.root);
  }

  private createMarquee(): HTMLElement {
    const marquee = this.element(HTML_TAG.div, GRAPH_DOM_CLASSES.marquee);
    marquee.hidden = true;
    marquee.setAttribute(GRAPH_DOM_ATTRIBUTES.marquee, "");
    return marquee;
  }

  private subscribeModel(): void {
    this.model.subscribe(() => {
      if (this.localMutation || this.disposed) {
        return;
      }

      this.cancelGesture();
      this.hideMenu();
      if (this.pendingModelUpdate) {
        return;
      }

      this.pendingModelUpdate = true;
      this.window.queueMicrotask(() => {
        this.pendingModelUpdate = false;
        if (!this.disposed) {
          this.render();
        }
      });
    }, this.listeners.signal);
  }

  private registerCommands(): void {
    const definitions = [...this.navigationCommands(), ...this.editingCommands(), ...this.connectionCommands()];
    for (const definition of definitions) {
      this.commands.register(definition);
    }
  }

  private navigationCommands(): readonly EditorCommand<GraphController>[] {
    return [
      { id: GRAPH_ACTIONS.addNode, label: "Add node", run: () => this.addNode() },
      {
        id: GRAPH_ACTIONS.fitAll,
        label: "Fit all",
        enabled: () => this.model.document.nodes.length > 0,
        run: () => this.fit(),
      },
      {
        id: GRAPH_ACTIONS.fitSelection,
        label: "Fit selection",
        enabled: () => this.selectedNodeIds().length > 0,
        run: () => this.fit(true),
      },
      {
        id: GRAPH_ACTIONS.back,
        label: "Back",
        enabled: () => this.back.length > 0,
        run: () => this.navigate(this.back, this.forward),
      },
      {
        id: GRAPH_ACTIONS.forward,
        label: "Forward",
        enabled: () => this.forward.length > 0,
        run: () => this.navigate(this.forward, this.back),
      },
      { id: GRAPH_ACTIONS.jump, label: "Jump", enabled: () => !this.picker.disabled, run: () => this.jump(this.picker.value) },
    ];
  }

  private editingCommands(): readonly EditorCommand<GraphController>[] {
    return [
      {
        id: GRAPH_ACTIONS.copy,
        label: "Copy selection",
        shortcut: [GRAPH_SHORTCUT.copy],
        enabled: () =>
          this.marks.size > 0 ||
          this.model.selection.targets.some((target) => target.kind === ELEMENT_KIND.node || target.kind === ELEMENT_KIND.block),
        run: () => this.copy(),
      },
      {
        id: GRAPH_ACTIONS.paste,
        label: "Paste selection",
        shortcut: [GRAPH_SHORTCUT.paste],
        enabled: () => this.clipboard !== null,
        run: () => this.paste(),
      },
      {
        id: GRAPH_ACTIONS.deleteSelection,
        label: "Delete selection",
        shortcut: [KEYBOARD_KEY.delete],
        enabled: () =>
          this.marks.size > 0 || this.model.selection.targets.some((target) => target.kind !== ELEMENT_KIND.document),
        run: () => this.deleteSelection(),
      },
      {
        id: GRAPH_ACTIONS.mark,
        label: "Toggle mark",
        shortcut: [GRAPH_SHORTCUT.mark],
        enabled: () => this.model.selection.primary?.kind === ELEMENT_KIND.node,
        run: () => this.toggleMark(),
      },
      {
        id: GRAPH_ACTIONS.clearMarks,
        label: "Clear marks",
        shortcut: [GRAPH_SHORTCUT.clearMarks],
        run: () => this.clearMarks(),
      },
      {
        id: GRAPH_ACTIONS.layout,
        label: "Grid layout",
        enabled: () => this.model.document.nodes.length > 0,
        run: () => this.layoutGraph(),
      },
      { id: GRAPH_ACTIONS.clearRecent, label: "Clear recent additions", run: () => this.clearRecentAdditions() },
    ];
  }

  private connectionCommands(): readonly EditorCommand<GraphController>[] {
    return [
      {
        id: GRAPH_ACTIONS.resetConnectionPosition,
        label: "Reset link position",
        enabled: () => {
          const primary = this.model.selection.primary;
          return (
            primary?.kind === ELEMENT_KIND.connection &&
            this.model.document.connections.some(
              (connection) => connection.id === primary.id && connection.position != null,
            )
          );
        },
        run: () => {
          const primary = this.model.selection.primary;
          if (primary?.kind === ELEMENT_KIND.connection) {
            this.resetConnectionPosition(primary.id);
          }
        },
      },
      {
        id: GRAPH_ACTIONS.reconnect,
        label: "Reconnect",
        enabled: () => this.model.selection.primary?.kind === ELEMENT_KIND.connection,
        run: () => {
          const primary = this.model.selection.primary;
          this.reconnectId = primary?.kind === ELEMENT_KIND.connection ? primary.id : undefined;
          this.status.textContent = "Drag an output to an input to reconnect the selected connection.";
        },
      },
    ];
  }

  /** Returns detached viewport and navigation availability. */
  get snapshot(): GraphViewSnapshot {
    return {
      viewport: { ...this.viewport },
      canGoBack: this.back.length > 0,
      canGoForward: this.forward.length > 0,
      markedNodeIds: [...this.marks],
    };
  }

  /** Reconciles external model changes and retires a transient pointer gesture. */
  refresh(): void {
    this.checkActive();
    this.cancelGesture();
    this.hideMenu();
    this.render();
  }

  /** Recomputes measured anchors without changing the canvas transform. */
  resize(): void {
    if (this.disposed) {
      return;
    }

    const size = { width: this.renderer.surface.clientWidth, height: this.renderer.surface.clientHeight };
    if (this.gesture && this.lastSize && (size.width !== this.lastSize.width || size.height !== this.lastSize.height)) {
      this.cancelGesture();
    }

    if (!this.lastSize || size.width !== this.lastSize.width || size.height !== this.lastSize.height) {
      this.renderer.invalidateMeasurements();
    }

    this.lastSize = size;
    this.render();
  }

  /** Replaces detached annotations without changing authored content or history. */
  setAnnotations(annotations: readonly Annotation[]): void {
    this.checkActive();
    this.annotations = clone(annotations);
    this.render();
  }

  /** Replaces detached validation messages without changing authored content or history. */
  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.checkActive();
    this.diagnostics = clone(diagnostics);
    this.render();
  }

  /** Opens the complete schema catalog at the graph's creation point. */
  addNode(): void {
    this.checkActive();
    const rect = this.renderer.surface.getBoundingClientRect();
    this.nodeMenu(
      {
        x: rect.width / 2 - (GRAPH_NODE_WIDTH / 2) * this.viewport.scale,
        y: rect.height / 2 - NODE_CREATION_VERTICAL_OFFSET * this.viewport.scale,
      },
      false,
      { x: GRAPH_MENU_GUTTER, y: GRAPH_MENU_GUTTER },
    );
  }

  /** Copies marked nodes, or the selected nodes or blocks when no marks apply. */
  copySelection(): void {
    this.checkActive();
    this.copy();
  }

  /** Pastes the instance-owned clipboard through the ordinary edit boundary. */
  pasteSelection(): void {
    this.checkActive();
    this.paste();
  }

  /** Toggles the primary node's mark while retaining primary selection. */
  toggleMark(): void {
    this.checkActive();
    const selection = this.selectionController.toggle(this.model.selection);
    if (!selection) {
      return;
    }

    this.setSelection(selection);
    this.render();
    this.options.onChange?.();
  }

  /** Clears group marks without changing the selected inspector target. */
  clearMarks(): void {
    this.checkActive();
    this.setSelection(this.selectionController.clear(this.model.selection));
    this.render();
    this.options.onChange?.();
  }

  /** Applies a stable route-layer layout as one undoable document transaction. */
  layoutGraph(): void {
    this.checkActive();
    this.perform("Grid layout", (draft) => layoutNodes(draft, this.model.document));
  }

  /** Clears only this instance's recent node and block creation choices. */
  clearRecentAdditions(): void {
    this.checkActive();
    this.recentStore.clear();
    this.hideMenu();
  }

  /** Records an accepted block creation from another editor surface without changing selection or history. */
  recordBlockAddition(type: string): void {
    this.checkActive();
    this.recentStore.record(RECENT_DEFINITION_KIND.blocks, type);
  }

  /** Restores a finite canvas transform without changing authored coordinates or history. */
  setViewport(viewport: GraphViewport): void {
    this.checkActive();
    const next = this.validViewport(viewport);
    this.cancelGesture();
    this.viewport = next;
    this.render();
  }

  /** Moves the owned navigation controls without resetting graph state or replacing their elements. */
  setToolbar(destination?: HTMLElement): void {
    this.checkActive();
    if (
      destination &&
      (destination.ownerDocument !== this.document ||
        destination === this.controls ||
        this.controls.contains(destination))
    ) {
      throw new TypeError("A graph toolbar must be a separate region in its document.");
    }

    const host = destination ?? this.root;
    if (this.controls.parentElement === host) {
      return;
    }

    if (destination) {
      destination.append(this.controls);
    } else {
      this.root.insertBefore(this.controls, this.renderer.surface.parentElement);
    }
  }

  /** Creates a catalog node through the shared edit boundary and records successful type usage. */
  createNode(type: string, position?: Point): void {
    this.checkActive();
    this.cancelGesture();
    this.hideMenu();
    const point =
      position ??
      worldPoint(
        {
          x: this.renderer.surface.clientWidth / 2 - (GRAPH_NODE_WIDTH / 2) * this.viewport.scale,
          y: this.renderer.surface.clientHeight / 2 - NODE_CREATION_VERTICAL_OFFSET * this.viewport.scale,
        },
        this.viewport,
      );
    if (
      this.perform("Add node", (draft) => {
        const id = draft.createNode(type, { position: point });
        draft.select({ targets: [{ kind: ELEMENT_KIND.node, id }], primary: { kind: ELEMENT_KIND.node, id } });
      })
    ) {
      this.recentStore.record(RECENT_DEFINITION_KIND.nodes, type);
      this.root.focus({ preventScroll: true });
    }
  }

  /** Creates a node- or connection-owned block through the shared edit boundary. */
  createBlock(owner: Owner, slot: string, type: string): void {
    this.checkActive();
    this.cancelGesture();
    this.hideMenu();
    if (
      this.perform("Add block", (draft) => {
        const id = draft.createBlock(owner, slot, type);
        draft.select({ targets: [{ kind: ELEMENT_KIND.block, id }], primary: { kind: ELEMENT_KIND.block, id } });
      })
    ) {
      this.recentStore.record(RECENT_DEFINITION_KIND.blocks, type);
      this.root.focus({ preventScroll: true });
    }
  }

  /** Records navigation and fits all nodes or the current selected elements' owning nodes. */
  fit(selectionOnly = false): void {
    this.checkActive();
    this.cancelGesture();
    this.recordNavigation();
    this.fitInternal(selectionOnly);
    this.render();
  }

  /** Releases scoped handlers, transient capture and owned graph DOM. Safe to repeat. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.cancelGesture();
    this.hideMenu();
    this.disposed = true;
    this.listeners.abort();
    this.commands.dispose();
    this.renderer.dispose();
    this.controls.remove();
    this.root.remove();
  }

  private bind(): void {
    const signal = this.listeners.signal;
    this.root.addEventListener(
      DOM_EVENT.click,
      (event) => {
        if (!event.composedPath().includes(this.controls)) {
          this.click(event);
        }
      },
      { signal },
    );

    this.controls.addEventListener(DOM_EVENT.click, (event) => this.click(event), { signal });
    this.controls.addEventListener(DOM_EVENT.keydown, (event) => this.keyDown(event), { signal });

    this.renderer.surface.addEventListener(DOM_EVENT.contextMenu, (event) => this.contextMenu(event), { signal });
    this.renderer.surface.addEventListener(DOM_EVENT.pointerDown, (event) => this.pointerDown(event), { signal });
    this.document.addEventListener(DOM_EVENT.pointerMove, (event) => this.pointerMove(event), { signal });
    this.document.addEventListener(DOM_EVENT.pointerUp, (event) => this.pointerUp(event), { signal });
    this.document.addEventListener(
      DOM_EVENT.pointerCancel,
      (event) => {
        if (this.gesture?.pointerId === event.pointerId) {
          this.cancelGesture();
          this.render();
        }
      },
      { signal },
    );
    this.window.addEventListener(
      DOM_EVENT.blur,
      () => {
        this.cancelGesture();
        this.hideMenu();
        this.render();
      },
      { signal },
    );

    this.renderer.surface.addEventListener(DOM_EVENT.wheel, (event) => this.wheel(event), { passive: false, signal });
    this.bindKeyboardAndOutsidePointer(signal);
  }

  private bindKeyboardAndOutsidePointer(signal: AbortSignal): void {
    this.root.addEventListener(
      DOM_EVENT.keydown,
      (event) => {
        if (!event.composedPath().includes(this.controls)) {
          this.keyDown(event);
        }
      },
      { signal },
    );
    this.filter.addEventListener(DOM_EVENT.input, () => this.updateToolbar(), { signal });
    this.document.addEventListener(
      DOM_EVENT.pointerDown,
      (event) => {
        // A real next pointer action retires suppression even if a drag emitted no native click.
        this.postGestureClick = null;
        if (!event.composedPath().includes(this.root)) {
          this.hideMenu();
          this.retireReconnect();
        }
      },
      { capture: true, signal },
    );
  }

  private wheel(event: WheelEvent): void {
    const scrollingBlocks = event
      .composedPath()
      .some(
        (target) =>
          target instanceof this.window.HTMLElement &&
          target.hasAttribute(GRAPH_DOM_ATTRIBUTES.blockScroll) &&
          target.scrollHeight > target.clientHeight,
      );
    if (scrollingBlocks) {
      return;
    }

    event.preventDefault();
    this.cancelGesture();
    this.hideMenu();
    this.viewport = zoomAt(this.viewport, this.surfacePoint(event.clientX, event.clientY), event.deltaY);
    this.scheduleProjection();
  }

  private render(viewOnly = false): void {
    if (this.disposed) {
      return;
    }

    const snapshot = this.model.snapshot;
    this.selectionController.synchronize(snapshot.selection, snapshot.document);
    const gesture = this.gesture;
    const reconnecting =
      gesture?.kind === GESTURE_KIND.connection && gesture.connectionId
        ? snapshot.document.connections.find((connection) => connection.id === gesture.connectionId)
        : undefined;

    this.renderer.render(snapshot, {
      viewport: this.viewport,
      markedNodeIds: [...this.marks],
      positions: this.previewPositions,
      annotations: this.annotations,
      diagnostics: this.diagnostics,
      connectionPositions: this.previewConnectionPositions,
      connectionStyle: this.options.getPreferences().connectionStyle ?? GRAPH_CONNECTION_STYLE.curved,
      pendingConnection:
        gesture?.kind === GESTURE_KIND.connection && gesture.source
          ? {
              source: gesture.source,
              current: worldPoint(gesture.current, this.viewport),
              target: gesture.target,
              valid: gesture.valid,
              position: reconnecting?.position ?? undefined,
              connectionId: reconnecting?.id,
            }
          : undefined,
    });

    if (!viewOnly) {
      this.updateToolbar(snapshot);
      this.commands.invalidate();
    }

    if (
      this.viewport.x !== this.lastPublishedViewport.x ||
      this.viewport.y !== this.lastPublishedViewport.y ||
      this.viewport.scale !== this.lastPublishedViewport.scale
    ) {
      this.lastPublishedViewport = { ...this.viewport };
      this.options.onViewportChange?.({ ...this.viewport });
    }
  }

  private updateToolbar(snapshot = this.model.snapshot): void {
    this.toolbarView.update(snapshot, (action) => this.commands.enabled(action));
  }

  private click(event: MouseEvent): void {
    if (this.suppressPostGestureClick(event)) {
      return;
    }

    const target = this.target(event);
    if (target && !this.menu.contains(target)) {
      this.hideMenu();
    }

    const action = target?.closest<HTMLElement>(GRAPH_DOM_SELECTORS.action);
    if (action && (this.root.contains(action) || this.controls.contains(action))) {
      const kind = action.getAttribute(GRAPH_DOM_ATTRIBUTES.action);
      if (kind && this.execute(kind)) {
        return;
      }

      if (kind === GRAPH_BLOCK_ACTIONS.add) {
        const ownerKind = action.dataset.ownerKind;
        const ownerId = action.dataset.ownerId;
        if ((ownerKind === ELEMENT_KIND.node || ownerKind === ELEMENT_KIND.connection) && ownerId) {
          this.blockMenu(
            { kind: ownerKind, id: ownerId },
            action.dataset.slotId,
            this.rootPoint(action.getBoundingClientRect().left, action.getBoundingClientRect().bottom),
            false,
          );
        }
      } else if (kind === GRAPH_BLOCK_ACTIONS.delete && action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)) {
        this.perform("Delete block", (draft) => {
          draft.remove({ kind: ELEMENT_KIND.block, id: action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)! });
        });
      } else if (
        (kind === GRAPH_BLOCK_ACTIONS.moveUp || kind === GRAPH_BLOCK_ACTIONS.moveDown) &&
        action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)
      ) {
        const location = this.blockLocation(action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)!);
        const index = location ? location.index + (kind === GRAPH_BLOCK_ACTIONS.moveUp ? -1 : 1) : -1;
        if (location && index >= 0 && index < location.blocks.length) {
          this.perform("Move block", (draft) => draft.moveBlock(action.getAttribute(GRAPH_DOM_ATTRIBUTES.blockId)!, index));
        }
      }

      return;
    }

    if (
      target &&
      this.renderer.surface.contains(target) &&
      (event.detail === NON_POINTER_CLICK_DETAIL || target.closest(GRAPH_DOM_SELECTORS.block))
    ) {
      this.selectTarget(target, event.ctrlKey || event.metaKey);
      this.render();
    }
  }

  private suppressPostGestureClick(event: MouseEvent): boolean {
    if (this.postGestureClick === null || !(event.detail > NON_POINTER_CLICK_DETAIL)) {
      return false;
    }

    const pointerId = (event as PointerEvent).pointerId;
    const matches = pointerId === undefined || pointerId === this.postGestureClick;
    this.postGestureClick = null;
    if (matches) {
      event.preventDefault();
      event.stopPropagation();
    }

    return matches;
  }

  private pointerDown(event: PointerEvent): void {
    if (this.gesture || (event.button !== POINTER_BUTTON.primary && event.button !== POINTER_BUTTON.middle)) {
      return;
    }

    const target = this.target(event);
    const portControl = target?.closest<HTMLButtonElement>(GRAPH_DOM_SELECTORS.port);
    if (
      !target ||
      target.closest(`${HTML_TAG.input},${HTML_TAG.select},${HTML_TAG.textarea},${GRAPH_DOM_SELECTORS.contextMenu}`) ||
      (target.closest(HTML_TAG.button) && !portControl) ||
      portControl?.disabled
    ) {
      return;
    }

    this.hideMenu();
    const point = this.surfacePoint(event.clientX, event.clientY);
    const snapshot = this.model.snapshot;
    const port = this.port(target);
    const gesture = this.startPointerGesture(event, target, point, port, snapshot);
    if (gesture === undefined) {
      return;
    }

    event.preventDefault();
    this.root.focus({ preventScroll: true });
    this.gesture = gesture;
    if (gesture) {
      try {
        this.renderer.surface.setPointerCapture(event.pointerId);
      } catch {
        /* Detached pointer targets do not require capture. */
      }
    }

    this.render();
  }

  private startPointerGesture(
    event: PointerEvent,
    target: Element,
    point: Point,
    port: PortReference | null,
    snapshot: DocumentSnapshot,
  ): Gesture | null | undefined {
    let gesture: Gesture | null = null;
    if (
      port &&
      closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.portDirection) === PORT_DIRECTION.output &&
      event.button === POINTER_BUTTON.primary
    ) {
      if (!snapshot.schema.connections.length) {
        this.status.textContent = "No connection definitions are available.";
        return undefined;
      }

      return this.startConnectionGesture(event, point, port, snapshot);
    }

    if (port && event.button === POINTER_BUTTON.primary) {
      this.retireReconnect();
      this.selectNode(port.nodeId, false);
      this.render();
    } else if (
      event.button === POINTER_BUTTON.middle ||
      (event.shiftKey && !target.closest(GRAPH_ENTITY_SELECTOR))
    ) {
      this.retireReconnect();
      gesture = this.newGesture(GESTURE_KIND.pan, event, point);
    } else if (target.closest(GRAPH_DOM_SELECTORS.connectionMarkerHit) && event.button === POINTER_BUTTON.primary) {
      return this.startMarkerGesture(event, target, point);
    } else if (target.closest(LINK_CONTENT_SELECTOR) && !target.closest(GRAPH_DOM_SELECTORS.node)) {
      this.selectTarget(target, false);
      this.render();
    } else if (target.closest(GRAPH_DOM_SELECTORS.block)) {
      this.selectTarget(target, false);
      this.render();
    } else {
      return this.startNodeGesture(event, target, point);
    }

    return gesture;
  }

  private startConnectionGesture(
    event: PointerEvent,
    point: Point,
    port: PortReference,
    snapshot: DocumentSnapshot,
  ): Gesture {
    const primary = snapshot.selection.primary;
    const connectionId =
      this.reconnectId !== undefined &&
      primary?.kind === ELEMENT_KIND.connection &&
      primary.id === this.reconnectId &&
      snapshot.document.connections.some((connection) => connection.id === this.reconnectId)
        ? this.reconnectId
        : undefined;

    if (connectionId === undefined) {
      this.retireReconnect();
    }

    if (!connectionId) {
      this.select({
        targets: [{ kind: ELEMENT_KIND.node, id: port.nodeId }],
        primary: { kind: ELEMENT_KIND.node, id: port.nodeId },
      });
    }

    let gesture = this.newGesture(GESTURE_KIND.connection, event, point);
    gesture = { ...gesture, source: port, connectionId };
    return gesture;
  }

  private startMarkerGesture(event: PointerEvent, target: Element, point: Point): Gesture | null {
    const id = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.connectionId);
    const position = id ? this.renderer.connectionPosition(id) : null;
    if (id && position) {
      this.select({ targets: [{ kind: ELEMENT_KIND.connection, id }], primary: { kind: ELEMENT_KIND.connection, id } });
      return {
        ...this.newGesture(GESTURE_KIND.connectionMarker, event, point),
        anchor: id,
        positions: new Map([[id, position]]),
      };
    }

    return null;
  }

  private startNodeGesture(event: PointerEvent, target: Element, point: Point): Gesture | null {
    let gesture: Gesture | null = null;
    const id = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.nodeId);
    if (id) {
      this.selectNode(id, event.ctrlKey || event.metaKey, true);
      if (!event.ctrlKey && !event.metaKey) {
        const current = this.model.snapshot;
        const ids = this.authoringNodeIds();
        const positions = new Map(
          current.document.nodes.flatMap((item, index) =>
            ids.includes(item.id) ? [[item.id, nodePosition(current.document, index)] as const] : [],
          ),
        );
        gesture = { ...this.newGesture(GESTURE_KIND.nodes, event, point), positions, anchor: id };
      }

      this.render();
    } else {
      this.retireReconnect();
      gesture = { ...this.newGesture(GESTURE_KIND.marquee, event, point), additive: event.ctrlKey || event.metaKey };
    }

    return gesture;
  }

  private pointerMove(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }

    if (
      this.pointerOrigin &&
      (Math.abs(event.clientX - this.pointerOrigin.x) > DRAG_MOVEMENT_THRESHOLD ||
        Math.abs(event.clientY - this.pointerOrigin.y) > DRAG_MOVEMENT_THRESHOLD)
    ) {
      gesture.moved = true;
    }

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

    let point = this.surfacePoint(event.clientX, event.clientY);
    if (gesture.kind === GESTURE_KIND.marquee) {
      point = {
        x: Math.max(0, Math.min(this.renderer.surface.clientWidth, point.x)),
        y: Math.max(0, Math.min(this.renderer.surface.clientHeight, point.y)),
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
      this.viewport = { ...gesture.viewport, x: gesture.viewport.x + delta.x, y: gesture.viewport.y + delta.y };
    } else if (gesture.kind === GESTURE_KIND.nodes && gesture.anchor) {
      this.projectNodes(gesture, delta);
    } else if (gesture.kind === GESTURE_KIND.connectionMarker && gesture.anchor && gesture.moved) {
      this.projectMarker(gesture, delta);
    } else if (gesture.kind === GESTURE_KIND.marquee) {
      this.marquee.hidden = !gesture.moved;
      Object.assign(this.marquee.style, {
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
    const preferences = this.options.getPreferences();
    const movement = dragDelta(
      start,
      { x: delta.x / this.viewport.scale, y: delta.y / this.viewport.scale },
      preferences.snapNodesToGrid,
      preferences.graphGridSize,
    );

    this.previewPositions = new Map(
      [...gesture.positions].map(([id, position]) => [id, { x: position.x + movement.x, y: position.y + movement.y }]),
    );
  }

  private projectMarker(gesture: Gesture, delta: Point): void {
    const start = gesture.positions.get(gesture.anchor!)!;
    const preferences = this.options.getPreferences();
    const movement = dragDelta(
      start,
      { x: delta.x / this.viewport.scale, y: delta.y / this.viewport.scale },
      preferences.snapNodesToGrid,
      preferences.graphGridSize,
    );

    this.previewConnectionPositions.set(gesture.anchor!, { x: start.x + movement.x, y: start.y + movement.y });
  }

  private projectConnection(gesture: Gesture, event: PointerEvent): void {
    const hit = this.hit(event.clientX, event.clientY);
    gesture.target =
      hit && closestGraphAttribute(hit, GRAPH_DOM_ATTRIBUTES.portDirection) === PORT_DIRECTION.input
        ? (this.port(hit) ?? undefined)
        : undefined;

    const snapshot = this.model.snapshot;
    const permission = gesture.target
      ? canConnect(
          getDocumentIndex(snapshot.schema, snapshot.document),
          this.connectionType.value,
          gesture.source!,
          gesture.target,
          gesture.connectionId,
        )
      : undefined;

    gesture.valid = permission?.ok ?? false;
    gesture.invalidReason = permission && !permission.ok ? permission.message : undefined;
  }

  /** Coalesces pointer and wheel projection without delaying native scroll suppression. */
  private scheduleProjection(): void {
    if (this.disposed || this.projectionFrame) {
      return;
    }

    this.projectionFrame = this.window.requestAnimationFrame(() => {
      this.projectionFrame = NO_PROJECTION_FRAME;
      const pointer = this.pendingPointer;
      this.pendingPointer = null;
      if (pointer) {
        this.applyPointer(pointer);
      }

      this.render(true);
    });
  }

  /** Retires queued input so cancellation or disposal cannot revive a preview. */
  private cancelProjection(): void {
    if (this.projectionFrame) {
      this.window.cancelAnimationFrame(this.projectionFrame);
      this.projectionFrame = NO_PROJECTION_FRAME;
    }

    this.pendingPointer = null;
  }

  private pointerUp(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }

    this.cancelProjection();
    this.applyPointer(event);
    if (this.gesture !== gesture) {
      return;
    }

    this.render(true);
    if (gesture.moved) {
      this.postGestureClick = gesture.pointerId;
    }

    this.release(gesture.pointerId);
    this.gesture = null;
    this.pointerOrigin = null;
    this.marquee.hidden = true;

    this.commitGesture(gesture, event);
    this.previewPositions.clear();
    this.previewConnectionPositions.clear();
    this.render();
  }

  private commitGesture(gesture: Gesture, event: PointerEvent): void {
    if (gesture.kind === GESTURE_KIND.nodes && gesture.moved) {
      this.commitNodeMove();
    } else if (gesture.kind === GESTURE_KIND.connectionMarker && gesture.moved && gesture.anchor) {
      this.commitMarkerMove(gesture);
    } else if (gesture.kind === GESTURE_KIND.nodes && gesture.anchor) {
      this.selectNode(gesture.anchor, false);
    } else if (gesture.kind === GESTURE_KIND.marquee) {
      this.commitMarquee(gesture);
    } else if (gesture.kind === GESTURE_KIND.connection && gesture.source) {
      this.commitConnection(gesture, event);
    }
  }

  private commitNodeMove(): void {
    const positions = new Map(this.previewPositions);
    this.previewPositions.clear();

    this.perform(positions.size > 1 ? "Move nodes" : "Move node", (draft) => {
      for (const [id, position] of positions) {
        draft.set({ kind: ELEMENT_KIND.node, id }, [AUTHORED_PROPERTY.position], { x: position.x, y: position.y });
      }
    });
  }

  private commitMarkerMove(gesture: Gesture): void {
    const id = gesture.anchor!;
    const position = this.previewConnectionPositions.get(id);
    this.previewConnectionPositions.clear();

    if (position && this.canPositionConnection(position)) {
      this.perform("Move link marker", (draft) => this.setConnectionPosition(draft, id, position));
    } else {
      this.status.textContent = "Place the link marker outside node cards.";
    }
  }

  private commitMarquee(gesture: Gesture): void {
    if (gesture.moved) {
      const from = worldPoint(gesture.start, this.viewport),
        to = worldPoint(gesture.current, this.viewport);
      const area = {
        left: Math.min(from.x, to.x),
        top: Math.min(from.y, to.y),
        width: Math.abs(to.x - from.x),
        height: Math.abs(to.y - from.y),
      };
      const targets = this.model.snapshot.document.nodes
        .filter((node) => {
          const bounds = this.renderer.nodeBounds(node.id);
          return bounds && intersects(bounds, area);
        })
        .map((node) => ({ kind: ELEMENT_KIND.node, id: node.id }));
      const combined = gesture.additive
        ? [...gesture.marks.map((id) => ({ kind: ELEMENT_KIND.node, id })), ...targets]
        : targets;
      this.marks.clear();
      for (const target of combined) {
        if (target.kind === ELEMENT_KIND.node) {
          this.marks.add(target.id);
        }
      }

      this.select({ targets: combined, ...(combined.length ? { primary: combined.at(-1)! } : {}) });
    } else if (!gesture.additive) {
      this.select({ targets: [] });
    }
  }

  private commitConnection(gesture: Gesture, event: PointerEvent): void {
    this.reconnectId = undefined;
    if (gesture.target && gesture.valid) {
      const type = this.connectionType.value;
      this.perform(gesture.connectionId ? "Reconnect nodes" : "Connect nodes", (draft) => {
        let id = gesture.connectionId;
        if (id) {
          const existing = draft.snapshot.document.connections.find((connection) => connection.id === id)!;
          if (existing.type !== type) {
            draft.changeType({ kind: ELEMENT_KIND.connection, id }, type);
          }

          draft.setEndpoints(id, gesture.source!, gesture.target!);
        } else {
          id = draft.createConnection(type, gesture.source!, gesture.target!);
        }

        draft.select({ targets: [{ kind: ELEMENT_KIND.connection, id }], primary: { kind: ELEMENT_KIND.connection, id } });
      });
    } else if (gesture.moved) {
      const hit = this.hit(event.clientX, event.clientY);
      if (
        !gesture.connectionId &&
        hit &&
        this.renderer.surface.contains(hit) &&
        !hit.closest(GRAPH_ENTITY_SELECTOR)
      ) {
        this.connectedNodeMenu(gesture.source!, gesture.current);
      } else {
        this.status.textContent = gesture.invalidReason ?? "Choose a compatible input port.";
      }
    }
  }

  private newGesture(kind: Gesture["kind"], event: PointerEvent, point: Point): Gesture {
    const snapshot = this.model.snapshot;
    this.pointerOrigin = { x: event.clientX, y: event.clientY };
    return {
      kind,
      pointerId: event.pointerId,
      start: point,
      current: point,
      viewport: { ...this.viewport },
      selection: snapshot.selection,
      marks: [...this.marks],
      changeId: snapshot.changeId,
      positions: new Map(),
      moved: false,
      valid: false,
    };
  }

  private cancelGesture(): void {
    this.cancelProjection();
    this.retireReconnect();
    const gesture = this.gesture;
    if (!gesture) {
      return;
    }

    this.gesture = null;
    this.pointerOrigin = null;
    this.release(gesture.pointerId);
    this.previewPositions.clear();
    this.previewConnectionPositions.clear();
    this.marquee.hidden = true;
    if (gesture.kind === GESTURE_KIND.pan) {
      this.viewport = { ...gesture.viewport };
    }
  }

  private selectTarget(target: Element, additive: boolean): void {
    const block = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.blockId);
    const node = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.nodeId);
    const connection = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.connectionId);

    if (block) {
      this.select({ targets: [{ kind: ELEMENT_KIND.block, id: block }], primary: { kind: ELEMENT_KIND.block, id: block } });
    } else if (node) {
      this.selectNode(node, additive);
    } else if (connection) {
      this.select({
        targets: [{ kind: ELEMENT_KIND.connection, id: connection }],
        primary: { kind: ELEMENT_KIND.connection, id: connection },
      });
    }
  }

  private selectNode(id: string, additive: boolean, preserveGroup = false): void {
    this.select(this.selectionController.click(this.model.selection, id, additive, preserveGroup));
  }

  private keyDown(event: KeyboardEvent): void {
    if (event.key === KEYBOARD_KEY.escape) {
      this.retireReconnect();
    }

    const target = this.target(event);
    const text = isTextEditingTarget(target);
    if (event.key === KEYBOARD_KEY.escape && (this.gesture || !this.menu.hidden)) {
      this.cancelGesture();
      this.hideMenu();
      this.render();
      this.root.focus({ preventScroll: true });
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    if (this.commands.handleKey(event)) {
      event.stopPropagation();
      return;
    }

    if (text || event.altKey) {
      return;
    }

    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const handled = this.handleSelectionKey(event, target, modifier, key);
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  private handleSelectionKey(event: KeyboardEvent, target: Element | null, modifier: boolean, key: string): boolean {
    let handled = true;
    if (modifier && !event.shiftKey && key === SELECT_ALL_KEY) {
      const targets = this.model.snapshot.document.nodes.map((node) => ({ kind: ELEMENT_KIND.node, id: node.id }));
      this.marks.clear();
      for (const target of targets) {
        this.marks.add(target.id);
      }

      this.select({ targets, ...(targets.length ? { primary: targets[0] } : {}) });
      this.render();
    } else if (
      !modifier &&
      (event.key === KEYBOARD_KEY.enter || event.key === KEYBOARD_KEY.space) &&
      target &&
      this.renderer.surface.contains(target) &&
      !target.closest(HTML_TAG.button)
    ) {
      this.selectTarget(target, event.ctrlKey || event.metaKey);
      this.render();
    } else if (!modifier && event.key === KEYBOARD_KEY.escape) {
      this.select({ targets: [] });
      this.render();
    } else {
      handled = this.handleNudgeKey(event, modifier);
    }

    return handled;
  }

  private handleNudgeKey(event: KeyboardEvent, modifier: boolean): boolean {
    if (
      !modifier &&
      NUDGE_KEYS.includes(event.key) &&
      this.model.selection.primary?.kind === ELEMENT_KIND.connection
    ) {
      const step = event.shiftKey ? KEYBOARD_NUDGE_STEP.accelerated : KEYBOARD_NUDGE_STEP.regular;
      this.nudgeConnection(this.model.selection.primary.id, {
        x: event.key === KEYBOARD_KEY.arrowLeft ? -step : event.key === KEYBOARD_KEY.arrowRight ? step : 0,
        y: event.key === KEYBOARD_KEY.arrowUp ? -step : event.key === KEYBOARD_KEY.arrowDown ? step : 0,
      });
    } else if (
      !modifier &&
      NUDGE_KEYS.includes(event.key) &&
      this.authoringNodeIds().length
    ) {
      const step = event.shiftKey ? KEYBOARD_NUDGE_STEP.accelerated : KEYBOARD_NUDGE_STEP.regular;
      const dx = event.key === KEYBOARD_KEY.arrowLeft ? -step : event.key === KEYBOARD_KEY.arrowRight ? step : 0;
      const dy = event.key === KEYBOARD_KEY.arrowUp ? -step : event.key === KEYBOARD_KEY.arrowDown ? step : 0;
      const snapshot = this.model.snapshot;
      const ids = new Set(this.authoringNodeIds());
      this.perform("Nudge nodes", (draft) => nudgeNodes(draft, snapshot.document, ids, { x: dx, y: dy }));
    } else {
      return false;
    }

    return true;
  }

  private contextMenu(event: MouseEvent): void {
    event.preventDefault();
    const target = this.target(event);
    if (target?.closest(GRAPH_DOM_SELECTORS.contextMenu)) {
      return;
    }

    const point = this.rootPoint(event.clientX, event.clientY);
    const block = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.blockId);
    const node = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.nodeId);
    const connection = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.connectionId);
    const location = block ? this.blockLocation(block) : undefined;

    if (location) {
      this.blockMenu(location.owner, undefined, point, true);
    } else if (node) {
      this.blockMenu({ kind: ELEMENT_KIND.node, id: node }, undefined, point, true);
    } else if (connection) {
      this.blockMenu({ kind: ELEMENT_KIND.connection, id: connection }, undefined, point, true);
    } else {
      this.nodeMenu(this.surfacePoint(event.clientX, event.clientY), true);
    }
  }

  private nodeMenu(point: Point, recent: boolean, anchor?: Point): void {
    const snapshot = this.model.snapshot;
    const definitions = recent
      ? recentDefinitions(snapshot.schema.nodes, this.recents.nodes, (node) => node.type)
      : [...snapshot.schema.nodes];
    const position = worldPoint(point, this.viewport);

    const entry = (definition: (typeof snapshot.schema.nodes)[number]): MenuEntry => ({
      label: definition.label,
      detail: definition.type,
      kind: MENU_ENTRY_KIND.node,
      run: () => this.createNode(definition.type, position),
    });
    const groups = recent
      ? [{ title: "Recently used nodes", entries: definitions.map(entry) }]
      : definitionGroups(definitions, (node) => node.category).map((group) => ({
          title: group.title,
          entries: group.definitions.map(entry),
        }));

    const surfaceRect = this.renderer.surface.getBoundingClientRect();
    this.showMenu(
      anchor ?? {
        x: point.x + surfaceRect.left - this.root.getBoundingClientRect().left,
        y: point.y + surfaceRect.top - this.root.getBoundingClientRect().top,
      },
      groups,
      "No recent nodes. Add a node from Add node first.",
    );
  }

  private blockMenu(owner: Owner, slotId: string | undefined, point: Point, recent: boolean): void {
    const snapshot = this.model.snapshot;
    const slots = this.slots(owner).filter((slot) => slotId === undefined || slot.id === slotId);
    const groups: MenuGroup[] = slots.map((slot) => {
      const available = snapshot.schema.blocks.filter((block) =>
        canCreateBlock(snapshot.schema, snapshot.document, owner, slot.id, block.type),
      );
      const definitions = recent ? recentDefinitions(available, this.recents.blocks, (block) => block.type) : available;
      return {
        title: `${recent ? "Recently used blocks — " : ""}${slot.label}`,
        entries: definitions.map((block) => ({
          label: block.label,
          detail: block.type,
          kind: MENU_ENTRY_KIND.block,
          run: () => this.createBlock(owner, slot.id, block.type),
        })),
      };
    });

    if (owner.kind === ELEMENT_KIND.connection) {
      const connection = snapshot.document.connections.find((item) => item.id === owner.id);
      groups.push({
        title: "Link position",
        entries: [
          {
            label: "Reset link position",
            detail: "Automatic routing",
            kind: MENU_ENTRY_KIND.command,
            disabled: connection?.position == null,
            run: () => this.resetConnectionPosition(owner.id),
          },
        ],
      });
    }

    this.showMenu(point, groups, recent ? "No compatible recent blocks." : "No compatible block definitions.");
  }

  /** Keeps newly placed marker circles outside measured card bodies; imported data remains untouched. */
  private canPositionConnection(point: Point): boolean {
    return this.model.document.nodes.every((node) => {
      const bounds = this.renderer.nodeBounds(node.id);
      return (
        !bounds ||
        point.x < bounds.left - CONNECTION_MARKER_CARD_CLEARANCE ||
        point.x > bounds.left + bounds.width + CONNECTION_MARKER_CARD_CLEARANCE ||
        point.y < bounds.top - CONNECTION_MARKER_CARD_CLEARANCE ||
        point.y > bounds.top + bounds.height + CONNECTION_MARKER_CARD_CLEARANCE
      );
    });
  }

  private resetConnectionPosition(id: string): void {
    this.perform("Reset link position", (draft) => {
      draft.unset({ kind: ELEMENT_KIND.connection, id }, [AUTHORED_PROPERTY.position]);
    });
  }

  private nudgeConnection(id: string, delta: Point): void {
    const current = this.renderer.connectionPosition(id);
    if (!current) {
      return;
    }

    const position = { x: current.x + delta.x, y: current.y + delta.y };
    if (!this.canPositionConnection(position)) {
      this.status.textContent = "Place the link marker outside node cards.";
      return;
    }

    this.perform("Nudge link marker", (draft) => this.setConnectionPosition(draft, id, position));
  }

  /** Changes declared coordinates while retaining unsupported members of an existing point. */
  private setConnectionPosition(draft: DocumentDraft, id: string, position: Point): void {
    const target = { kind: ELEMENT_KIND.connection, id };
    if (draft.snapshot.document.connections.find((connection) => connection.id === id)?.position != null) {
      draft.set(target, [AUTHORED_PROPERTY.position, "x"], position.x);
      draft.set(target, [AUTHORED_PROPERTY.position, "y"], position.y);
    } else {
      draft.set(target, [AUTHORED_PROPERTY.position], { x: position.x, y: position.y });
    }
  }

  private connectedNodeMenu(source: PortReference, point: Point): void {
    const snapshot = this.model.snapshot;
    const type = this.connectionType.value;
    const world = worldPoint(point, this.viewport);
    const position = {
      x: world.x - CONNECTED_NODE_DROP_HORIZONTAL_OFFSET,
      y: world.y - NODE_CREATION_VERTICAL_OFFSET,
    };

    const groups = definitionGroups(snapshot.schema.nodes, (definition) => definition.category)
      .map((group) => ({
        title: group.title,
        entries: group.definitions.flatMap((definition) =>
          getCompatibleNodeInputs(snapshot.schema, snapshot.document, type, source, definition.type).map((input) => ({
            label: `${definition.label} — ${input.label || input.id || "Input"}`,
            detail: definition.type,
            kind: MENU_ENTRY_KIND.node,
            inputPortId: input.id,
            run: () => {
              if (
                this.perform("Add connected node", (draft) => {
                  const id = draft.createNode(definition.type, { position });
                  draft.createConnection(type, source, { nodeId: id, portId: input.id });
                  draft.select({ targets: [{ kind: ELEMENT_KIND.node, id }], primary: { kind: ELEMENT_KIND.node, id } });
                })
              ) {
                this.recentStore.record(RECENT_DEFINITION_KIND.nodes, definition.type);
                this.root.focus({ preventScroll: true });
              }
            },
          })),
        ),
      }))
      .filter((group) => group.entries.length);

    const surface = this.renderer.surface.getBoundingClientRect();
    this.showMenu(
      this.rootPoint(surface.left + point.x, surface.top + point.y),
      groups,
      "No compatible node definitions.",
    );
  }

  private showMenu(point: Point, groups: readonly MenuGroup[], empty: string): void {
    this.retireReconnect();
    this.menuView.show(point, groups, empty, this.root.clientWidth, this.root.clientHeight);
  }

  private hideMenu(): void {
    this.menuView.hide();
  }

  private perform(label: string, edit: (draft: DocumentDraft) => void): boolean {
    const tree = this.root.getRootNode() as Document | ShadowRoot;
    const ownedFocus = tree.activeElement !== null && this.root.contains(tree.activeElement);

    this.cancelGesture();
    this.hideMenu();
    this.status.textContent = "";

    try {
      const selection = this.model.selection;
      this.localMutation = true;
      const outcome = this.model.transact(label, edit);
      this.localMutation = false;
      if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
        this.status.textContent =
          outcome.diagnostics.map((issue) => issue.message).join(" ") || "The edit was rejected.";
      }

      this.selectionController.acceptEdit(selection, this.model.selection);
      this.render();
      this.options.onChange?.();
      return outcome.kind === EDIT_OUTCOME_KIND.accepted;
    } catch (error) {
      this.status.textContent = error instanceof Error ? error.message : "The edit failed.";
      this.render();
      return false;
    } finally {
      this.localMutation = false;
      if (ownedFocus && !this.disposed && this.root.isConnected && !this.root.contains(tree.activeElement)) {
        this.root.focus({ preventScroll: true });
      }
    }
  }

  private deleteSelection(): void {
    this.retireReconnect();
    const targets: Exclude<ElementTarget, { kind: typeof ELEMENT_KIND.document }>[] = this.marks.size
      ? [...this.marks].map((id) => ({ kind: ELEMENT_KIND.node, id }))
      : this.model.snapshot.selection.targets.filter(
          (target): target is Exclude<ElementTarget, { kind: typeof ELEMENT_KIND.document }> =>
            target.kind !== ELEMENT_KIND.document,
        );
    if (!targets.length) {
      return;
    }

    this.perform("Delete selection", (draft) => removeSelection(draft, targets));
  }

  private copy(): void {
    this.retireReconnect();
    const selection = this.model.snapshot.selection;
    const targets: ElementTarget[] =
      selection.primary?.kind !== ELEMENT_KIND.block && this.marks.size
        ? [...this.marks].map((id) => ({ kind: ELEMENT_KIND.node, id }))
        : selection.targets.filter((target) => target.kind === ELEMENT_KIND.node || target.kind === ELEMENT_KIND.block);
    if (!targets.length) {
      this.status.textContent = "Select nodes or blocks to copy.";
      return;
    }

    this.clipboard = this.model.copy({ targets });
    this.pasteCount = 0;
    this.status.textContent = "Selection copied.";
    this.commands.invalidate();
    this.options.onChange?.();
  }

  private paste(): void {
    this.retireReconnect();
    if (!this.clipboard) {
      return;
    }

    const clipboard = this.clipboard;
    let owner: Owner | undefined, slot: string | undefined;
    if (clipboard.blocks.length) {
      const primary = this.model.snapshot.selection.primary;
      if (primary?.kind === ELEMENT_KIND.block) {
        const location = this.blockLocation(primary.id);
        owner = location?.owner;
        slot = location?.slot;
      } else if (primary?.kind === ELEMENT_KIND.node || primary?.kind === ELEMENT_KIND.connection) {
        owner = { kind: primary.kind, id: primary.id };
      }

      if (owner && slot === undefined) {
        const snapshot = this.model.snapshot;
        slot = this.slots(owner).find((candidate) =>
          canPasteBlocks(snapshot.schema, snapshot.document, owner!, candidate.id, clipboard.blocks),
        )?.id;
      }

      if (!owner || slot === undefined) {
        this.status.textContent = "Select a compatible node or connection slot before pasting blocks.";
        return;
      }
    }

    const offset = PASTE_OFFSET_STEP * (this.pasteCount + 1);
    if (
      this.perform("Paste selection", (draft) => {
        draft.paste(clipboard, { offset: { x: offset, y: offset }, owner, slot });
      })
    ) {
      this.pasteCount++;
    }
  }

  private selectedNodeIds(): string[] {
    const snapshot = this.model.snapshot;
    return this.marks.size ? [...this.marks] : selectedNodeIds(snapshot.document, snapshot.selection);
  }

  private authoringNodeIds(): string[] {
    return this.marks.size
      ? [...this.marks]
      : this.model.snapshot.selection.targets.flatMap((target) => (target.kind === ELEMENT_KIND.node ? [target.id] : []));
  }

  private slots(owner: Owner): readonly BlockSlotSchema[] {
    const snapshot = this.model.snapshot;
    if (owner.kind === ELEMENT_KIND.node) {
      return getNodeRules(snapshot.schema, snapshot.document, owner.id)?.blockSlots ?? [];
    }

    const connection = snapshot.document.connections.find((item) => item.id === owner.id);
    return snapshot.schema.connections.find((item) => item.type === connection?.type)?.blockSlots ?? [];
  }

  private blockLocation(id: string): Location | undefined {
    const index = getDocumentIndex(this.model.schema, this.model.document);
    const location = index.blockLocation(id);
    if (!location) {
      return undefined;
    }

    const entity = index.entity(location.owner) as {
      readonly blocks: Readonly<Record<string, readonly BlockDocument[]>>;
    };
    return { ...location, blocks: entity.blocks[location.slot]! };
  }

  private fitInternal(selectionOnly: boolean): void {
    const connectionIds = new Set(
      this.model.selection.targets.flatMap((target) => {
        if (target.kind === ELEMENT_KIND.connection) {
          return [target.id];
        }

        if (target.kind === ELEMENT_KIND.block) {
          const owner = this.blockLocation(target.id)?.owner;
          return owner?.kind === ELEMENT_KIND.connection ? [owner.id] : [];
        }

        return [];
      }),
    );
    const bounds = selectionOnly
      ? this.renderer.contentBounds(new Set(this.selectedNodeIds()), connectionIds)
      : this.renderer.contentBounds();
    if (!bounds.length) {
      return;
    }

    const left = Math.min(...bounds.map((rect) => rect.left)),
      top = Math.min(...bounds.map((rect) => rect.top));
    const right = Math.max(...bounds.map((rect) => rect.left + rect.width)),
      bottom = Math.max(...bounds.map((rect) => rect.top + rect.height));

    this.viewport = fitBounds(
      { left, top, width: Math.max(right - left, MINIMUM_FIT_EXTENT), height: Math.max(bottom - top, MINIMUM_FIT_EXTENT) },
      this.renderer.surface.clientWidth,
      this.renderer.surface.clientHeight,
      selectionOnly ? FIT_SELECTION_PADDING : GRAPH_FIT_PADDING,
    );
  }

  private jump(id: string): void {
    const bounds = this.renderer.nodeBounds(id);
    if (!bounds) {
      return;
    }

    this.recordNavigation();
    this.select({ targets: [{ kind: ELEMENT_KIND.node, id }], primary: { kind: ELEMENT_KIND.node, id } });
    this.viewport = {
      ...this.viewport,
      x: this.renderer.surface.clientWidth / 2 - (bounds.left + bounds.width / 2) * this.viewport.scale,
      y: this.renderer.surface.clientHeight / 2 - (bounds.top + bounds.height / 2) * this.viewport.scale,
    };
    this.render();
  }

  private recordNavigation(): void {
    this.history.record(this.navigation());
  }

  private navigate(source: Navigation[], destination: Navigation[]): void {
    const saved = this.history.navigate(source, destination, this.navigation());
    if (!saved) {
      return;
    }

    this.cancelGesture();
    this.viewport = { ...saved.viewport };
    this.marks.clear();
    for (const id of saved.marks) {
      this.marks.add(id);
    }

    this.select(saved.selection);
    this.render();
  }

  private navigation(): Navigation {
    return { viewport: { ...this.viewport }, selection: this.model.snapshot.selection, marks: [...this.marks] };
  }

  private select(selection: EditorSelection): void {
    this.retireReconnect();
    this.selectionController.select(selection);
    this.setSelection(selection);
    this.options.onChange?.();
  }

  private setSelection(selection: EditorSelection): void {
    this.localMutation = true;
    try {
      this.model.select(selection);
      this.selectionController.acceptLocal(this.model.selection);
    } finally {
      this.localMutation = false;
    }
  }

  private validViewport(viewport: GraphViewport): GraphViewport {
    const parsed = parseGraphViewport(viewport);
    if (!parsed) {
      throw new TypeError("Graph viewport needs finite coordinates and a supported scale.");
    }

    return parsed;
  }

  private retireReconnect(): void {
    if (this.reconnectId !== undefined) {
      this.reconnectId = undefined;
      this.status.textContent = "";
    }
  }

  private port(target: Element): PortReference | null {
    const element = target.closest<HTMLElement>(GRAPH_DOM_SELECTORS.port);
    const nodeId = closestGraphAttribute(element, GRAPH_DOM_ATTRIBUTES.nodeId);
    const portId = element?.getAttribute(GRAPH_DOM_ATTRIBUTES.portId);
    return nodeId != null && portId != null ? { nodeId, portId } : null;
  }

  private hit(x: number, y: number): Element | null {
    const tree = this.root.getRootNode() as Document | ShadowRoot;
    const element = tree.elementFromPoint(x, y);
    return element && this.root.contains(element) ? element : null;
  }

  private target(event: Event): Element | null {
    const target = event.composedPath()[0];
    return target instanceof this.window.Element ? target : null;
  }

  private surfacePoint(x: number, y: number): Point {
    const rect = this.renderer.surface.getBoundingClientRect();
    return { x: x - rect.left, y: y - rect.top };
  }

  private rootPoint(x: number, y: number): Point {
    const rect = this.root.getBoundingClientRect();
    return { x: x - rect.left, y: y - rect.top };
  }

  private release(id: number): void {
    try {
      if (this.renderer.surface.hasPointerCapture(id)) {
        this.renderer.surface.releasePointerCapture(id);
      }
    } catch {
      /* Removed captures are already retired. */
    }
  }

  private checkActive(): void {
    if (this.disposed) {
      throw new Error("This graph view has been disposed.");
    }
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
    const element = this.document.createElement(tag);
    if (className) {
      element.className = className;
    }

    return element;
  }
}
