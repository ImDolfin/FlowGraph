import type { Diagnostic, JsonValue, PanelState } from "../../contracts/index.js";
import type { EditorServices, EditorServiceProviders } from "../operations/index.js";
import type { FieldMetadataRules } from "../fields/index.js";

/** Status values shared by the panel runtime, rendered feedback, and styles. */
export const PANEL_OPERATION_STATUS = Object.freeze({
  idle: "idle",
  waiting: "waiting",
  loading: "loading",
  empty: "empty",
  success: "success",
  error: "error",
  unavailable: "unavailable",
} as const);

/** State of one declared read or explicit action, separate from authored history. */
export interface PanelOperationStatus {
  readonly status: (typeof PANEL_OPERATION_STATUS)[keyof typeof PANEL_OPERATION_STATUS];
  readonly message?: string;
  readonly diagnostics?: readonly Diagnostic[];
}

/** Detached panel data and operation feedback consumed by its view. */
export interface CustomPanelSnapshot {
  readonly state: PanelState;
  readonly reads: Readonly<Record<string, PanelOperationStatus>>;
  readonly actions: Readonly<Record<string, PanelOperationStatus>>;
  readonly error?: string;
}

/** Focused operation capabilities; the integration owns handlers and transport. */
export interface RuntimeProviders extends Pick<EditorServiceProviders, "actions" | "dataOptions" | "operations"> {
  readonly metadataHints?: FieldMetadataRules;
  readonly services?: EditorServices;
}

/** Notifications distinguish transient panel publications from authored document edits. */
export interface RuntimeCallbacks {
  /** Observes a transient panel update. */
  readonly onChange?: () => void;
  /** Lets the host reconcile an action's document proposal after the model accepts it. */
  readonly onDocumentChange?: () => void;
}

/** Whether a declared options request can run in the current panel context. */
export type PanelOptionsAvailability = "unavailable" | "paused" | "waiting" | "ready";

/** A detached list row with typed identity and values in column declaration order. */
export interface PanelRow {
  readonly key: string | number;
  readonly values: readonly JsonValue[];
}
