import { equalJson, type BindingContext } from "../../model/index.js";
import { DIAGNOSTIC_SEVERITY, type CustomPanelSchema, type Diagnostic, type JsonValue } from "../../contracts/index.js";
import { EDIT_OUTCOME_KIND, type DocumentModel } from "../document/index.js";
import { matchesInspectorCondition, resolveInspectorBinding } from "../fields/index.js";
import type { ActionResult, EditorServices } from "../operations/index.js";
import { empty, type PanelCalls, type PendingCall } from "./runtime-calls.js";
import { message, own, put, type PanelLocalState } from "./runtime-state.js";
import { PANEL_OPERATION_STATUS, type PanelOperationStatus } from "./types.js";

interface PanelActionHost {
  readonly definition: () => CustomPanelSchema;
  readonly context: () => BindingContext;
  readonly active: () => boolean;
  readonly fieldEditable: (id: string) => boolean;
  readonly notify: () => void;
  readonly resultChanged: () => void;
  readonly reconcileDocument: () => void;
  readonly documentChanged: () => void;
}

/** Executes explicit panel actions, tracks their feedback and proposes authored changes. */
export class PanelActions {
  private statusesById = own<PanelOperationStatus>();
  private readonly pending = new Map<string, PendingCall>();
  private readonly applyingDocuments = new Set<string>();

  /** Connects action execution to its providers, request scope and local state. */
  constructor(
    private readonly model: DocumentModel,
    private readonly services: EditorServices,
    private readonly calls: PanelCalls,
    private readonly local: PanelLocalState,
    private readonly host: PanelActionHost,
  ) {}

  /** Returns current action statuses for the panel to detach for consumers. */
  get statuses(): Readonly<Record<string, PanelOperationStatus>> {
    return this.statusesById;
  }

  /** Initializes idle feedback for the current declaration. */
  initializeStatuses(): void {
    this.statusesById = own<PanelOperationStatus>();
    for (const action of this.host.definition().actions) {
      put(this.statusesById, action.id, { status: PANEL_OPERATION_STATUS.idle });
    }
  }

  /** Whether the action has current inputs, a provider and permission to run. */
  enabled(id: string): boolean {
    return this.availableAction(id) !== undefined;
  }

  private availableAction(id: string): CustomPanelSchema["actions"][number] | undefined {
    const snapshot = this.model.snapshot;
    const definition = this.host.definition();
    const action = definition.actions.find((action) => action.id === id);
    if (!action || !this.host.active() || this.pending.has(id) || this.applyingDocuments.has(id)) {
      return undefined;
    }

    if (
      !this.services.canRunAction ||
      !this.model.schema.operations.some((operation) => operation.id === action.operation.operationId) ||
      (action.fieldId && !this.host.fieldEditable(action.fieldId))
    ) {
      return undefined;
    }

    // A host metadata predicate may synchronously edit the model, hide the panel, or start another action.
    if (
      this.model.snapshot !== snapshot || this.host.definition() !== definition ||
      !this.host.active() || this.pending.has(id) || this.applyingDocuments.has(id)
    ) {
      return undefined;
    }

    const context = this.host.context();
    if (
      !resolveInspectorBinding(action.operation.request, context).found ||
      !matchesInspectorCondition(action.enabledWhen, context)
    ) {
      return undefined;
    }

    return action;
  }

  /** Runs one explicit action while its captured bindings and panel context remain current. */
  async run(id: string): Promise<void> {
    const action = this.availableAction(id);
    if (!action) {
      return;
    }

    const pending = this.calls.capture(action.operation);
    if (!pending) {
      return;
    }

    this.pending.set(id, pending);
    put(this.statusesById, id, { status: PANEL_OPERATION_STATUS.loading });
    this.host.notify();
    let publish = false;
    try {
      if (!this.accepts(id, pending)) {
        return;
      }

      const result = await this.services.runAction(pending.call, pending.document, pending.request.signal);
      if (!this.accepts(id, pending)) {
        return;
      }

      publish = true;
      this.apply(action, result);
    } catch (failure) {
      if (this.accepts(id, pending)) {
        put(this.statusesById, id, { status: PANEL_OPERATION_STATUS.error, message: message(failure) });
        publish = true;
      }
    } finally {
      if (this.pending.get(id) === pending) {
        this.pending.delete(id);
      }

      pending.request.retire();
      if (publish) {
        this.host.notify();
      }
    }
  }

  /** Retires changed pending bindings after the current read and list state has settled. */
  retireChangedBindings(): void {
    for (const [id, pending] of [...this.pending]) {
      if (!this.calls.accepts(pending)) {
        this.retire(id, pending);
      }
    }
  }

  /** Drops action results after a local input or selection change. */
  changedInputs(): void {
    this.retirePending();
    for (const action of this.host.definition().actions) {
      this.local.removeResult(action.id);
    }
  }

  /** Cancels pending actions and discards feedback when the captured context changes. */
  retireContext(preserveAccepted: boolean): void {
    this.retirePending();
    if (!preserveAccepted) {
      this.initializeStatuses();
    }
  }

  private accepts(id: string, pending: PendingCall): boolean {
    return this.pending.get(id) === pending && this.calls.accepts(pending);
  }

  private retirePending(): void {
    for (const [id, pending] of [...this.pending]) {
      this.retire(id, pending);
    }
  }

  private retire(id: string, pending: PendingCall): void {
    if (this.pending.get(id) !== pending) {
      return;
    }

    put(this.statusesById, id, { status: PANEL_OPERATION_STATUS.idle });
    pending.request.retire();
    if (this.pending.get(id) === pending) {
      this.pending.delete(id);
    }
  }

  private apply(action: CustomPanelSchema["actions"][number], result: ActionResult): void {
    const { document, value, diagnostics } = result;
    if (!document) {
      this.finish(action.id, value, diagnostics);
      return;
    }

    // The model can publish synchronously while applying the proposal. Keep this action reserved through reconciliation.
    this.applyingDocuments.add(action.id);
    try {
      const outcome = this.model.propose(action.label, document);
      if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
        put(this.statusesById, action.id, {
          status: PANEL_OPERATION_STATUS.error,
          message: outcome.diagnostics.map((item) => item.message).join("\n") || "Action edit rejected.",
          diagnostics: outcome.diagnostics,
        });
        return;
      }

      this.host.reconcileDocument();
      if (
        this.host.active() && this.model.changeId === outcome.changeId &&
        this.host.definition().actions.some((current) => equalJson(current, action))
      ) {
        this.finish(action.id, value, diagnostics);
      }

      this.host.documentChanged();
    } finally {
      this.applyingDocuments.delete(action.id);
    }
  }

  private finish(id: string, value: JsonValue, diagnostics: readonly Diagnostic[] | undefined): void {
    this.pending.delete(id);
    this.local.setResult(id, value);
    put(this.statusesById, id, {
      status: diagnostics?.some((item) => item.severity === DIAGNOSTIC_SEVERITY.error)
        ? PANEL_OPERATION_STATUS.error
        : empty(value)
          ? PANEL_OPERATION_STATUS.empty
          : PANEL_OPERATION_STATUS.success,
      ...(diagnostics?.length ? { diagnostics, message: diagnostics.map((item) => item.message).join("\n") } : {}),
    });
    this.host.resultChanged();
  }
}
