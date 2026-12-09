import type { JsonPath, JsonValue } from "./json.js";

/** Sources that supply a binding's value or path root. */
export const BINDING_SOURCE = Object.freeze({
  literal: "literal",
  document: "document",
  target: "target",
  selection: "selection",
  panel: "panel",
  object: "object",
  array: "array",
} as const);

/** Forms of a declarative condition. */
export const CONDITION_KIND = Object.freeze({ compare: "compare", all: "all", any: "any", not: "not" } as const);

/** Operators supported by a comparison condition. */
export const CONDITION_OPERATOR = Object.freeze({
  equals: "equals",
  notEquals: "not-equals",
  exists: "exists",
  truthy: "truthy",
} as const);

/** Declarative values only: path roots are captured request context, never executable code.
 * Object and array bindings compose other bindings into one request value.
 */
export type ValueBinding =
  | { readonly source: typeof BINDING_SOURCE.literal; readonly value: JsonValue }
  | {
      readonly source:
        | typeof BINDING_SOURCE.document
        | typeof BINDING_SOURCE.target
        | typeof BINDING_SOURCE.selection
        | typeof BINDING_SOURCE.panel;
      readonly path: JsonPath;
    }
  | { readonly source: typeof BINDING_SOURCE.object; readonly properties: Readonly<Record<string, ValueBinding>> }
  | { readonly source: typeof BINDING_SOURCE.array; readonly items: readonly ValueBinding[] };

/** Case-sensitive structural comparisons; paths use the same context as request bindings. */
export type Condition =
  | {
      readonly kind: typeof CONDITION_KIND.compare;
      readonly input: ValueBinding;
      readonly operator: typeof CONDITION_OPERATOR.equals | typeof CONDITION_OPERATOR.notEquals;
      readonly value: JsonValue;
    }
  | {
      readonly kind: typeof CONDITION_KIND.compare;
      readonly input: ValueBinding;
      readonly operator: typeof CONDITION_OPERATOR.exists | typeof CONDITION_OPERATOR.truthy;
    }
  | { readonly kind: typeof CONDITION_KIND.all | typeof CONDITION_KIND.any; readonly conditions: readonly Condition[] }
  | { readonly kind: typeof CONDITION_KIND.not; readonly condition: Condition };

/** A named operation and its entirely declarative request. */
export interface OperationBinding {
  readonly operationId: string;
  readonly request: ValueBinding;
}
