import type { Condition, OperationBinding } from "./bindings.js";
import type { JsonPath, JsonValue, MetadataEntry, ValueShape } from "./json.js";

/** Controls implemented by the schema-driven inspector. */
export const FIELD_CONTROL = Object.freeze({
  text: "text",
  number: "number",
  boolean: "boolean",
  select: "select",
  multiselect: "multiselect",
  stringList: "string-list",
  stringMap: "string-map",
  range: "range",
  json: "json",
} as const);

/** Exact control identifier on a field schema. */
export type FieldControl = (typeof FIELD_CONTROL)[keyof typeof FIELD_CONTROL];

/** Sources supported by the field option resolver. */
export const OPTION_SOURCE_KIND = Object.freeze({
  static: "static",
  operation: "operation",
} as const);

/** Schema member names used in dynamic paths and own-property checks. */
export const FIELD_PROPERTY = Object.freeze({
  id: "id",
  label: "label",
  control: "control",
  binding: "binding",
  value: "value",
  metadata: "metadata",
  defaultValue: "defaultValue",
  options: "options",
  group: "group",
  dependsOn: "dependsOn",
} as const);

/** A selectable value; selection stores value rather than label. */
export interface OptionItem {
  readonly value: JsonValue;
  readonly label: string;
}

/** Static options or a read operation whose raw response is projected for this field.
 * Operation paths locate the items and each item's value and label.
 */
export type OptionSource =
  | { readonly kind: typeof OPTION_SOURCE_KIND.static; readonly items: readonly OptionItem[] }
  | {
      readonly kind: typeof OPTION_SOURCE_KIND.operation;
      readonly operation: OperationBinding;
      readonly items: JsonPath;
      readonly value: JsonPath;
      readonly label: JsonPath;
    };

/** A field's exact target-relative storage path, value description and presentation. */
export interface FieldSchema {
  readonly id: string;
  readonly label: string;
  readonly binding: JsonPath;
  readonly control: FieldControl;
  readonly value: ValueShape;
  readonly description?: string;
  readonly placeholder?: string;
  readonly required?: boolean;
  readonly requiredMessage?: string;
  readonly readOnly?: boolean;
  /** Custom panels show an input reset control unless explicitly false. */
  readonly showReset?: boolean;
  readonly multiline?: boolean;
  readonly allowCustomValue?: boolean;
  readonly group?: string;
  readonly order?: number;
  /** Absence means no declared default; null is an explicit default. Clone containers on use. */
  readonly defaultValue?: JsonValue;
  readonly options?: OptionSource;
  /** Exact source field IDs whose direct edits reset this field in the same transaction; resets do not cascade. */
  readonly dependsOn?: readonly string[];
  readonly visibleWhen?: Condition;
  readonly enabledWhen?: Condition;
  readonly metadata?: readonly MetadataEntry[];
}
