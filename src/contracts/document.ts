import type { JsonObject } from "./json.js";
import type { CONTRACT_KIND, WireFormatVersion } from "./version.js";

/** Identifies the authored elements that may be addressed by an editor target. */
export const ELEMENT_KIND = Object.freeze({
  document: "document",
  node: "node",
  block: "block",
  connection: "connection",
} as const);

/** Identifies kinds that carry an element ID within an authored document. */
export type IdentifiedElementKind = Exclude<(typeof ELEMENT_KIND)[keyof typeof ELEMENT_KIND], typeof ELEMENT_KIND.document>;

/** Authored property names used for exact binding paths and structural edit checks. */
export const AUTHORED_PROPERTY = Object.freeze({
  id: "id",
  kind: "kind",
  formatVersion: "formatVersion",
  schemaId: "schemaId",
  nodes: "nodes",
  connections: "connections",
  blocks: "blocks",
  source: "source",
  target: "target",
  type: "type",
  position: "position",
  label: "label",
  values: "values",
  x: "x",
  y: "y",
} as const);

/** Exact path of an authored document's identity. */
export const DOCUMENT_ID_PATH = Object.freeze([AUTHORED_PROPERTY.id] as const);

/** Authored canvas coordinates, independent of the viewport. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A block owned by one named node/connection slot; array position preserves authored order. */
export interface BlockDocument {
  readonly id: string;
  readonly type: string;
  readonly values: JsonObject;
  readonly extensions?: JsonObject;
}

/** An authored node. Missing schema definitions never authorize discarding its contents.
 * A null position leaves placement to the editor.
 */
export interface NodeDocument {
  readonly id: string;
  readonly type: string;
  readonly label?: string;
  readonly position: Point | null;
  readonly values: JsonObject;
  readonly blocks: Readonly<Record<string, readonly BlockDocument[]>>;
  readonly extensions?: JsonObject;
}

/** A connection endpoint; port IDs are scoped to the referenced node. */
export interface PortReference {
  readonly nodeId: string;
  readonly portId: string;
}

/** A stable connection identity that does not change when endpoints are edited. */
export interface ConnectionDocument {
  readonly id: string;
  readonly type: string;
  readonly source: PortReference;
  readonly target: PortReference;
  /** Authored world-space nodule center; omitted or null keeps automatic placement. */
  readonly position?: Point | null;
  readonly values: JsonObject;
  readonly blocks: Readonly<Record<string, readonly BlockDocument[]>>;
  readonly extensions?: JsonObject;
}

/** The authored graph payload. Observations, sessions and panel request state do not belong here. */
export interface EditorDocument {
  readonly kind: typeof CONTRACT_KIND.document;
  readonly formatVersion: WireFormatVersion;
  readonly id: string;
  readonly schemaId: string;
  readonly schemaRevision?: string;
  /** Optional persistence revision, not the editor's local change counter. */
  readonly revision?: string;
  readonly values: JsonObject;
  readonly nodes: readonly NodeDocument[];
  readonly connections: readonly ConnectionDocument[];
  readonly extensions?: JsonObject;
}

/** An authored element target. Element IDs are unique across one document. */
export type ElementTarget =
  | { readonly kind: typeof ELEMENT_KIND.document }
  | { readonly kind: IdentifiedElementKind; readonly id: string };

/** Detached selection; primary, when present, must also occur in targets. */
export interface EditorSelection {
  readonly targets: readonly ElementTarget[];
  readonly primary?: ElementTarget;
}
