import { equalJson, getDocumentIndex, type BindingContext } from "../../model/index.js";
import {
  PANEL_KIND,
  RUNTIME_EVENT,
  cloneJson,
  type JsonObject,
  type JsonValue,
  type CustomPanelSchema,
  type OptionItem,
} from "../../contracts/index.js";
import type { DocumentModel } from "../document/index.js";
import { EditorServices } from "../operations/index.js";
import { PanelActions } from "./runtime-actions.js";
import { PanelCalls } from "./runtime-calls.js";
import { PanelOptions } from "./runtime-options.js";
import { PanelReads } from "./runtime-reads.js";
import { PanelLocalState } from "./runtime-state.js";
import {
  type CustomPanelSnapshot,
  type PanelOptionsAvailability,
  type PanelRow,
  type RuntimeCallbacks,
  type RuntimeProviders,
} from "./types.js";

/** Coordinates transient panel state and requests with authored document context. */
export class CustomPanelRuntime {
  private definition: CustomPanelSchema;
  private visible = false;
  private disposed = false;
  private syncing = false;
  private contextKey: string;
  private lastSelection: unknown;
  private readonly local: PanelLocalState;
  private readonly calls: PanelCalls;
  private readonly actions: PanelActions;
  private readonly options: PanelOptions;
  private readonly reads: PanelReads;
  private readonly subscribers = new Map<() => void, () => void>();

  /** Takes detached ownership of one declaration and its initial local values. */
  constructor(
    private readonly model: DocumentModel,
    definition: CustomPanelSchema,
    providers: RuntimeProviders = {},
    callbacks: RuntimeCallbacks = {},
  ) {
    this.definition = cloneJson(definition);
    const services = providers.services ?? new EditorServices(providers);
    this.local = new PanelLocalState(definition.initialValues, {
      definition: () => this.definition,
      context: () => this.context,
      disposed: () => this.disposed,
      metadataHints: () => providers.metadataHints,
      changedInputs: () => this.changedInputs(),
      notify: () => this.notify(),
    });
    this.calls = new PanelCalls(model, {
      context: () => this.context,
      active: () => this.requestsActive(),
    });
    this.options = new PanelOptions(model, services, {
      definition: () => this.definition,
      context: () => this.context,
      active: () => this.requestsActive(),
    });
    this.contextKey = this.calls.modelKey();
    this.lastSelection = this.model.snapshot.selection;
    this.reads = new PanelReads(model, services, this.calls, this.local, {
      definition: () => this.definition,
      context: () => this.context,
      visible: () => this.requestsActive(),
      disposed: () => this.disposed,
      notify: () => this.notify(),
      retireChangedBindings: () => this.retireChangedBindings(),
    });
    this.actions = new PanelActions(model, services, this.calls, this.local, {
      definition: () => this.definition,
      context: () => this.context,
      active: () => this.requestsActive(),
      fieldEditable: (id) => this.fieldEditable(id),
      notify: () => this.notify(),
      resultChanged: () => this.resultChanged(),
      reconcileDocument: () => this.reconcileDocument(),
      documentChanged: () => callbacks.onDocumentChange?.(),
    });
    this.initializeStatuses();
    if (callbacks.onChange) {
      this.subscribe(callbacks.onChange);
    }
  }

  /** Returns a detached copy of the active declaration. */
  get schema(): CustomPanelSchema {
    return cloneJson(this.definition);
  }

  /** Whether this panel is effectively visible. */
  get isVisible(): boolean {
    return !this.disposed && this.visible;
  }

  /** Whether this runtime has released its requests and subscribers. */
  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Subscribes to panel updates. Unsubscribe and abort both release this registration. */
  subscribe(listener: () => void, signal?: AbortSignal): () => void {
    if (this.disposed || signal?.aborted) {
      return () => undefined;
    }

    const registered = (): void => listener();
    const unsubscribe = (): void => {
      this.subscribers.delete(registered);
      signal?.removeEventListener(RUNTIME_EVENT.abort, unsubscribe);
    };
    this.subscribers.set(registered, unsubscribe);
    signal?.addEventListener(RUNTIME_EVENT.abort, unsubscribe, { once: true });
    return unsubscribe;
  }

  /** Returns detached panel state and operation feedback. */
  get snapshot(): CustomPanelSnapshot {
    const error = this.local.feedback();
    return cloneJson({
      state: this.local.state(),
      reads: this.reads.statuses,
      actions: this.actions.statuses,
      ...(error ? { error } : {}),
    });
  }

  /** Captures the authored document, exact primary target, graph selection and local panel state. */
  get context(): BindingContext {
    const snapshot = this.model.snapshot;
    const primary = snapshot.selection.primary;
    const target = primary ? getDocumentIndex(snapshot.schema, snapshot.document).entity(primary) : undefined;

    return {
      document: snapshot.document,
      selection: snapshot.selection,
      panel: cloneJson(this.local.state()),
      ...(target === undefined ? {} : { target }),
    };
  }

  /** Reconciles schema and captured authored context; only declared transitions start automatic reads. */
  private sync(definition: CustomPanelSchema, visible: boolean): void {
    if (this.disposed || this.syncing) {
      return;
    }

    const changedDefinition = !equalJson(this.definition, definition);
    const contextKey = this.calls.modelKey();
    const selection = this.model.snapshot.selection;
    const changedSelection = !equalJson(selection, this.lastSelection);
    const changedContext = contextKey !== this.contextKey;
    const opened = visible && !this.visible;
    if (!changedDefinition && !changedContext && visible === this.visible) {
      return;
    }

    this.syncing = true;
    try {
      // Accepted results and row keys belong to the declaration and authored context that produced them.
      if (changedDefinition || changedContext) {
        this.retire();
        this.local.clearResultsAndSelections();
      } else if (!visible && this.visible) {
        this.retire(true);
      }

      if (changedDefinition) {
        this.updateDefinition(definition);
      }

      this.contextKey = contextKey;
      this.lastSelection = selection;
      this.visible = visible;
      if (!visible && (changedSelection || changedContext)) {
        this.reads.deferSelectionReads();
      }
    } finally {
      this.syncing = false;
    }

    if (this.requestsActive()) {
      this.reads.startTriggeredReads(opened, changedDefinition, changedSelection, changedContext);
    }

    this.notify();
  }

  /** Applies a visibility transition to the active declaration. */
  setVisible(visible: boolean): void {
    this.reconcileDocument(visible);
  }

  private updateDefinition(definition: CustomPanelSchema): void {
    this.definition = cloneJson(definition);
    this.initializeStatuses();
    this.local.removeUndeclaredSelections(definition.lists);
  }

  /** Whether a field can edit local values. */
  fieldEditable(id: string): boolean {
    return this.contextCurrent() && this.local.fieldEditable(id);
  }

  /**
   * Publishes an explicit input and its direct dependent resets. A group header can edit its eligible toggle field.
   * @param id Declared field ID.
   * @param value Proposed local input.
   * @param toggleGroupId Group whose eligible toggle header initiated the edit.
   * @returns True for an applied or unchanged input, false for a rejected or unavailable edit.
   * @throws RangeError for a nonfinite numeric input or invalid declared numeric bounds.
   */
  setField(id: string, value: JsonValue, toggleGroupId?: string): boolean {
    return this.contextCurrent() && this.local.setField(id, value, toggleGroupId);
  }

  /** Restores the field default or clears its local input. */
  resetField(id: string): void {
    if (this.contextCurrent()) {
      this.local.resetField(id);
    }
  }

  /** Selects available typed row keys without changing authored history. */
  selectRows(id: string, keys: readonly (string | number)[]): void {
    if (this.contextCurrent()) {
      this.local.selectRows(id, keys);
    }
  }

  /** Projects rows through the list's declared bindings. */
  listRows(id: string): readonly PanelRow[] {
    return this.local.listRows(id);
  }

  /** Reports whether a field's operation options can load. */
  optionsAvailability(id: string): PanelOptionsAvailability {
    return this.options.availability(id);
  }

  /** Returns accepted options if the field's current request has completed. */
  peekOptions(id: string): readonly OptionItem[] | undefined {
    return this.options.peek(id);
  }

  /** Loads detached options for a field's current operation request. */
  loadOptions(id: string): Promise<readonly OptionItem[]> {
    return this.options.load(id);
  }

  /** Clears cached options and retires in-flight loads for a deliberate retry. */
  refreshOptions(): void {
    if (!this.disposed) {
      this.options.refresh();
      this.notify();
    }
  }

  /** Refreshes a manual read or retries a failed read. */
  refreshRead(id: string): void {
    this.reads.refreshRead(id);
  }

  /** Whether an explicit action has a declared operation, provider, inputs and enabled condition. */
  actionEnabled(id: string): boolean {
    return this.actions.enabled(id);
  }

  /** Executes one explicit action; only its editor-aware result may propose an undoable graph change. */
  runAction(id: string): Promise<void> {
    return this.actions.run(id);
  }

  private reconcileDocument(visible = this.visible): void {
    const currentDefinition = this.model.snapshot.schema.panels.find(
      (panel) => panel.kind === PANEL_KIND.custom && panel.id === this.definition.id,
    );
    if (!currentDefinition || currentDefinition.kind !== PANEL_KIND.custom) {
      this.dispose();
      return;
    }

    this.sync(currentDefinition, visible);
  }

  /** Replaces detached observations and resumes eligible reads whose required bindings became available. */
  setObservation(value: JsonObject): void {
    if (!this.local.replaceObservation(value)) {
      return;
    }

    this.resultChanged();
    this.notify();
  }

  /** Cancels pending work and prevents any later provider completion from publishing. */
  dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.retire();
      this.calls.dispose();
      this.options.dispose();
      for (const unsubscribe of this.subscribers.values()) {
        unsubscribe();
      }
    }
  }

  private changedInputs(): void {
    this.actions.changedInputs();
    this.reads.changedInputs();
    this.resultChanged();
    this.notify();
  }

  private resultChanged(): void {
    this.local.pruneSelection();
    this.retireChangedBindings();
    this.reads.resumeWaiting();
  }

  private retireChangedBindings(): void {
    // Read invalidation can remove results or selections used by pending action bindings.
    this.reads.retireChangedBindings();
    this.actions.retireChangedBindings();
  }

  private retire(preserveAccepted = false): void {
    if (preserveAccepted) {
      this.reads.deferSelectionReads(true);
    }
    this.reads.retirePending();
    this.actions.retireContext(preserveAccepted);
    this.calls.retire();
    this.reads.retireContext(preserveAccepted);
  }

  private initializeStatuses(): void {
    this.reads.initializeStatuses();
    this.actions.initializeStatuses();
    this.local.initializeSelections();
  }

  private contextCurrent(): boolean {
    return !this.disposed && !this.syncing && this.contextKey === this.calls.modelKey();
  }

  private requestsActive(): boolean {
    return this.visible && this.contextCurrent();
  }

  private notify(): void {
    if (!this.contextCurrent()) {
      return;
    }

    this.options.sync();
    for (const listener of [...this.subscribers.keys()]) {
      if (!this.subscribers.has(listener)) {
        continue;
      }

      try {
        listener();
      } catch {
        /* A subscriber cannot interrupt a panel operation. */
      }
    }
  }
}
