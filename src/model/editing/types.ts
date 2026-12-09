import type { BlockDocument, ConnectionDocument, ELEMENT_KIND, NodeDocument, Point } from "../../contracts/index.js";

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
