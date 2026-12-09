import type { FieldSchema } from "../contracts/fields.js";
import { VALUE_TYPE, type MetadataEntry } from "../contracts/json.js";
import { GALLERY_PARAMETER, type GalleryCatalog } from "./types.js";

const METADATA_BOUNDS = [
  ["minimum", "maximum"],
  ["minimumLines", "maximumLines"],
] as const;
const MINIMUM_EXCEEDS_MAXIMUM_MESSAGE = "minimum must not exceed maximum.";

/** Returns the first invalid metadata parameter message. */
export function metadataValidationError(
  entries: readonly MetadataEntry[],
  attributes: GalleryCatalog["attributes"],
): string | undefined {
  for (const entry of entries) {
    const definition = attributes.find((item) => item.name === entry.name);
    for (const [key, parameter] of Object.entries(definition?.parameters ?? {})) {
      // Allow a blank optional color and ask the browser which supplied values it can render.
      const value = entry.values[key];
      if (
        parameter.format === GALLERY_PARAMETER.colorFormat &&
        value != null &&
        value !== "" &&
        (typeof value !== "string" || !CSS.supports("color", value))
      ) {
        return `${entry.name}: enter a valid color.`;
      }
    }

    // A one-sided bound is valid. Compare only when both limits are present as numbers.
    for (const [min, max] of METADATA_BOUNDS) {
      const lower = entry.values[min!],
        upper = entry.values[max!];
      if (typeof lower === "number" && typeof upper === "number" && lower > upper) {
        return `${entry.name}: ${MINIMUM_EXCEEDS_MAXIMUM_MESSAGE}`;
      }
    }
  }

  return undefined;
}

/** Returns the first invalid field bounds message. */
export function fieldValidationError(fields: readonly FieldSchema[]): string | undefined {
  for (const field of fields) {
    const shape = field.value;
    if (
      (shape.type === VALUE_TYPE.number &&
        shape.minimum !== undefined &&
        shape.maximum !== undefined &&
        shape.minimum > shape.maximum) ||
      (shape.type === VALUE_TYPE.string &&
        shape.minLength !== undefined &&
        shape.maxLength !== undefined &&
        shape.minLength > shape.maxLength) ||
      (shape.type === VALUE_TYPE.array &&
        shape.minItems !== undefined &&
        shape.maxItems !== undefined &&
        shape.minItems > shape.maxItems)
    ) {
      return `${field.label}: ${MINIMUM_EXCEEDS_MAXIMUM_MESSAGE}`;
    }
  }

  return undefined;
}
