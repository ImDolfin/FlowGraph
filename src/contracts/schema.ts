import type { FieldSchema } from "./fields.js";
import type { JsonObject, JsonPath, MetadataEntry } from "./json.js";
import type { OperationSchema, PanelAction, PanelSchema } from "./panels.js";
import type { CONTRACT_KIND, WireFormatVersion } from "./version.js";

/** Declares whether a port receives or originates a connection. */
export const PORT_DIRECTION = Object.freeze({ input: "input", output: "output" } as const);

/** Named block attachment rules; no runtime block categories are built into the editor. */
export interface BlockSlotSchema {
  readonly id: string;
  readonly label: string;
  readonly allowedTypes: readonly string[];
  readonly minItems?: number;
  readonly maxItems?: number;
}

/** A node-local connection port with optional cardinality and connection-type restrictions. */
export interface PortSchema {
  readonly id: string;
  readonly label: string;
  readonly direction: (typeof PORT_DIRECTION)[keyof typeof PORT_DIRECTION];
  readonly connectionTypes?: readonly string[];
  readonly minConnections?: number;
  readonly maxConnections?: number;
}

/** Effective node rules; a per-node override replaces the entire type-level rule object. */
export interface NodeRules {
  readonly ports: readonly PortSchema[];
  readonly blockSlots: readonly BlockSlotSchema[];
  readonly minIncoming?: number;
  readonly maxIncoming?: number;
  readonly minOutgoing?: number;
  readonly maxOutgoing?: number;
  readonly allowSelfConnections?: boolean;
}

/** Exact entity-relative data paths used for schema-driven graph cards. */
export interface GraphPresentation {
  /** Optional displayed identity; editing and routing still use the stable element ID. */
  readonly identity?: JsonPath;
  readonly title?: JsonPath;
  readonly subtitle?: JsonPath;
  readonly badges?: readonly JsonPath[];
  readonly color?: string;
}

/** Common definition catalog data used by creation menus and inspectors. */
export interface ElementSchema {
  readonly type: string;
  readonly label: string;
  readonly category?: string;
  readonly description?: string;
  readonly fields: readonly FieldSchema[];
  readonly actions?: readonly PanelAction[];
  readonly metadata?: readonly MetadataEntry[];
}

/** A node definition and its initial graph-editing rules. */
export interface NodeSchema extends ElementSchema {
  readonly rules: NodeRules;
  readonly appearance?: GraphPresentation;
}

/** A block definition, available in node slots that name its type and optionally in connection-owned slots. */
export interface BlockSchema extends ElementSchema {
  /** Enables new connection-owned attachments when exactly true; omission defaults to false. Node slot use is unaffected. */
  readonly allowAsEffect?: boolean;
}

/** Connection values and edge-owned block slots, including ordered edge components. */
export interface ConnectionSchema extends ElementSchema {
  readonly blockSlots: readonly BlockSlotSchema[];
}

/** Effective rules scoped to one document, so reused schema catalogs do not mix instance identities.
 * Each matching node entry replaces its type's rules as a whole.
 */
export interface InstanceRules {
  readonly documentId: string;
  readonly nodes: Readonly<Record<string, NodeRules>>;
}

/** Single authoring catalog and panel/operation contract, separate from authored graph values. */
export interface EditorSchema {
  readonly kind: typeof CONTRACT_KIND.schema;
  readonly formatVersion: WireFormatVersion;
  readonly id: string;
  readonly revision?: string;
  readonly fields: readonly FieldSchema[];
  readonly nodes: readonly NodeSchema[];
  readonly blocks: readonly BlockSchema[];
  readonly connections: readonly ConnectionSchema[];
  /** Full effective rules for document node IDs whose rules depend on authored values. */
  readonly instanceRules?: InstanceRules;
  readonly panels: readonly PanelSchema[];
  readonly operations: readonly OperationSchema[];
  readonly extensions?: JsonObject;
}
