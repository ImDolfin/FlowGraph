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

/** A finite description of JSON data, without executable validators or expressions. */
export type ValueShape =
  | { readonly type: "any" | "null" | "boolean" }
  | {
      readonly type: "string";
      readonly minLength?: number;
      readonly maxLength?: number;
      readonly enum?: readonly string[];
    }
  | { readonly type: "number"; readonly minimum?: number; readonly maximum?: number; readonly integer?: boolean }
  | { readonly type: "array"; readonly items: ValueShape; readonly minItems?: number; readonly maxItems?: number }
  | {
      readonly type: "object";
      readonly properties: Readonly<Record<string, ValueShape>>;
      readonly required?: readonly string[];
      readonly additionalProperties?: boolean;
    }
  | { readonly type: "union"; readonly anyOf: readonly ValueShape[] };
