import { type ElementTarget } from "../contracts/document.js";
import { type FieldSchema } from "../contracts/fields.js";
import {
  type ActionProvider,
  type DataOptionsProvider,
  type OperationProvider,
  type RequestContext,
} from "../contracts/providers.js";
import { type ElementSchema } from "../contracts/schema.js";
import { type BindingContext } from "../bindings/evaluate.js";
import { type DocumentSnapshot } from "../editing/types.js";
import { EditorServices } from "../services/editor-services.js";
import { type MetadataHintRegistry } from "../fields/metadata-registry.js";

/** Determines whether an inspector follows selection or shows document fields. */
export const INSPECTOR_MODE = Object.freeze({ document: "document", selection: "selection" } as const);

/** Feedback for a binding with missing required inputs. */
export const WAITING_FOR_VALUES = "Waiting for required values.";
/** Fallback feedback when model policy rejects an edit. */
export const EDIT_REJECTED = "Edit rejected.";
/** Separates the target kind from its exact authored identity. */
export const TARGET_ID_SEPARATOR = ":";

/** Optional provider capabilities and notification boundary of one mounted inspector. */
export interface InspectorControllerOptions {
  readonly dataOptions?: DataOptionsProvider;
  readonly actions?: ActionProvider;
  readonly operations?: OperationProvider;
  /** Shared resolved runtime capabilities for a workbench mount. */
  readonly services?: EditorServices;
  readonly metadataHints?: MetadataHintRegistry;
  readonly onChange: () => void;
  readonly target?: (typeof INSPECTOR_MODE)[keyof typeof INSPECTOR_MODE];
  /** Optional document-field IDs for focused panels over the same document schema. */
  readonly fields?: readonly string[];
  /** Explicit target used by a nested block editor without changing global selection. */
  readonly elementTarget?: ElementTarget;
  /** Records an explicitly accepted block addition in the owning workbench's recent list. */
  readonly onBlockCreated?: (type: string) => void;
}

/** The authored entity and schema fields selected for inspection. */
export interface ResolvedTarget {
  readonly target: ElementTarget;
  readonly entity: unknown;
  readonly fields: readonly FieldSchema[];
  readonly definition?: ElementSchema;
  readonly label: string;
  readonly unknown: boolean;
}

/** Captures the authored snapshot and request context for one render. */
export interface InspectorRenderState {
  readonly snapshot: DocumentSnapshot;
  readonly resolved: ResolvedTarget;
  readonly generation: number;
  readonly context: BindingContext;
  /** Provider-facing model identity captured before asynchronous work starts. */
  readonly requestContext: RequestContext;
}
