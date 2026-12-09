import type {
  EditorServices,
  ActionProvider,
  DataOptionsProvider,
  OperationProvider,
  InspectorSession,
  InspectorSessionOptions,
  InspectorState,
} from "../../application/index.js";
import type { MetadataHintRegistry } from "../fields/metadata-registry.js";

export { INSPECTOR_MODE } from "../../application/index.js";
export type { ResolvedTarget } from "../../application/index.js";

/** Feedback for a binding with missing required inputs. */
export const WAITING_FOR_VALUES = "Waiting for required values.";
/** Fallback feedback when model policy rejects an edit. */
export const EDIT_REJECTED = "Edit rejected.";
/** Separates the target kind from its exact authored identity. */
export const TARGET_ID_SEPARATOR = ":";

/** Optional provider capabilities and notification boundary of one mounted inspector. */
export interface InspectorControllerOptions extends InspectorSessionOptions {
  readonly dataOptions?: DataOptionsProvider;
  readonly actions?: ActionProvider;
  readonly operations?: OperationProvider;
  /** Shared resolved runtime capabilities for a workbench mount. */
  readonly services?: EditorServices;
  readonly metadataHints?: MetadataHintRegistry;
  readonly onChange: () => void;
  /** Opens a session owned by the workbench lifetime. */
  readonly openInspector?: (options: InspectorSessionOptions) => InspectorSession;
  /** Records an explicitly accepted block addition in the owning workbench's recent list. */
  readonly onBlockCreated?: (type: string) => void;
}

/** Links a browser render to its captured application state. */
export interface InspectorRenderState extends InspectorState {
  readonly generation: number;
  readonly captured: InspectorState;
}
