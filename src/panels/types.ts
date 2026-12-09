import type { JsonValue } from "../contracts/json.js";
import type { PanelState } from "../contracts/panels.js";
import type { ActionProvider, Diagnostic, OperationProvider } from "../contracts/providers.js";
import type { EditorServices } from "../services/editor-services.js";
import type { MetadataHintRegistry } from "../fields/metadata-registry.js";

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
export interface RuntimeProviders {
  readonly metadataHints?: MetadataHintRegistry;
  readonly services?: EditorServices;
  readonly operations?: OperationProvider;
  readonly actions?: ActionProvider;
}

/** Notifications distinguish transient panel publications from authored document edits. */
export interface RuntimeCallbacks {
  readonly onChange: () => void;
  /** Lets the host reconcile an action's document proposal after the model accepts it. */
  readonly onDocumentChange: () => void;
}

/** A detached list row with typed identity and values in column declaration order. */
export interface PanelRow {
  readonly key: string | number;
  readonly values: readonly JsonValue[];
}
