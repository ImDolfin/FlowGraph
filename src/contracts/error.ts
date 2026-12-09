/** Stable reasons for rejected editor operations. */
export const FLOW_GRAPH_ERROR_CODES = Object.freeze({
  /** A requested schema definition is unavailable. */
  unknownDefinition: "unknown-definition",
  /** A requested editing or selection target is unavailable or invalid. */
  unknownTarget: "unknown-target",
  /** A requested field is unavailable. */
  unknownField: "unknown-field",
  /** A requested block slot is unavailable. */
  unknownSlot: "unknown-slot",
  /** A block slot would exceed its capacity. */
  slotFull: "slot-full",
  /** A block cannot be attached to its proposed owner or slot. */
  blockIncompatible: "block-incompatible",
  /** A connection does not match the endpoint port directions or accepted connection types. */
  portIncompatible: "port-incompatible",
  /** A node or port would exceed its connection limit. */
  connectionLimit: "connection-limit",
  /** A node does not allow a connection to itself. */
  selfConnection: "self-connection",
  /** A target field cannot be edited. */
  readOnlyField: "read-only-field",
  /** An identity is invalid or would change outside an explicit identity edit. */
  invalidIdentity: "invalid-identity",
  /** A property requires a structural editing operation. */
  structuralEdit: "structural-edit",
  /** A document, transaction, or permission probe encountered invalid state. */
  invalidState: "invalid-state",
} as const);

/** Machine-readable editor error or permission reason. */
export type FlowGraphErrorCode = (typeof FLOW_GRAPH_ERROR_CODES)[keyof typeof FLOW_GRAPH_ERROR_CODES];

/** Messages shared by edit permissions and transaction validation. */
export const EDIT_ERROR_MESSAGE = Object.freeze({
  unknownConnection: "Unknown connection identity.",
  unknownConnectionDefinition: "Unknown connection definition.",
  unknownDestinationSlot: "Unknown destination block slot.",
  incompatiblePortDirection: "Connection ports must be an output and input.",
  incompatibleConnectionType: "Connection type is incompatible with its port.",
  selfConnectionDisabled: "Self-connections are disabled.",
  maximumExceeded: "Schema maximum would be exceeded.",
} as const);

const ERROR_NAME = "FlowGraphError";

/** An editor error with a machine-readable reason. Extends TypeError for compatibility. */
export class FlowGraphError extends TypeError {
  constructor(
    readonly code: FlowGraphErrorCode,
    message: string,
  ) {
    super(message);
    this.name = ERROR_NAME;
  }
}

/** A permission result that can explain disabled operations without throwing.
 * A denied result carries the same code and message used by edit checks.
 */
export type PermissionResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: FlowGraphErrorCode;
      readonly message: string;
    };
