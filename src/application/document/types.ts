import type {
  Diagnostic, EditorDocument, EditorSchema, EditorSelection, IdentifiedElementKind,
} from "../../contracts/index.js";
import type { EditPolicy } from "./edit-policy.js";

/** Reasons for model change notifications. */
export const MODEL_CHANGE_REASON = Object.freeze({
  transaction: "transaction",
  undo: "undo",
  redo: "redo",
  selection: "selection",
  replace: "replace",
} as const);

/** Observable results of a local edit attempt. */
export const EDIT_OUTCOME_KIND = Object.freeze({
  accepted: "accepted",
  rejected: "rejected",
  unchanged: "unchanged",
} as const);

/** Deeply frozen state captured after an edit, selection change or history traversal. */
export interface DocumentSnapshot {
  readonly document: EditorDocument;
  readonly schema: EditorSchema;
  readonly selection: EditorSelection;
  readonly changeId: string;
}

/** One synchronous publication. Rejected edits and unchanged selections do not notify. */
export interface ModelChange {
  readonly reason: (typeof MODEL_CHANGE_REASON)[keyof typeof MODEL_CHANGE_REASON];
  /** Authored revision; selection-only publications retain the current identifier. */
  readonly changeId: string;
  readonly label?: string;
  readonly schemaChanged: boolean;
}

/** Instance-local editing options. Initial authored content is supplied by the integration. */
export interface DocumentModelOptions {
  readonly policy?: EditPolicy;
  /** Generates an element ID; collisions and empty results reject the transaction. */
  readonly idFactory?: (kind: IdentifiedElementKind) => string;
  /** Maximum undoable transactions retained; defaults to 120. */
  readonly historyLimit?: number;
}

/** A transaction either publishes all state, reports policy rejection, or leaves history unchanged. */
export interface EditOutcome {
  readonly kind: (typeof EDIT_OUTCOME_KIND)[keyof typeof EDIT_OUTCOME_KIND];
  readonly changeId: string;
  readonly diagnostics: readonly Diagnostic[];
}
