import type {
  BlockDocument,
  ConnectionDocument,
  EditorDocument,
  EditorSelection,
  ELEMENT_KIND,
  IdentifiedElementKind,
  NodeDocument,
  Point,
} from "../contracts/document.js";
import type { Diagnostic, EditPolicy } from "../contracts/providers.js";
import type { EditorSchema } from "../contracts/schema.js";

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

/** Creation options; omitted labels stay absent unless the schema supplies a default. */
export interface NodeCreationOptions {
  readonly id?: string;
  readonly label?: string;
  readonly position?: Point | null;
}

/** Placement for a new block in a named slot; omitted index appends. */
export interface BlockCreationOptions {
  readonly id?: string;
  readonly index?: number;
}

/** A detached reusable fragment, including unknown nested authored content.
 * Standalone blocks are separate from blocks already carried by their owners.
 */
export interface GraphClipboard {
  readonly nodes: readonly NodeDocument[];
  readonly connections: readonly ConnectionDocument[];
  readonly blocks: readonly BlockDocument[];
}

/** Authored node/connection position offset and destination for standalone blocks when pasting a fragment. */
export interface PasteOptions {
  readonly offset?: Point;
  readonly owner?: { readonly kind: typeof ELEMENT_KIND.node | typeof ELEMENT_KIND.connection; readonly id: string };
  readonly slot?: string;
}
