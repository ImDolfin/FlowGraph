/** Stable reasons for rejected editor operations; applications may display the accompanying message. */
export type FlowGraphErrorCode =
  | "unknown-definition"
  | "unknown-target"
  | "unknown-field"
  | "unknown-slot"
  | "slot-full"
  | "block-incompatible"
  | "port-incompatible"
  | "connection-limit"
  | "self-connection"
  | "read-only-field"
  | "invalid-identity"
  | "structural-edit"
  | "invalid-state";

/** An editor error with a machine-readable reason. Extends TypeError for compatibility. */
export class FlowGraphError extends TypeError {
  constructor(
    readonly code: FlowGraphErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FlowGraphError";
  }
}

/** A permission result that can explain disabled operations without throwing. */
export type PermissionResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: FlowGraphErrorCode;
      readonly message: string;
    };
