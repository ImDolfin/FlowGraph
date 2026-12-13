import type { DockSide, PanelSchema, Annotation, Diagnostic } from "../contracts/index.js";
import type { DockPlacement } from "./layout/types.js";
import type { DocumentModel, EditorOptions, ModelChange, CustomPanelSnapshot } from "../application/index.js";
import type { PanelLayoutState } from "./layout/types.js";
import type { GraphConnectionStyle, GraphNavigationOptions, GraphViewSnapshot, GraphViewport } from "./graph/types.js";
import type { MetadataHintRegistry } from "./fields/metadata-registry.js";
import type { KeyValueStorage } from "./ui/dom.js";
import type { CommandRegistry } from "./ui/commands.js";
import type { WorkbenchTheme } from "./themes/index.js";

/** Editor preferences kept outside authored graph data. */
export interface WorkbenchPreferences {
  readonly snapNodesToGrid: boolean;
  /** Positive finite distance between grid lines and snap points. */
  readonly graphGridSize: number;
  /** Connection shape for this view; omitted values use curved connections. */
  readonly connectionStyle?: GraphConnectionStyle;
  readonly reduceMotion: boolean;
  /** Positive safe-integer count of visible rows in generated panel lists. */
  readonly listVisibleRows: number;
  /** @deprecated Use listVisibleRows. Accepted when restoring earlier preferences. */
  readonly executionTimelineRows: number;
}

/** Minimal optional storage for scoped workbench preferences and geometry. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Preserve this augmentable public interface.
export interface WorkbenchStorage extends KeyValueStorage {}

/** Menu choices independent of valid programmatic and persisted preference values. */
export interface WorkbenchPreferencePresets {
  /** Positive finite grid distances in menu order; an empty list leaves only the current value. */
  readonly graphGridSizes?: readonly number[];
  /** Positive safe-integer row counts in menu order; an empty list leaves only the current value. */
  readonly listVisibleRows?: readonly number[];
}

/** Inputs to one independently owned editor shell. */
export interface WorkbenchOptions extends EditorOptions {
  /** Application renderers take precedence over the built-in panel factories. */
  readonly panelRenderers?: readonly PanelContentFactory[];
  /** Optional per-mount metadata presentation vocabulary. */
  readonly metadataHints?: MetadataHintRegistry;
  readonly preferences?: Partial<WorkbenchPreferences>;
  /** Per-mount menu choices; omitted lists use the standard presets. */
  readonly preferencePresets?: WorkbenchPreferencePresets;
  /** Additional versioned visual themes available in this instance's chooser. */
  readonly themes?: readonly WorkbenchTheme[];
  /** Initial theme after stored and initial UI choices; defaults to system. */
  readonly defaultThemeId?: string;
  /** Per-mount zoom, fitting and retention settings; omitted values use the standard defaults. */
  readonly graphNavigation?: GraphNavigationOptions;
  /** Persistence is enabled only with an explicit storage object and storage key. */
  readonly storage?: WorkbenchStorage;
  readonly storageKey?: string;
  /** Moves this instance-owned host control element into the leading toolbar slot. */
  readonly toolbarStart?: HTMLElement;
  /** Initial finite canvas navigation; matching persisted state takes precedence and measured bounds constrain scale. */
  readonly viewport?: GraphViewport;
  /** Initial detached UI state; persisted instance state takes precedence. */
  readonly initialUi?: Partial<WorkbenchUiSnapshot>;
}

/** Context supplied whenever a schema panel or its model/UI state changes. */
export interface PanelContext {
  readonly model: DocumentModel;
  readonly definition: PanelSchema;
  readonly preferences: WorkbenchPreferences;
  readonly annotations: readonly Annotation[];
  readonly diagnostics: readonly Diagnostic[];
}

/** A panel's owned content lifetime, separate from its shell and geometry. */
export interface PanelView {
  update(context: PanelContext): void;
  setVisible(visible: boolean): void;
  layout(): void;
  dispose(): void;
}

/** Runtime extension for JSON schema panels; schema data never contains callbacks. */
export interface PanelContentFactory {
  readonly key: string;
  matches(definition: PanelSchema): boolean;
  create(body: HTMLElement, definition: PanelSchema, context: PanelContext): PanelView;
}

/** Graph capabilities are available only while a graph view is mounted. */
export interface WorkbenchGraph {
  readonly snapshot: GraphViewSnapshot;
  fit(selectionOnly?: boolean): void;
  addNode(type?: string): void;
  copy(): void;
  paste(): void;
  toggleMark(): void;
  clearMarks(): void;
  layout(): void;
  clearRecentAdditions(): void;
  setViewport(viewport: GraphViewport): void;
  execute(action: string): boolean;
  canExecute(action: string): boolean;
}

/** Event names published by a mounted workbench. */
export const WORKBENCH_EVENT = Object.freeze({ change: "change", ui: "ui", viewport: "viewport" } as const);

/** Workbench events keep authored changes, UI preferences and navigation separate. */
export interface WorkbenchEventMap {
  readonly [WORKBENCH_EVENT.change]: ModelChange;
  readonly [WORKBENCH_EVENT.ui]: WorkbenchUiSnapshot;
  readonly [WORKBENCH_EVENT.viewport]: GraphViewport;
}

/** Detached panel visibility and geometry; IDs come directly from schema. */
export interface WorkbenchPanelState {
  readonly visible: boolean;
  readonly layout: PanelLayoutState;
  /** Current tab group; null separates this panel from schema-declared groups. */
  readonly tabGroupId?: string | null;
}

/** Detached instance UI state, separate from document history. */
export interface WorkbenchUiSnapshot {
  /** Selected visual theme; system retains host styling and OS appearance. */
  readonly themeId: string;
  readonly panels: Readonly<Record<string, WorkbenchPanelState>>;
  readonly panelOrder: readonly string[];
  readonly preferences: WorkbenchPreferences;
  /** Layout mode measured from the current host width. */
  readonly compact: boolean;
  readonly toolbarCollapsed: boolean;
  /** Active panel ID for each declared or runtime tab group. */
  readonly activeTabs?: Readonly<Record<string, string>>;
}

/** Public lifetime and state boundary of a mounted workbench shell. */
export interface Workbench {
  /** Owned host element with an open shadow root; disposal removes only this element. */
  readonly root: HTMLElement;
  /** Selected visual theme, separate from authored document data. */
  readonly themeId: string;
  readonly model: DocumentModel;
  readonly commands: CommandRegistry<Workbench>;
  readonly graph: WorkbenchGraph | null;
  readonly uiSnapshot: WorkbenchUiSnapshot;
  /** Detached graph viewport/navigation state, or null when no graph panel is declared. */
  readonly graphSnapshot: GraphViewSnapshot | null;
  /** Observes this mount. Abort or call the returned function to unsubscribe. */
  on<K extends keyof WorkbenchEventMap>(
    event: K,
    listener: (value: WorkbenchEventMap[K]) => void,
    signal?: AbortSignal,
  ): () => void;
  /** Explicitly re-reads schema panels; model edits update mounted views automatically. */
  refresh(): void;
  /** Changes visibility without discarding floating geometry. */
  setPanelVisible(id: string, visible: boolean): void;
  /** Moves a panel to an edge or floating placement, optionally beside another edge panel. */
  dockPanel(id: string, side: DockSide, relativeTo?: string, placement?: DockPlacement): void;
  /** Merges the source window's tabs into the target window without changing panel contents.
   * @param sourceId Any panel in the source window.
   * @param targetId Any panel in the destination window.
   * @throws {RangeError} If either panel is unknown.
   * @throws {TypeError} If either panel is the central graph canvas.
   * @throws {Error} If the workbench has been disposed.
   */
  mergePanels(sourceId: string, targetId: string): void;
  /** Separates a panel into its own floating window.
   * @param id Panel to detach from its tab group or dock.
   * @throws {RangeError} If the panel is unknown.
   * @throws {TypeError} If the panel is the central graph canvas.
   * @throws {Error} If the workbench has been disposed.
   */
  detachPanel(id: string): void;
  /** Restores schema-defined geometry and ordering, preserving panel visibility and preferences. */
  resetLayout(): void;
  /** Updates supported preferences; invalid values leave the corresponding preference unchanged. */
  setPreferences(preferences: Partial<WorkbenchPreferences>): void;
  /**
   * Selects a registered visual theme without changing the document or authored history.
   * @param id Built-in or registered theme identity.
   * @throws {RangeError} If the theme is not registered.
   * @throws {Error} If the workbench has been disposed.
   */
  setTheme(id: string): void;
  /** Returns the owned content region for a declared panel; feature renderers own its children. */
  panelBody(id: string): HTMLElement;
  /** Returns detached generated-panel state and operation feedback; built-in panels return null. */
  panelSnapshot(id: string): CustomPanelSnapshot | null;
  /** Supplies a detached annotation snapshot addressed only by authored identities. */
  setAnnotations(annotations: readonly Annotation[]): void;
  /** Supplies detached validation issues for graph feedback without invoking validation. */
  setDiagnostics(diagnostics: readonly Diagnostic[]): void;
  /** Fits all nodes, or only selected nodes, without changing authored positions/history. */
  fitGraph(selectionOnly?: boolean): void;
  /** Adds a declared node, or opens the creation menu when no type is given. */
  addNode(type?: string): void;
  /** Copies selected authored elements into this instance's clipboard. */
  copySelection(): void;
  /** Pastes a copy of this instance's clipboard as one edit. */
  pasteSelection(): void;
  /** Toggles navigation marks for selected nodes. */
  toggleMark(): void;
  /** Clears all navigation marks without changing authored data. */
  clearMarks(): void;
  /** Arranges nodes on a grid as one undoable edit. */
  layoutGraph(): void;
  /** Clears this instance's recent-definition list. */
  clearRecentAdditions(): void;
  /** Restores a finite canvas transform within the measured navigation range.
   * @param viewport Finite coordinates and a positive finite scale; clamping preserves the canvas center.
   * @throws {TypeError} If the transform has invalid coordinates or scale.
   */
  setGraphViewport(viewport: GraphViewport): void;
  /** Releases listeners, observers, queued layout work and the owned root; safe to repeat. */
  dispose(): void;
}
