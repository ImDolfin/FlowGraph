import type { EditorDocument, EditorSelection, ElementTarget } from "../contracts/document.js";
import type { EditorSchema } from "../contracts/schema.js";
import { allElements, checkState, clone, equal, selectionFor, targetExists } from "./data.js";
import { checkEdits } from "./constraints.js";
import { DocumentDraft } from "./document-draft.js";
import type { DocumentModelOptions, DocumentSnapshot, EditOutcome, GraphClipboard } from "./types.js";

interface State {
  readonly document: EditorDocument;
  readonly schema: EditorSchema;
  readonly selection: EditorSelection;
}

/** Instance-owned local document transactions, detached snapshots and atomic undo/redo. */
export class DocumentModel {
  private state: State;
  private readonly history: { readonly before: State; readonly after: State }[] = [];
  private index = 0;
  private version = 0;
  private identity = 0;
  private busy = false;
  private readonly limit: number;
  private readonly options: DocumentModelOptions;

  /** Takes detached ownership of an integration-supplied schema and initial document, without policy or automatic repairs. */
  constructor(schema: EditorSchema, document: EditorDocument, options: DocumentModelOptions = {}) {
    checkState(schema, document);
    this.state = { schema: clone(schema), document: clone(document), selection: { targets: [] } };
    this.limit = options.historyLimit ?? 120;
    if (!Number.isSafeInteger(this.limit) || this.limit < 0) throw new RangeError("History limit must be a nonnegative integer.");
    this.options = { ...options };
  }

  /** Returns a detached state; callers cannot mutate the model or its history through it. */
  get snapshot(): DocumentSnapshot {
    return { ...clone(this.state), changeId: String(this.version) };
  }

  /** Whether one accepted transaction can be undone. */
  get canUndo(): boolean { return this.index > 0; }

  /** Whether an undone transaction can be reapplied. */
  get canRedo(): boolean { return this.index < this.history.length; }

  /** Sets selection outside authored history and policy; missing references are discarded. */
  select(selection: EditorSelection): void {
    this.checkIdle();
    this.state = { ...this.state, selection: selectionFor(this.state.document, clone(selection)) };
  }

  /** Proposes a detached action result through the same transaction and policy boundary as local edits. */
  propose(label: string, document: EditorDocument): EditOutcome {
    return this.transact(label, draft => draft.replace(document));
  }

  /** Publishes one synchronous edit and all accepted policy effects as one undoable transaction. Throws roll back all changes. */
  transact(label: string, edit: (draft: DocumentDraft) => void): EditOutcome {
    this.checkIdle();
    this.busy = true;
    const before = this.state;
    const draft = new DocumentDraft(before.schema, before.document, before.selection, (kind, occupied) => this.nextId(kind, occupied));
    try {
      const result: unknown = edit(draft);
      if (result && typeof (result as PromiseLike<unknown>).then === "function") {
        // Retire invalid async callbacks without leaving a later expired-draft rejection unobserved.
        void Promise.resolve(result).catch(() => undefined);
        throw new TypeError("Transaction callbacks must be synchronous.");
      }
      const candidate = draft.finish();
      if (equal(before.document, candidate.document)) {
        this.state = { ...before, selection: selectionFor(before.document, candidate.selection) };
        return this.outcome("unchanged");
      }
      let after: State = { document: candidate.document, selection: candidate.selection, schema: before.schema };
      if (this.options.policy) {
        const decision = this.options.policy.evaluate({
          changeId: String(this.version + 1), label,
          before: clone(before.document), proposed: clone(candidate.document),
          schema: clone(before.schema), selection: clone(candidate.selection)
        });
        if (decision.kind === "reject") return { ...this.outcome("rejected"), diagnostics: clone(decision.diagnostics) };
        if (decision.kind !== "accept") throw new TypeError("Unknown edit policy decision.");
        after = {
          document: clone(decision.document), schema: clone(decision.schema ?? before.schema),
          selection: clone(decision.selection ?? candidate.selection)
        };
      }
      checkState(after.schema, after.document);
      if (after.document.id !== before.document.id && after.document.id !== candidate.requestedIdentity) throw new TypeError("Document identity changes require an explicit rename edit.");
      if (after.document.id !== before.document.id && after.schema.instanceRules?.documentId === before.document.id) {
        after = { ...after, schema: { ...after.schema, instanceRules: { ...after.schema.instanceRules, documentId: after.document.id } } };
      }
      checkEdits(before.document, after.document, after.schema, candidate.preserved);
      after = { ...after, selection: selectionFor(after.document, after.selection) };
      if (equal(before.document, after.document) && equal(before.schema, after.schema)) {
        this.state = { ...before, selection: after.selection };
        return this.outcome("unchanged");
      }
      this.history.splice(this.index);
      this.history.push({ before: clone(before), after: clone(after) });
      if (this.history.length > this.limit) this.history.shift();
      this.index = this.history.length;
      this.state = clone(after);
      this.version++;
      return this.outcome("accepted");
    } finally {
      draft.discard();
      this.busy = false;
    }
  }

  /** Restores authored data, effective schema and selection together; policy is not replayed. */
  undo(): boolean {
    this.checkIdle();
    if (!this.canUndo) return false;
    this.state = clone(this.history[--this.index]!.before);
    this.version++;
    return true;
  }

  /** Reapplies the saved accepted state without rerunning policy or commands. */
  redo(): boolean {
    this.checkIdle();
    if (!this.canRedo) return false;
    this.state = clone(this.history[this.index++]!.after);
    this.version++;
    return true;
  }

  /** Copies selected nodes and their internal connections, plus independently selected blocks. */
  copy(selection: EditorSelection = this.state.selection): GraphClipboard {
    const normalized = selectionFor(this.state.document, clone(selection));
    const nodeIds = new Set(normalized.targets.filter(target => target.kind === "node").map(target => "id" in target ? target.id : ""));
    const nodes = this.state.document.nodes.filter(node => nodeIds.has(node.id));
    for (const target of normalized.targets) {
      if (target.kind !== "connection") continue;
      const connection = this.state.document.connections.find(item => item.id === target.id)!;
      if (!nodeIds.has(connection.source.nodeId) || !nodeIds.has(connection.target.nodeId)) throw new TypeError("Copy connections together with both endpoint nodes.");
    }
    const connections = this.state.document.connections.filter(connection => nodeIds.has(connection.source.nodeId) && nodeIds.has(connection.target.nodeId));
    const owned = new Set([...nodes, ...connections].flatMap(owner => Object.values(owner.blocks).flat().map(block => block.id)));
    const blockIds = new Set(normalized.targets.filter(target => target.kind === "block" && !owned.has(target.id)).map(target => "id" in target ? target.id : ""));
    const blocks = [...this.state.document.nodes, ...this.state.document.connections].flatMap(owner => Object.values(owner.blocks).flat()).filter(block => blockIds.has(block.id));
    return clone({ nodes, connections, blocks });
  }

  private outcome(kind: EditOutcome["kind"]): EditOutcome {
    return { kind, changeId: String(this.version), diagnostics: [] };
  }

  private checkIdle(): void {
    if (this.busy) throw new Error("Document mutations cannot reenter a transaction.");
  }

  private nextId(kind: "node" | "block" | "connection", occupied: ReadonlySet<string>): string {
    if (this.options.idFactory) return this.options.idFactory(kind);
    let id: string;
    do { id = `${kind}-${++this.identity}`; } while (occupied.has(id));
    return id;
  }
}
