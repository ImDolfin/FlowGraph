import type { BindingContext } from "../bindings/evaluate.js";
import { equalJson } from "../bindings/json-path.js";
import type { EditorDocument } from "../contracts/document.js";
import type { JsonObject, JsonValue } from "../contracts/json.js";
import { PANEL_KIND, type CustomPanelSchema, type PanelAction } from "../contracts/panels.js";
import { DIAGNOSTIC_SEVERITY, type Diagnostic } from "../contracts/providers.js";
import { cloneJson } from "../contracts/serialization.js";
import { getDocumentIndex } from "../core/indexes.js";
import type { DocumentModel } from "../editing/document-model.js";
import { EDIT_OUTCOME_KIND } from "../editing/types.js";
import { matchesInspectorCondition, resolveInspectorBinding } from "../fields/metadata.js";
import { EditorServices } from "../services/editor-services.js";
import { empty, PanelCalls, type PendingCall } from "./runtime-calls.js";
import { PanelReads } from "./runtime-reads.js";
import { message, own, PanelLocalState, put } from "./runtime-state.js";
import {
  PANEL_OPERATION_STATUS,
  type CustomPanelSnapshot,
  type PanelOperationStatus,
  type PanelRow,
  type RuntimeCallbacks,
  type RuntimeProviders,
} from "./types.js";

/** Coordinates transient panel state and requests with authored document context. */
export class CustomPanelRuntime {
  private definition: CustomPanelSchema;
  private actions = own<PanelOperationStatus>();
  private readonly pendingActions = new Map<string, PendingCall>();
  private visible = false;
  private disposed = false;
  private contextKey: string;
  private lastSelection: unknown;
  private readonly services: EditorServices;
  private readonly local: PanelLocalState;
  private readonly calls: PanelCalls;
  private readonly reads: PanelReads;

  /** Takes detached ownership of one declaration and its initial local values. */
  constructor(
    private readonly model: DocumentModel,
    definition: CustomPanelSchema,
    providers: RuntimeProviders,
    private readonly callbacks: RuntimeCallbacks,
  ) {
    this.definition = cloneJson(definition);
    this.services = providers.services ?? new EditorServices(providers);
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
      active: () => !this.disposed && this.visible,
    });
    this.contextKey = this.calls.modelKey();
    this.lastSelection = this.model.snapshot.selection;
    this.reads = new PanelReads(model, this.services, this.calls, this.local, {
      definition: () => this.definition,
      context: () => this.context,
      visible: () => this.visible,
      disposed: () => this.disposed,
      notify: () => this.notify(),
      retireChangedBindings: () => this.retireChangedBindings(),
    });
    this.initializeStatuses();
  }

  /** Returns detached panel state and operation feedback. */
  get snapshot(): CustomPanelSnapshot {
    const error = this.local.feedback();
    return cloneJson({
      state: this.local.state(),
      reads: this.reads.statuses,
      actions: this.actions,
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
  sync(definition: CustomPanelSchema, visible: boolean): void {
    if (this.disposed) {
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

    // Accepted results and row keys belong to the declaration and authored context that produced them.
    if (changedDefinition || changedContext) {
      this.retire();
      this.local.clearResultsAndSelections();
    } else if (!visible && this.visible) {
      // Closing the panel retires pending work while preserving accepted data.
      this.retire(true);
    }

    if (changedDefinition) {
      this.updateDefinition(definition);
    }

    this.contextKey = contextKey;
    this.lastSelection = selection;
    this.visible = visible;
    if (!visible) {
      this.notify();
      return;
    }

    this.reads.startTriggeredReads(opened, changedDefinition, changedSelection, changedContext);

    this.notify();
  }

  private updateDefinition(definition: CustomPanelSchema): void {
    this.definition = cloneJson(definition);
    this.initializeStatuses();
    this.local.removeUndeclaredSelections(definition.lists);
  }

  /** Whether a field can edit local values. */
  fieldEditable(id: string): boolean {
    return this.local.fieldEditable(id);
  }

  /** Publishes an explicit input and its direct dependent resets. */
  setField(id: string, value: JsonValue): void {
    this.local.setField(id, value);
  }

  /** Restores the field default or clears its local input. */
  resetField(id: string): void {
    this.local.resetField(id);
  }

  /** Selects available typed row keys without changing authored history. */
  selectRows(id: string, keys: readonly (string | number)[]): void {
    this.local.selectRows(id, keys);
  }

  /** Projects rows through the list's declared bindings. */
  listRows(id: string): readonly PanelRow[] {
    return this.local.listRows(id);
  }

  /** Refreshes a manual read or retries a failed read. */
  refreshRead(id: string): void {
    this.reads.refreshRead(id);
  }

  /** Whether an explicit action has a declared operation, provider, inputs and enabled condition. */
  actionEnabled(id: string): boolean {
    const action = this.definition.actions.find((action) => action.id === id);
    if (!action || this.disposed || !this.visible || this.pendingActions.has(id)) {
      return false;
    }

    if (
      !this.model.snapshot.schema.operations.some((operation) => operation.id === action.operation.operationId) ||
      !this.services.canRunAction
    ) {
      return false;
    }

    if (action.fieldId && !this.fieldEditable(action.fieldId)) {
      return false;
    }

    return (
      resolveInspectorBinding(action.operation.request, this.context).found &&
      matchesInspectorCondition(action.enabledWhen, this.context)
    );
  }

  /** Executes one explicit action; only its editor-aware result may propose an undoable graph change. */
  async runAction(id: string): Promise<void> {
    const action = this.definition.actions.find((action) => action.id === id);
    if (!action || !this.actionEnabled(id)) {
      return;
    }

    const pending = this.calls.capture(action.operation);
    if (!pending) {
      return;
    }

    this.pendingActions.set(id, pending);
    put(this.actions, id, { status: PANEL_OPERATION_STATUS.loading });
    this.notify();
    try {
      const {
        value,
        document: candidate,
        diagnostics,
      } = await this.services.runAction(pending.call, pending.document, pending.request.signal);
      // The provider may complete after cancellation or after this action ID has a newer invocation.
      if (!this.calls.accepts(pending) || this.pendingActions.get(id) !== pending) {
        return;
      }

      if (candidate && !this.applyActionDocument(action, candidate)) {
        return;
      }

      this.finishAction(id, value, diagnostics, Boolean(candidate));
    } catch (failure) {
      if (this.calls.accepts(pending) && this.pendingActions.get(id) === pending) {
        put(this.actions, id, { status: PANEL_OPERATION_STATUS.error, message: message(failure) });
      }
    } finally {
      pending.request.retire();
      if (this.pendingActions.get(id) === pending) {
        this.pendingActions.delete(id);
      }

      this.notify();
    }
  }

  private finishAction(id: string, value: JsonValue, diagnostics: readonly Diagnostic[] | undefined, candidate: boolean): void {
    // Remove this invocation before publishing values that may invalidate other calls.
    this.pendingActions.delete(id);
    this.local.setResult(id, cloneJson(value));
    put(this.actions, id, {
      status: diagnostics?.some((item) => item.severity === DIAGNOSTIC_SEVERITY.error)
        ? PANEL_OPERATION_STATUS.error
        : empty(value)
          ? PANEL_OPERATION_STATUS.empty
          : PANEL_OPERATION_STATUS.success,
      ...(diagnostics?.length ? { diagnostics, message: diagnostics.map((item) => item.message).join("\n") } : {}),
    });
    this.local.pruneSelection();
    this.retireChangedBindings();
    this.reads.resumeWaiting();
    if (candidate) {
      this.callbacks.onDocumentChange();
    }
  }

  private applyActionDocument(action: PanelAction, candidate: EditorDocument): boolean {
    const outcome = this.model.propose(action.label, candidate);
    if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
      put(this.actions, action.id, {
        status: PANEL_OPERATION_STATUS.error,
        message: outcome.diagnostics.map((item) => item.message).join("\n") || "Action edit rejected.",
        diagnostics: outcome.diagnostics,
      });
      return false;
    }

    const currentDefinition = this.model.snapshot.schema.panels.find(
      (panel) => panel.kind === PANEL_KIND.custom && panel.id === this.definition.id,
    );
    if (!currentDefinition || currentDefinition.kind !== PANEL_KIND.custom) {
      this.retire();
      this.callbacks.onDocumentChange();
      return false;
    }

    // The accepted edit may have changed the declaration before this callback resumes.
    this.sync(currentDefinition, this.visible);
    if (this.disposed || !this.visible || !this.definition.actions.some((current) => equalJson(current, action))) {
      this.callbacks.onDocumentChange();
      return false;
    }

    return true;
  }

  /** Replaces detached observation data without invoking operations or changing authored history. */
  setObservation(value: JsonObject): void {
    if (!this.local.replaceObservation(value)) {
      return;
    }

    this.local.pruneSelection();
    this.retireChangedBindings();
    this.reads.resumeWaiting();
    this.notify();
  }

  /** Cancels pending work and prevents any later provider completion from publishing. */
  dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.retire();
      this.calls.dispose();
    }
  }

  private changedInputs(): void {
    for (const [id, pending] of this.pendingActions) {
      pending.request.retire();
      put(this.actions, id, { status: PANEL_OPERATION_STATUS.idle });
    }

    this.pendingActions.clear();
    for (const action of this.definition.actions) {
      this.local.removeResult(action.id);
    }

    this.reads.changedInputs();
    this.local.pruneSelection();
    this.retireChangedBindings();
    this.reads.resumeWaiting();
    this.notify();
  }

  private retireChangedBindings(): void {
    // Read invalidation can remove results or selections used by pending action bindings.
    this.reads.retireChangedBindings();
    for (const [id, pending] of this.pendingActions) {
      if (!this.calls.accepts(pending)) {
        pending.request.retire();
        this.pendingActions.delete(id);
        put(this.actions, id, { status: PANEL_OPERATION_STATUS.idle });
      }
    }
  }

  private retire(preserveAccepted = false): void {
    this.reads.retirePending();
    for (const [id, pending] of this.pendingActions) {
      pending.request.retire();
      put(this.actions, id, { status: PANEL_OPERATION_STATUS.idle });
    }

    this.pendingActions.clear();
    this.calls.retire();
    this.reads.retireContext(preserveAccepted);
    if (!preserveAccepted) {
      for (const id of Object.keys(this.actions)) {
        put(this.actions, id, { status: PANEL_OPERATION_STATUS.idle });
      }
    }
  }

  private initializeStatuses(): void {
    this.reads.initializeStatuses();
    this.actions = own<PanelOperationStatus>();
    for (const action of this.definition.actions) {
      put(this.actions, action.id, { status: PANEL_OPERATION_STATUS.idle });
    }
    this.local.initializeSelections();
  }

  private notify(): void {
    if (!this.disposed) {
      this.callbacks.onChange();
    }
  }
}
