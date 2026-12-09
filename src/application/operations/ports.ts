import type { ActionRequest, ActionResult, JsonValue, OperationCall } from "../../contracts/index.js";

/** Optional transport seam for generated-panel read and explicit command operations. */
export interface OperationProvider {
  /** Executes a named operation and returns its detached data result. */
  invoke(call: OperationCall, signal: AbortSignal): Promise<JsonValue>;
}

/** Raw option results are shared by operation/request/context before per-field projection. */
export interface DataOptionsProvider {
  /** Loads raw data before the editor projects it into options for an individual field. */
  load(call: OperationCall, signal: AbortSignal): Promise<JsonValue>;
}

/** Optional command/action seam when an operation needs editor-aware graph effects. */
export interface ActionProvider {
  /** Executes an explicit action and may return a candidate document for edit policy to evaluate. */
  execute(request: ActionRequest, signal: AbortSignal): Promise<ActionResult>;
}
