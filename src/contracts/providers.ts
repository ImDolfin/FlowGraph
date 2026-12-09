import type { EditorDocument, EditorSelection, ElementTarget } from "./document.js";
import type { JsonObject, JsonPath, JsonValue } from "./json.js";
import type { EditorSchema } from "./schema.js";

/** Severity levels reported by validation and edit policy. */
export const DIAGNOSTIC_SEVERITY = Object.freeze({ info: "info", warning: "warning", error: "error" } as const);

/** Visual treatments for editor annotations. */
export const FEEDBACK_TONE = Object.freeze({
  neutral: "neutral",
  info: "info",
  success: "success",
  warning: "warning",
  error: "error",
} as const);

/** Decision kinds returned by application edit policy. */
export const EDIT_POLICY_DECISION = Object.freeze({ accept: "accept", reject: "reject" } as const);

/** Request-scoped editor state, captured so late async responses can be retired. */
export interface RequestContext {
  readonly documentId: string;
  readonly changeId: string;
  readonly selection: EditorSelection;
}

/** A detached named-operation request; no URL or handler enters the schema. */
export interface OperationCall {
  readonly operationId: string;
  readonly request: JsonValue;
  readonly context: RequestContext;
}

/** Optional transport seam for generated-panel read and explicit command operations. */
export interface OperationProvider {
  invoke(call: OperationCall, signal: AbortSignal): Promise<JsonValue>;
}

/** Raw option results are shared by operation/request/context before per-field projection. */
export interface DataOptionsProvider {
  load(call: OperationCall, signal: AbortSignal): Promise<JsonValue>;
}

/** A document reference for a persistence list, independent of any storage implementation. */
export interface DocumentReference {
  readonly id: string;
  readonly label: string;
  readonly revision?: string;
}

/** Optional independent persistence capabilities; absent methods are unavailable UI operations. */
export interface PersistenceProvider {
  list?(signal: AbortSignal): Promise<readonly DocumentReference[]>;
  load?(id: string, signal: AbortSignal): Promise<EditorDocument>;
  save?(document: EditorDocument, signal: AbortSignal): Promise<DocumentReference>;
}

/** A detached issue targeted at an element and optional exact entity-relative field path. */
export interface Diagnostic {
  readonly severity: (typeof DIAGNOSTIC_SEVERITY)[keyof typeof DIAGNOSTIC_SEVERITY];
  readonly code: string;
  readonly message: string;
  readonly target?: ElementTarget;
  readonly path?: JsonPath;
}

/** Optional asynchronous validation, without engine or persistence policy. */
export interface ValidationProvider {
  validate(document: EditorDocument, schema: EditorSchema, signal: AbortSignal): Promise<readonly Diagnostic[]>;
}

/** Proposed local change; before, proposed and any policy effects form one history entry. */
export interface EditProposal {
  readonly changeId: string;
  readonly label: string;
  readonly before: EditorDocument;
  readonly proposed: EditorDocument;
  readonly schema: EditorSchema;
  readonly selection: EditorSelection;
}

/** A synchronous policy decision. Accepted schema updates carry effective rules atomically.
 * Rejection leaves the document unchanged and returns diagnostics to the caller.
 */
export type EditDecision =
  | {
      readonly kind: typeof EDIT_POLICY_DECISION.accept;
      readonly document: EditorDocument;
      readonly schema?: EditorSchema;
      readonly selection?: EditorSelection;
    }
  | { readonly kind: typeof EDIT_POLICY_DECISION.reject; readonly diagnostics: readonly Diagnostic[] };

/** Optional application policy hook; no transaction engine is implemented by this interface. */
export interface EditPolicy {
  evaluate(proposal: EditProposal): EditDecision;
}

/** An explicit named action with the detached graph and request-time context. */
export interface ActionRequest extends OperationCall {
  readonly document: EditorDocument;
}

/** Data for panel display and an optional candidate graph, applied through edit policy/history. */
export interface ActionResult {
  readonly value: JsonValue;
  readonly document?: EditorDocument;
  readonly diagnostics?: readonly Diagnostic[];
}

/** Optional command/action seam when an operation needs editor-aware graph effects. */
export interface ActionProvider {
  execute(request: ActionRequest, signal: AbortSignal): Promise<ActionResult>;
}

/** Visual feedback addressed by stable identity, never a runtime component or session. */
export interface Annotation {
  readonly target: ElementTarget;
  readonly label?: string;
  readonly tone?: (typeof FEEDBACK_TONE)[keyof typeof FEEDBACK_TONE];
  readonly values?: JsonObject;
}

/** Full observation snapshot; sequence increases within one subscription. Omitted panels clear their observation data. */
export interface ObservationFrame {
  readonly documentId: string;
  readonly sequence: number;
  readonly annotations: readonly Annotation[];
  readonly panels?: Readonly<Record<string, JsonObject>>;
}

/** Optional observation stream. Return a cleanup function; none of these values are authored. */
export interface ObservationProvider {
  subscribe(documentId: string, publish: (frame: ObservationFrame) => void, signal: AbortSignal): () => void;
}
