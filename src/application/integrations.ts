import type { Diagnostic, DocumentReference, EditorDocument, EditorSchema } from "../contracts/index.js";

/** Optional independent persistence capabilities; absent methods are unavailable UI operations. */
export interface PersistenceProvider {
  /** Lists documents available to the integrating application. */
  list?(signal: AbortSignal): Promise<readonly DocumentReference[]>;
  /** Loads the authored document identified by the given reference. */
  load?(id: string, signal: AbortSignal): Promise<EditorDocument>;
  /** Saves the supplied document and returns its resulting reference. */
  save?(document: EditorDocument, signal: AbortSignal): Promise<DocumentReference>;
}

/** Optional asynchronous validation, without engine or persistence policy. */
export interface ValidationProvider {
  /** Checks the supplied document against the schema and returns targeted diagnostics. */
  validate(document: EditorDocument, schema: EditorSchema, signal: AbortSignal): Promise<readonly Diagnostic[]>;
}
