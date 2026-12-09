import { RUNTIME_EVENT } from "../contracts/runtime-values.js";
import { type EditorDocument, type EditorSelection, type IdentifiedElementKind } from "../contracts/document.js";
import { EDIT_POLICY_DECISION } from "../contracts/providers.js";
import type { EditorSchema } from "../contracts/schema.js";
import { checkState, clone, equal, selectionFor } from "./data.js";
import { checkEdits } from "./constraints.js";
import { copyGraphSelection } from "./clipboard.js";
import { DocumentDraft } from "./document-draft.js";
import { copyOwned, shareFrozen } from "../core/immutable.js";
import { FLOW_GRAPH_ERROR_CODES, FlowGraphError } from "../contracts/error.js";
import {
  EDIT_OUTCOME_KIND,
  MODEL_CHANGE_REASON,
  type DocumentModelOptions,
  type DocumentSnapshot,
  type EditOutcome,
  type GraphClipboard,
  type ModelChange,
} from "./types.js";

const DEFAULT_HISTORY_LIMIT = 120;
type TransactionReason = typeof MODEL_CHANGE_REASON.transaction | typeof MODEL_CHANGE_REASON.replace;

interface State {
  readonly document: EditorDocument;
  readonly schema: EditorSchema;
  readonly selection: EditorSelection;
}

/** Instance-owned local transactions, immutable shared snapshots and atomic undo/redo. */
export class DocumentModel {
  private state: State;
  private currentSnapshot: DocumentSnapshot;
  private readonly history: { readonly before: State; readonly after: State; readonly label: string }[] = [];
  private readonly listeners = new Set<(change: ModelChange) => void>();
  private readonly notifications: ModelChange[] = [];
  private notifying = false;
  private index = 0;
  private version = 0;
  private identity = 0;
  private busy = false;
  private readonly limit: number;
  private readonly options: DocumentModelOptions;

  /** Takes detached ownership of an integration-supplied schema and initial document, without policy or automatic repairs. */
  constructor(schema: EditorSchema, document: EditorDocument, options: DocumentModelOptions = {}) {
    checkState(schema, document);
    this.state = shareFrozen({ schema: copyOwned(schema), document: copyOwned(document), selection: { targets: [] } });
    this.currentSnapshot = Object.freeze({ ...this.state, changeId: "0" });
    this.limit = options.historyLimit ?? DEFAULT_HISTORY_LIMIT;
    if (!Number.isSafeInteger(this.limit) || this.limit < 0) {
      throw new RangeError("History limit must be a nonnegative integer.");
    }

    this.options = { ...options };
  }

  /** Returns the same deeply frozen snapshot until a publication; equal branches retain identity across edits. */
  get snapshot(): DocumentSnapshot {
    return this.currentSnapshot;
  }

  /** Current immutable authored document, without cloning. */
  get document(): EditorDocument {
    return this.state.document;
  }

  /** Current immutable effective schema, without cloning. */
  get schema(): EditorSchema {
    return this.state.schema;
  }

  /** Current immutable selection, without cloning. */
  get selection(): EditorSelection {
    return this.state.selection;
  }

  /** Monotonic authored revision; selection-only changes do not advance it. */
  get changeId(): string {
    return this.currentSnapshot.changeId;
  }

  /** Subscribes to synchronous publications, without an initial notification. Unsubscribe and abort are idempotent.
   * Listener exceptions are isolated; reentrant publications are delivered after the current notification.
   */
  subscribe(listener: (change: ModelChange) => void, signal?: AbortSignal): () => void {
    if (signal?.aborted) {
      return () => undefined;
    }

    // Each registration has its own lifetime, even when the same callback is reused.
    const registered = (change: ModelChange): void => listener(change);
    const unsubscribe = (): void => {
      this.listeners.delete(registered);
      signal?.removeEventListener(RUNTIME_EVENT.abort, unsubscribe);
    };
    this.listeners.add(registered);
    signal?.addEventListener(RUNTIME_EVENT.abort, unsubscribe, { once: true });

    return unsubscribe;
  }

  /** Whether one accepted transaction can be undone. */
  get canUndo(): boolean {
    return this.index > 0;
  }

  /** Whether an undone transaction can be reapplied. */
  get canRedo(): boolean {
    return this.index < this.history.length;
  }

  /** Sets selection outside authored history and policy; missing references are discarded. */
  select(selection: EditorSelection): void {
    this.checkIdle();
    const next = selectionFor(this.state.document, clone(selection));
    if (equal(this.state.selection, next)) {
      return;
    }

    this.publish({ ...this.state, selection: shareFrozen(next, this.state.selection) }, MODEL_CHANGE_REASON.selection);
  }

  /** Proposes a detached action result through the same transaction and policy boundary as local edits. */
  propose(label: string, document: EditorDocument): EditOutcome {
    return this.edit(label, (draft) => draft.replace(document), MODEL_CHANGE_REASON.replace);
  }

  /**
   * Publishes one synchronous edit and all accepted policy effects as one undoable transaction. Throws roll back all
   * changes.
   */
  transact(label: string, edit: (draft: DocumentDraft) => void): EditOutcome {
    return this.edit(label, edit, MODEL_CHANGE_REASON.transaction);
  }

  private edit(label: string, edit: (draft: DocumentDraft) => void, reason: TransactionReason): EditOutcome {
    this.checkIdle();
    this.busy = true;
    const before = this.state;
    const draft = new DocumentDraft(before.schema, before.document, before.selection, (kind, occupied) =>
      this.nextId(kind, occupied),
    );
    let notification: ModelChange | undefined;
    try {
      const result: unknown = edit(draft);
      this.checkSynchronousResult(result);
      const candidate = draft.finish();
      // A selection-only edit has no authored change, so it leaves policy and undo history alone.
      if (equal(before.document, candidate.document)) {
        const selection = selectionFor(before.document, candidate.selection);
        notification = this.installSelectionChange(before, selection, label);

        return this.outcome(EDIT_OUTCOME_KIND.unchanged);
      }

      // Policy sees the complete candidate before anything is published or added to history.
      const evaluated = this.evaluateEditPolicy(before, candidate, label);
      if (EDIT_OUTCOME_KIND.rejected in evaluated) {
        return evaluated.rejected;
      }

      const after = this.validateEditState(before, evaluated.after, candidate);
      // Policy may turn an authored edit back into the original state while changing selection.
      if (equal(before.document, after.document) && equal(before.schema, after.schema)) {
        notification = this.installSelectionChange(before, after.selection, label);

        return this.outcome(EDIT_OUTCOME_KIND.unchanged);
      }

      notification = this.acceptEdit(before, after, label, reason);
      return this.outcome(EDIT_OUTCOME_KIND.accepted);
    } finally {
      draft.discard();
      this.busy = false;
      // Notify after releasing the transaction lock so listeners can safely start another edit.
      if (notification) {
        this.notify(notification);
      }
    }
  }

  private installSelectionChange(before: State, selection: EditorSelection, label: string): ModelChange | undefined {
    if (equal(before.selection, selection)) {
      return undefined;
    }

    return this.install(
      { ...before, selection: shareFrozen(selection, before.selection) },
      MODEL_CHANGE_REASON.selection,
      label,
    );
  }

  private checkSynchronousResult(result: unknown): void {
    if (result && typeof (result as PromiseLike<unknown>).then === "function") {
      // Retire invalid async callbacks without leaving a later expired-draft rejection unobserved.
      void Promise.resolve(result).catch(() => undefined);
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Transaction callbacks must be synchronous.");
    }
  }

  private evaluateEditPolicy(
    before: State,
    candidate: ReturnType<DocumentDraft["finish"]>,
    label: string,
  ): { after: State } | { rejected: EditOutcome } {
    const after: State = { document: candidate.document, selection: candidate.selection, schema: before.schema };
    if (!this.options.policy) {
      return { after };
    }

    const decision = this.options.policy.evaluate({
      changeId: String(this.version + 1),
      label,
      before: copyOwned(before.document),
      proposed: clone(candidate.document),
      schema: copyOwned(before.schema),
      selection: clone(candidate.selection),
    });
    if (decision.kind === EDIT_POLICY_DECISION.reject) {
      return { rejected: { ...this.outcome(EDIT_OUTCOME_KIND.rejected), diagnostics: clone(decision.diagnostics) } };
    }

    if (decision.kind !== EDIT_POLICY_DECISION.accept) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Unknown edit policy decision.");
    }

    return {
      after: {
        document: clone(decision.document),
        schema: decision.schema === undefined ? before.schema : clone(decision.schema),
        selection: clone(decision.selection ?? candidate.selection),
      },
    };
  }

  private validateEditState(before: State, after: State, candidate: ReturnType<DocumentDraft["finish"]>): State {
    checkState(after.schema, after.document, this.options.policy !== undefined);
    if (after.document.id !== before.document.id && after.document.id !== candidate.requestedIdentity) {
      throw new FlowGraphError(
        FLOW_GRAPH_ERROR_CODES.invalidIdentity,
        "Document identity changes require an explicit rename edit.",
      );
    }

    // Keep document-specific rules attached when an explicit rename changes the document ID.
    if (after.document.id !== before.document.id && after.schema.instanceRules?.documentId === before.document.id) {
      after = {
        ...after,
        schema: { ...after.schema, instanceRules: { ...after.schema.instanceRules, documentId: after.document.id } },
      };
    }

    checkEdits(before.document, after.document, after.schema, candidate.preserved);
    after = { ...after, selection: selectionFor(after.document, after.selection) };

    return after;
  }

  private acceptEdit(before: State, after: State, label: string, reason: TransactionReason): ModelChange {
    after = shareFrozen(after, before);
    // A new edit after undo replaces the abandoned redo branch.
    this.history.splice(this.index);
    this.history.push({ before, after, label });
    if (this.history.length > this.limit) {
      this.history.shift();
    }

    this.index = this.history.length;
    this.version++;

    return this.install(after, reason, label);
  }

  /** Restores authored data, effective schema and selection together; policy is not replayed. */
  undo(): boolean {
    this.checkIdle();
    if (!this.canUndo) {
      return false;
    }

    const entry = this.history[--this.index]!;
    this.version++;
    this.publish(entry.before, MODEL_CHANGE_REASON.undo, entry.label);

    return true;
  }

  /** Reapplies the saved accepted state without rerunning policy or commands. */
  redo(): boolean {
    this.checkIdle();
    if (!this.canRedo) {
      return false;
    }

    const entry = this.history[this.index++]!;
    this.version++;
    this.publish(entry.after, MODEL_CHANGE_REASON.redo, entry.label);

    return true;
  }

  /** Copies selected nodes and their internal connections, plus independently selected blocks. */
  copy(selection: EditorSelection = this.state.selection): GraphClipboard {
    return copyGraphSelection(this.state.document, selection);
  }

  private outcome(kind: EditOutcome["kind"]): EditOutcome {
    return { kind, changeId: String(this.version), diagnostics: [] };
  }

  private install(state: State, reason: ModelChange["reason"], label?: string): ModelChange {
    const schemaChanged = state.schema !== this.state.schema;
    this.state = Object.freeze(state);
    this.currentSnapshot = Object.freeze({ ...state, changeId: String(this.version) });

    return Object.freeze({
      reason,
      changeId: String(this.version),
      schemaChanged,
      ...(label === undefined ? {} : { label }),
    });
  }

  private publish(state: State, reason: ModelChange["reason"], label?: string): void {
    this.notify(this.install(state, reason, label));
  }

  private notify(change: ModelChange): void {
    // Queue reentrant changes until every listener has seen the current change.
    this.notifications.push(change);
    if (this.notifying) {
      return;
    }

    this.notifying = true;
    try {
      while (this.notifications.length) {
        const current = this.notifications.shift()!;
        // Snapshot the listeners, but honor removals made during an earlier callback.
        for (const listener of [...this.listeners]) {
          if (!this.listeners.has(listener)) {
            continue;
          }

          try {
            listener(current);
          } catch {
            /* Observers cannot roll back an accepted edit or starve other observers. */
          }
        }
      }
    } finally {
      this.notifying = false;
    }
  }

  private checkIdle(): void {
    if (this.busy) {
      throw new Error("Document mutations cannot reenter a transaction.");
    }
  }

  private nextId(kind: IdentifiedElementKind, occupied: ReadonlySet<string>): string {
    if (this.options.idFactory) {
      return this.options.idFactory(kind);
    }

    let id: string;
    do {
      id = `${kind}-${++this.identity}`;
    } while (occupied.has(id));

    return id;
  }
}
