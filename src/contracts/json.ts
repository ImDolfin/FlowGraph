/** JSON values carried across the editor boundary; arrays and objects are detached data. */
export type JsonValue = null | boolean | number | string | JsonObject | readonly JsonValue[];

/** A JSON object whose keys are case-sensitive and whose values contain no runtime objects. */
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

/** Exact property names or zero-based array indices; an empty path selects its root. */
export type JsonPath = readonly (string | number)[];

/** A named presentation hint; unknown hints and properties must be retained. */
export interface MetadataEntry {
  readonly name: string;
  readonly values: JsonObject;
}

/** Discriminants supported by declarative JSON value shapes. */
export const VALUE_TYPE = Object.freeze({
  any: "any",
  null: "null",
  boolean: "boolean",
  string: "string",
  number: "number",
  array: "array",
  object: "object",
  union: "union",
} as const);

/** A finite description of JSON data, without executable validators or expressions.
 * Union shapes accept a value matching any one of their alternatives.
 */
export type ValueShape =
  | { readonly type: typeof VALUE_TYPE.any | typeof VALUE_TYPE.null | typeof VALUE_TYPE.boolean }
  | {
      readonly type: typeof VALUE_TYPE.string;
      readonly minLength?: number;
      readonly maxLength?: number;
      readonly enum?: readonly string[];
    }
  | {
      readonly type: typeof VALUE_TYPE.number;
      readonly minimum?: number;
      readonly maximum?: number;
      readonly integer?: boolean;
    }
  | {
      readonly type: typeof VALUE_TYPE.array;
      readonly items: ValueShape;
      readonly minItems?: number;
      readonly maxItems?: number;
    }
  | {
      readonly type: typeof VALUE_TYPE.object;
      readonly properties: Readonly<Record<string, ValueShape>>;
      readonly required?: readonly string[];
      readonly additionalProperties?: boolean;
    }
  | { readonly type: typeof VALUE_TYPE.union; readonly anyOf: readonly ValueShape[] };
