import type { JsonPath, JsonValue } from "./json.js";

/** Declarative values only: path roots are captured request context, never executable code. */
export type ValueBinding =
  | { readonly source: "literal"; readonly value: JsonValue }
  | { readonly source: "document" | "target" | "selection" | "panel"; readonly path: JsonPath }
  | { readonly source: "object"; readonly properties: Readonly<Record<string, ValueBinding>> }
  | { readonly source: "array"; readonly items: readonly ValueBinding[] };

/** Case-sensitive structural comparisons; paths use the same context as request bindings. */
export type Condition =
  | {
      readonly kind: "compare";
      readonly input: ValueBinding;
      readonly operator: "equals" | "not-equals";
      readonly value: JsonValue;
    }
  | { readonly kind: "compare"; readonly input: ValueBinding; readonly operator: "exists" | "truthy" }
  | { readonly kind: "all" | "any"; readonly conditions: readonly Condition[] }
  | { readonly kind: "not"; readonly condition: Condition };

/** A named operation and its entirely declarative request. */
export interface OperationBinding {
  readonly operationId: string;
  readonly request: ValueBinding;
}
