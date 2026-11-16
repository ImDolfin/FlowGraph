import type { EditorDocument } from "../contracts/document.js";
import type { DockSide } from "../contracts/panels.js";
import type { EditorSchema } from "../contracts/schema.js";
import type { DocumentModel } from "../editing/document-model.js";
import type { DocumentModelOptions } from "../editing/types.js";
import type { PanelLayoutState } from "./layout/types.js";
import type { ActionProvider, Annotation, DataOptionsProvider, Diagnostic, ObservationProvider, OperationProvider } from "../contracts/providers.js";
import type { CustomPanelSnapshot } from "../panels/types.js";
import type { GraphViewSnapshot, GraphViewport } from "../graph/types.js";

/** Editor preferences kept outside authored graph data. */
export interface WorkbenchPreferences {
  readonly snapNodesToGrid: boolean;
  readonly graphGridSize: number;
  readonly reduceMotion: boolean;
  /** Maximum visible rows in a detached execution timeline. */
  readonly executionTimelineRows: number;
}

/** Minimal optional storage for scoped workbench preferences and geometry. */
export interface WorkbenchStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Inputs to one independently owned editor shell. */
export interface WorkbenchOptions {
  readonly schema: EditorSchema;
  readonly document: EditorDocument;
  readonly documentOptions?: DocumentModelOptions;
  /** Supplies raw option data through named read contracts, independently of transport. */
  readonly dataOptions?: DataOptionsProvider;
  /** Executes explicit inspector or panel actions that may propose authored graph changes. */
  readonly actions?: ActionProvider;
  /** Invokes declared panel reads and supplies fallback options and explicit actions. */
  readonly operations?: OperationProvider;
  /** Subscribes to detached full feedback snapshots for this workbench's document. */
  readonly observations?: ObservationProvider;
  readonly preferences?: Partial<WorkbenchPreferences>;
  /** Persistence is enabled only with an explicit storage object and storage key. */
  readonly storage?: WorkbenchStorage;
  readonly storageKey?: string;
  /** Moves this instance-owned host control element into the leading toolbar slot. */
  readonly toolbarStart?: HTMLElement;
  /** Initial canvas navigation; valid matching persisted navigation takes precedence. */
  readonly viewport?: GraphViewport;
  /** Initial detached UI state; persisted instance state takes precedence. */
  readonly initialUi?: Partial<WorkbenchUiSnapshot>;
}

/** Detached panel visibility and geometry; IDs come directly from schema. */
export interface WorkbenchPanelState {
  readonly visible: boolean;
  readonly layout: PanelLayoutState;
}

/** Detached instance UI state, separate from document history. */
export interface WorkbenchUiSnapshot {
  readonly panels: Readonly<Record<string, WorkbenchPanelState>>;
  readonly panelOrder: readonly string[];
  readonly preferences: WorkbenchPreferences;
  readonly compact: boolean;
  readonly toolbarCollapsed: boolean;
  /** Active panel ID for each schema-declared tab group. */
  readonly activeTabs?: Readonly<Record<string, string>>;
}

/** Public lifetime and state boundary of a mounted workbench shell. */
export interface Workbench {
  /** Owned host element with an open shadow root; disposal removes only this element. */
  readonly root: HTMLElement;
  readonly model: DocumentModel;
  readonly uiSnapshot: WorkbenchUiSnapshot;
  /** Detached graph viewport/navigation state, or null when no graph panel is declared. */
  readonly graphSnapshot: GraphViewSnapshot | null;
  /** Reconciles schema panels and schedules their current layout after external model changes. */
  refresh(): void;
  /** Changes visibility without discarding floating geometry. */
  setPanelVisible(id: string, visible: boolean): void;
  /** Moves a panel to an edge or floating placement, optionally beside another edge panel. */
  dockPanel(id: string, side: DockSide, relativeTo?: string, placement?: "before" | "after"): void;
  /** Restores schema-defined geometry and ordering, preserving panel visibility and preferences. */
  resetLayout(): void;
  /** Updates supported preferences; invalid values leave the corresponding preference unchanged. */
  setPreferences(preferences: Partial<WorkbenchPreferences>): void;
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
  /** Restores a validated canvas transform without changing authored positions. */
  setGraphViewport(viewport: GraphViewport): void;
  /** Releases listeners, observers, queued layout work and the owned root; safe to repeat. */
  dispose(): void;
}
