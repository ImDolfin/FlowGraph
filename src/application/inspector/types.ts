import type { ElementSchema, ElementTarget, FieldSchema } from "../../contracts/index.js";
import type { BindingContext } from "../../model/index.js";
import type { DocumentSnapshot, EditOutcome } from "../document/index.js";
import type { FieldLayoutState, FieldMetadataRules, SchemaFieldLayoutItem } from "../fields/index.js";
import type { ActionResult, RequestContext } from "../operations/index.js";

/** Determines whether an inspector follows selection or shows document fields. */
export const INSPECTOR_MODE = Object.freeze({ document: "document", selection: "selection" } as const);

/** Selects an inspector target and configures its field rules. */
export interface InspectorSessionOptions {
  readonly target?: (typeof INSPECTOR_MODE)[keyof typeof INSPECTOR_MODE];
  /** A fixed element to inspect without changing the model selection. */
  readonly elementTarget?: ElementTarget;
  /** Optional document-field IDs shown by the inspector. */
  readonly fields?: readonly string[];
  /** Runtime predicates and layout hints evaluated without a view. */
  readonly metadataHints?: FieldMetadataRules;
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

/** Field values and availability in a captured inspector state. */
export interface InspectorFieldState extends FieldLayoutState {
  /** Indicates whether this field supports reset before other availability checks. */
  readonly resettable: boolean;
}

/** Captures the selected target, schema layout and request context. */
export interface InspectorState {
  readonly snapshot: DocumentSnapshot;
  readonly resolved: ResolvedTarget;
  readonly context: BindingContext;
  readonly requestContext: RequestContext;
  readonly fields: readonly InspectorFieldState[];
  readonly layout: readonly SchemaFieldLayoutItem[];
}

/** Reasons a declared action cannot start in the captured context. */
export const INSPECTOR_ACTION_AVAILABILITY = Object.freeze({
  ready: "ready",
  unavailable: "unavailable",
  undeclared: "undeclared",
  waiting: "waiting",
  noProvider: "no-provider",
  pending: "pending",
} as const);

/** Current availability of an explicit inspector action. */
export type InspectorActionAvailability =
  (typeof INSPECTOR_ACTION_AVAILABILITY)[keyof typeof INSPECTOR_ACTION_AVAILABILITY];

/** Accepted provider result and, when supplied, the outcome of proposing its document. */
export interface InspectorActionResult {
  readonly result: ActionResult;
  readonly edit?: EditOutcome;
}
