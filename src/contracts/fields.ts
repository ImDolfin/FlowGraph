import type { Condition, OperationBinding } from "./bindings.js";
import type { JsonPath, JsonValue, MetadataEntry, ValueShape } from "./json.js";

/** Controls implemented by the schema-driven inspector; metadata supplies presentation hints. */
export type FieldControl =
  "text" | "number" | "boolean" | "select" | "multiselect" | "string-list" | "string-map" | "range" | "json";

/** A selectable value; selection stores value rather than label. */
export interface OptionItem {
  readonly value: JsonValue;
  readonly label: string;
}

/** Static options or a read operation whose raw response is projected for this field. */
export type OptionSource =
  | { readonly kind: "static"; readonly items: readonly OptionItem[] }
  | {
      readonly kind: "operation";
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
