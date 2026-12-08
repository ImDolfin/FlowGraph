import { EDIT_OUTCOME_KIND } from "../editing/types.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import type { BindingContext } from "../bindings/evaluate.js";
import { equalJson, writePath } from "../bindings/json-path.js";
import type { OperationBinding } from "../contracts/bindings.js";
import type { EditorDocument } from "../contracts/document.js";
import { FIELD_PROPERTY, type FieldSchema } from "../contracts/fields.js";
import type { JsonObject, JsonValue } from "../contracts/json.js";
import {
  OPERATION_EFFECT,
  PANEL_KIND,
  PANEL_STATE_FIELD,
  PANEL_READ_TRIGGER,
  type CustomPanelSchema,
  type PanelAction,
  type PanelList,
  type PanelRead,
  type PanelState,
} from "../contracts/panels.js";
import { DIAGNOSTIC_SEVERITY, type Diagnostic, type OperationCall } from "../contracts/providers.js";
import { cloneJson } from "../contracts/serialization.js";
import type { DocumentModel } from "../editing/document-model.js";
import { getDocumentIndex } from "../core/indexes.js";
import { EditorServices } from "../services/editor-services.js";
import { RequestScope, type ScopedRequest } from "../services/request-scope.js";
import {
  hasMetadata,
  isFieldEnabled,
  isFieldVisible,
  matchesInspectorCondition,
  readInspectorPath,
  resolveInspectorBinding,
} from "../fields/metadata.js";
import {
  PANEL_OPERATION_STATUS,
  type CustomPanelSnapshot,
  type PanelOperationStatus,
  type PanelRow,
  type RuntimeCallbacks,
  type RuntimeProviders,
} from "./types.js";

interface PendingCall {
  readonly request: ScopedRequest<string>;
  readonly context: string;
  readonly operation: OperationBinding;
  readonly call: OperationCall;
  readonly document: EditorDocument;
}

const own = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;
const put = <T>(object: Record<string, T>, key: string, value: T): void => {
  Object.defineProperty(object, key, { value, configurable: true, enumerable: true, writable: true });
};

/** Owns transient custom-panel inputs, reads and explicit actions without authoring response data. */
export class CustomPanelRuntime {
  private definition: CustomPanelSchema;
  private values: JsonObject;
  private results = own<JsonValue>();
  private selection = own<readonly (string | number)[]>();
  private observation: JsonObject = {};
  private reads = own<PanelOperationStatus>();
  private actions = own<PanelOperationStatus>();
  private readonly pendingReads = new Map<string, PendingCall>();
  private readonly pendingActions = new Map<string, PendingCall>();
  private readonly armedReads = new Set<string>();
  private readonly suspendedReads = new Set<string>();
  private readonly readRequests = new Map<string, PendingCall>();
  private visible = false;
  private disposed = false;
  private contextKey: string;
  private lastSelection: unknown;
  private error: string | undefined;
  private readonly services: EditorServices;
  private readonly requests = new RequestScope<string>();

  /** Takes detached ownership of one declaration and its initial local values. */
  constructor(
    private readonly model: DocumentModel,
    definition: CustomPanelSchema,
    private readonly providers: RuntimeProviders,
    private readonly callbacks: RuntimeCallbacks,
  ) {
    this.definition = cloneJson(definition);
    this.services = providers.services ?? new EditorServices(providers);
    this.values = cloneJson(definition.initialValues ?? {});
    this.contextKey = this.modelKey();
    this.lastSelection = this.model.snapshot.selection;
    this.initializeStatuses();
  }

  /** Returns detached panel state and operation feedback. */
  get snapshot(): CustomPanelSnapshot {
    const errors = this.definition.lists.map((list) => this.projectRows(list).error).filter(Boolean);
    const error = [this.error, ...errors].filter(Boolean).join("\n");

    return cloneJson({ state: this.state(), reads: this.reads, actions: this.actions, ...(error ? { error } : {}) });
  }

  /** Captures the authored document, exact primary target, graph selection and local panel state. */
  get context(): BindingContext {
    const snapshot = this.model.snapshot;
    const primary = snapshot.selection.primary;
    const target = primary ? getDocumentIndex(snapshot.schema, snapshot.document).entity(primary) : undefined;

    return {
      document: snapshot.document,
      selection: snapshot.selection,
      panel: cloneJson(this.state()),
      ...(target === undefined ? {} : { target }),
    };
  }

  /** Reconciles schema and captured authored context; only declared transitions start automatic reads. */
  sync(definition: CustomPanelSchema, visible: boolean): void {
    if (this.disposed) {
      return;
    }

    const changedDefinition = !equalJson(this.definition, definition);
    const contextKey = this.modelKey();
    const selection = this.model.snapshot.selection;
    const changedSelection = !equalJson(selection, this.lastSelection);
    const changedContext = contextKey !== this.contextKey;
    const opened = visible && !this.visible;
    if (!changedDefinition && !changedContext && visible === this.visible) {
      return;
    }

    if (changedDefinition || changedContext) {
      this.retire();
      this.results = own<JsonValue>();
      for (const list of this.definition.lists) {
        put(this.selection, list.id, []);
      }
    } else if (!visible && this.visible) {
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

    this.startTriggeredReads(opened, changedDefinition, changedSelection, changedContext);

    this.notify();
  }

  private startTriggeredReads(
    opened: boolean,
    changedDefinition: boolean,
    changedSelection: boolean,
    changedContext: boolean,
  ): void {
    const triggers: (typeof PANEL_READ_TRIGGER.open | typeof PANEL_READ_TRIGGER.selection)[] = [];
    if (opened || changedDefinition) {
      triggers.push(PANEL_READ_TRIGGER.open);
    }

    if (changedSelection || changedContext) {
      triggers.push(PANEL_READ_TRIGGER.selection);
    }

    for (const read of this.definition.reads) {
      if (triggers.some((trigger) => read.refresh.includes(trigger))) {
        void this.startRead(read);
      }
    }
  }

  private updateDefinition(definition: CustomPanelSchema): void {
    this.definition = cloneJson(definition);
    this.initializeStatuses();
    const ids = new Set(definition.lists.map((list) => list.id));
    for (const key of Object.keys(this.selection)) {
      if (!ids.has(key)) {
        delete this.selection[key];
      }
    }
  }

  /** Whether a field can edit local values; results, row selection and observations are immutable here. */
  fieldEditable(id: string): boolean {
    const field = this.definition.fields.find((field) => field.id === id);
    if (!field || this.disposed || field.binding[0] !== PANEL_STATE_FIELD.values || field.binding.length < 2) {
      return false;
    }

    const context = this.context;

    return (
      !readInspectorPath(this.state(), field.binding).error &&
      isFieldVisible(field, this.definition.fields, context, this.state(), this.providers.metadataHints) &&
      isFieldEnabled(field, this.definition.fields, context, this.state(), this.providers.metadataHints) &&
      !hasMetadata(field, METADATA_NAMES.DisplayAsString)
    );
  }

  /** Publishes an explicit panel input and its direct dependent resets outside authored history. */
  setField(id: string, value: JsonValue): void {
    const field = this.definition.fields.find((field) => field.id === id);
    if (!field || !this.fieldEditable(id)) {
      return;
    }

    if (equalJson(readInspectorPath(this.state(), field.binding).value, value)) {
      return;
    }

    this.editInputs(field, value, false);
  }

  /** Restores a cloned explicit default, or removes an input with no declared default. */
  resetField(id: string): void {
    const field = this.definition.fields.find((field) => field.id === id);
    if (field && this.fieldEditable(id)) {
      this.editInputs(field, field.defaultValue, !Object.hasOwn(field, FIELD_PROPERTY.defaultValue));
    }
  }

  /** Selects available typed row keys without changing the graph or history. */
  selectRows(id: string, keys: readonly (string | number)[]): void {
    const list = this.definition.lists.find((list) => list.id === id);
    if (!list || this.disposed) {
      return;
    }

    const available = this.listRows(id).map((row) => row.key);
    const selected = keys.filter((key, index) => available.some((item) => item === key) && keys.indexOf(key) === index);
    if (equalJson(selected, this.selection[id] ?? [])) {
      return;
    }

    put(this.selection, id, cloneJson(selected));
    this.changedInputs();
  }

  /** Projects declared rows once through exact paths, preserving numeric versus string identity. */
  listRows(id: string): readonly PanelRow[] {
    const list = this.definition.lists.find((list) => list.id === id);

    return list ? this.projectRows(list).rows : [];
  }

  /** Explicitly refreshes a manual read, or retries a failed read, without replaying commands. */
  refreshRead(id: string): void {
    const read = this.definition.reads.find((read) => read.id === id);
    if (
      !read ||
      this.disposed ||
      !this.visible ||
      (!read.refresh.includes(PANEL_READ_TRIGGER.manual) && this.reads[id]?.status !== PANEL_OPERATION_STATUS.error)
    ) {
      return;
    }

    void this.startRead(read);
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

    const pending = this.capture(action.operation);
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
      if (!this.accepts(pending) || this.pendingActions.get(id) !== pending) {
        return;
      }

      if (candidate && !this.applyActionDocument(action, candidate)) {
        return;
      }

      this.finishAction(id, value, diagnostics, Boolean(candidate));
    } catch (failure) {
      if (this.accepts(pending) && this.pendingActions.get(id) === pending) {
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

  private finishAction(
    id: string,
    value: JsonValue,
    diagnostics: readonly Diagnostic[] | undefined,
    candidate: boolean,
  ): void {
    this.pendingActions.delete(id);
    put(this.results, id, cloneJson(value));
    put(this.actions, id, {
      status: diagnostics?.some((item) => item.severity === DIAGNOSTIC_SEVERITY.error)
        ? PANEL_OPERATION_STATUS.error
        : empty(value)
          ? PANEL_OPERATION_STATUS.empty
          : PANEL_OPERATION_STATUS.success,
      ...(diagnostics?.length ? { diagnostics, message: diagnostics.map((item) => item.message).join("\n") } : {}),
    });
    this.pruneSelection();
    this.retireChangedBindings();
    this.resumeWaiting();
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

    this.sync(currentDefinition, this.visible);
    if (this.disposed || !this.visible || !this.definition.actions.some((current) => equalJson(current, action))) {
      this.callbacks.onDocumentChange();
      return false;
    }

    return true;
  }

  /** Replaces detached observation data without invoking operations or changing authored history. */
  setObservation(value: JsonObject): void {
    if (this.disposed || equalJson(this.observation, value)) {
      return;
    }

    this.observation = cloneJson(value);
    this.pruneSelection();
    this.retireChangedBindings();
    this.resumeWaiting();
    this.notify();
  }

  /** Cancels pending work and prevents any later provider completion from publishing. */
  dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.retire();
      this.requests.dispose();
    }
  }

  private state(): PanelState {
    return { values: this.values, results: this.results, selection: this.selection, observation: this.observation };
  }

  private editInputs(field: FieldSchema, value: JsonValue | undefined, remove: boolean): void {
    try {
      const state = cloneJson(this.state());
      writePath(state, field.binding, remove ? undefined : value);
      for (const dependent of this.definition.fields) {
        if (dependent.id === field.id || !dependent.dependsOn?.includes(field.id)) {
          continue;
        }

        if (dependent.readOnly || dependent.binding[0] !== PANEL_STATE_FIELD.values || dependent.binding.length < 2) {
          throw new Error("Dependent panel inputs must be writable.");
        }

        writePath(
          state,
          dependent.binding,
          Object.hasOwn(dependent, FIELD_PROPERTY.defaultValue) ? dependent.defaultValue : undefined,
        );
      }

      this.values = state.values;
      this.error = undefined;
      this.changedInputs();
    } catch (failure) {
      this.error = message(failure);
      this.notify();
    }
  }

  private changedInputs(): void {
    for (const [id, pending] of this.pendingActions) {
      pending.request.retire();
      put(this.actions, id, { status: PANEL_OPERATION_STATUS.idle });
    }

    this.pendingActions.clear();
    for (const action of this.definition.actions) {
      delete this.results[action.id];
    }

    for (const read of this.definition.reads) {
      const request = resolveInspectorBinding(read.operation.request, this.context);
      const previous = this.readRequests.get(read.id);
      if (
        previous &&
        request.found &&
        previous.context === this.modelKey() &&
        equalJson(previous.call.request, request.value) &&
        !this.suspendedReads.has(read.id)
      ) {
        continue;
      }

      this.pendingReads.get(read.id)?.request.retire();
      this.pendingReads.delete(read.id);
      delete this.results[read.id];
      put(this.reads, read.id, {
        status: request.found ? PANEL_OPERATION_STATUS.idle : PANEL_OPERATION_STATUS.waiting,
        ...(!request.found ? { message: "Waiting for required values." } : {}),
      });
      if (!request.found && this.armedReads.has(read.id)) {
        this.suspendedReads.add(read.id);
      }

      if (
        this.visible &&
        (read.refresh.includes(PANEL_READ_TRIGGER.input) || (this.armedReads.has(read.id) && this.suspendedReads.has(read.id)))
      ) {
        void this.startRead(read);
      }
    }

    this.pruneSelection();
    this.retireChangedBindings();
    this.resumeWaiting();
    this.notify();
  }

  private async startRead(read: PanelRead): Promise<void> {
    const pending = this.prepareRead(read);
    if (!pending) {
      return;
    }

    this.suspendedReads.delete(read.id);
    this.readRequests.set(read.id, pending);
    this.pendingReads.set(read.id, pending);
    put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.loading });
    this.notify();
    try {
      const value = await this.services.read(pending.call, pending.request.signal);
      if (!this.accepts(pending) || this.pendingReads.get(read.id) !== pending) {
        return;
      }

      put(this.results, read.id, value);
      put(this.reads, read.id, { status: empty(value) ? PANEL_OPERATION_STATUS.empty : PANEL_OPERATION_STATUS.success });
      this.pruneSelection();
      this.retireChangedBindings();
      this.resumeWaiting();
    } catch (failure) {
      if (this.accepts(pending) && this.pendingReads.get(read.id) === pending) {
        put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.error, message: message(failure) });
      }
    } finally {
      pending.request.retire();
      if (this.pendingReads.get(read.id) === pending) {
        this.pendingReads.delete(read.id);
      }

      this.notify();
    }
  }

  private prepareRead(read: PanelRead): PendingCall | undefined {
    this.armedReads.add(read.id);
    const operation = this.model.snapshot.schema.operations.find(
      (operation) => operation.id === read.operation.operationId,
    );
    const previous = this.pendingReads.get(read.id);
    previous?.request.retire();
    this.pendingReads.delete(read.id);
    delete this.results[read.id];
    this.pruneSelection();
    this.retireChangedBindings();
    if (!operation || operation.effect !== OPERATION_EFFECT.read) {
      put(this.reads, read.id, {
        status: PANEL_OPERATION_STATUS.unavailable,
        message: "Automatic reads require a declared read operation.",
      });
      this.notify();
      return;
    }

    if (!this.services.canRead) {
      put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.unavailable, message: "No operation provider is available." });
      this.notify();
      return;
    }

    const pending = this.capture(read.operation);
    if (!pending) {
      this.suspendedReads.add(read.id);
      put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.waiting, message: "Waiting for required values." });
      this.notify();
      return;
    }

    return pending;
  }

  private capture(operation: OperationBinding): PendingCall | undefined {
    const request = resolveInspectorBinding(operation.request, this.context);
    if (!request.found) {
      return undefined;
    }

    const snapshot = this.model.snapshot;
    const context = this.modelKey();

    return {
      request: this.requests.capture(context, (captured) => captured === this.modelKey()),
      context,
      operation: cloneJson(operation),
      document: snapshot.document,
      call: cloneJson({
        operationId: operation.operationId,
        request: request.value!,
        context: { documentId: snapshot.document.id, changeId: snapshot.changeId, selection: snapshot.selection },
      }),
    };
  }

  private accepts(pending: PendingCall): boolean {
    if (this.disposed || !this.visible || !pending.request.current()) {
      return false;
    }

    const current = resolveInspectorBinding(pending.operation.request, this.context);

    return current.found && equalJson(current.value, pending.call.request);
  }

  private retireChangedBindings(): void {
    let removed: boolean;
    do {
      removed = false;
      for (const [id, previous] of this.readRequests) {
        const resolved = resolveInspectorBinding(previous.operation.request, this.context);
        if (Object.hasOwn(this.results, id) && (!resolved.found || !equalJson(resolved.value, previous.call.request))) {
          delete this.results[id];
          put(this.reads, id, { status: PANEL_OPERATION_STATUS.waiting, message: "Request inputs changed." });
          removed = true;
          if (!resolved.found && this.armedReads.has(id)) {
            this.suspendedReads.add(id);
          }
        }
      }

      this.pruneSelection();
    } while (removed);

    for (const [id, pending] of this.pendingReads) {
      if (!this.accepts(pending)) {
        pending.request.retire();
        this.pendingReads.delete(id);
        put(this.reads, id, { status: PANEL_OPERATION_STATUS.waiting, message: "Request inputs changed." });
        if (!resolveInspectorBinding(pending.operation.request, this.context).found && this.armedReads.has(id)) {
          this.suspendedReads.add(id);
        }
      }
    }

    for (const [id, pending] of this.pendingActions) {
      if (!this.accepts(pending)) {
        pending.request.retire();
        this.pendingActions.delete(id);
        put(this.actions, id, { status: PANEL_OPERATION_STATUS.idle });
      }
    }
  }

  private retireReads(): void {
    for (const [id, pending] of this.pendingReads) {
      pending.request.retire();
      put(this.reads, id, { status: PANEL_OPERATION_STATUS.idle });
    }

    this.pendingReads.clear();
  }

  private retire(preserveAccepted = false): void {
    this.retireReads();
    for (const [id, pending] of this.pendingActions) {
      pending.request.retire();
      put(this.actions, id, { status: PANEL_OPERATION_STATUS.idle });
    }

    this.pendingActions.clear();
    this.requests.retire();
    this.armedReads.clear();
    this.suspendedReads.clear();
    if (!preserveAccepted) {
      this.readRequests.clear();
      for (const id of Object.keys(this.reads)) {
        put(this.reads, id, { status: PANEL_OPERATION_STATUS.idle });
      }

      for (const id of Object.keys(this.actions)) {
        put(this.actions, id, { status: PANEL_OPERATION_STATUS.idle });
      }
    }
  }

  private resumeWaiting(): void {
    if (!this.visible || this.disposed) {
      return;
    }

    for (const read of this.definition.reads) {
      if (
        this.armedReads.has(read.id) &&
        this.suspendedReads.has(read.id) &&
        this.reads[read.id]?.status === PANEL_OPERATION_STATUS.waiting &&
        resolveInspectorBinding(read.operation.request, this.context).found
      ) {
        void this.startRead(read);
      }
    }
  }

  private initializeStatuses(): void {
    this.reads = own<PanelOperationStatus>();
    this.actions = own<PanelOperationStatus>();
    for (const read of this.definition.reads) {
      put(this.reads, read.id, { status: PANEL_OPERATION_STATUS.idle });
    }

    for (const action of this.definition.actions) {
      put(this.actions, action.id, { status: PANEL_OPERATION_STATUS.idle });
    }

    for (const list of this.definition.lists) {
      if (!Object.hasOwn(this.selection, list.id)) {
        put(this.selection, list.id, []);
      }
    }
  }

  private projectRows(list: PanelList): { rows: PanelRow[]; error?: string } {
    const result = resolveInspectorBinding(list.items, this.context);
    if (!result.found) {
      return { rows: [] };
    }

    if (!Array.isArray(result.value)) {
      return { rows: [], error: `List ${list.label} requires an item array.` };
    }

    const rows: PanelRow[] = [],
      keys: (string | number)[] = [];
    let invalid = false;
    for (const item of result.value) {
      const key = readInspectorPath(item, list.rowKey);
      if (!key.found || (typeof key.value !== "string" && typeof key.value !== "number") || keys.includes(key.value)) {
        invalid = true;
        continue;
      }

      keys.push(key.value);
      rows.push({
        key: key.value,
        values: list.columns.map((column) => cloneJson(readInspectorPath(item, column.value).value ?? null)),
      });
    }

    return { rows, ...(invalid ? { error: `List ${list.label} requires unique string or number row keys.` } : {}) };
  }

  private pruneSelection(): void {
    for (const list of this.definition.lists) {
      const keys = this.projectRows(list).rows.map((row) => row.key);
      put(
        this.selection,
        list.id,
        (this.selection[list.id] ?? []).filter((key) => keys.includes(key)),
      );
    }
  }

  private modelKey(): string {
    const snapshot = this.model.snapshot;

    return JSON.stringify([snapshot.document.id, snapshot.changeId, snapshot.selection]);
  }

  private notify(): void {
    if (!this.disposed) {
      this.callbacks.onChange();
    }
  }
}

function message(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
function empty(value: JsonValue): boolean {
  return (
    value === null ||
    (Array.isArray(value) && value.length === 0) ||
    (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0)
  );
}
