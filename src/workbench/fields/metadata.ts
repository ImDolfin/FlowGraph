import { FIELD_CONTROL, METADATA_NAMES, VALUE_TYPE, type FieldSchema, type JsonValue } from "../../contracts/index.js";
import { getFirstMetadataEntry } from "../../application/index.js";
export {
  getFirstMetadataEntry,
  getMetadataEntries,
  hasMetadata,
  isFieldEnabled,
  isFieldVisible,
  matchesInspectorCondition,
  matchesMetadataRule,
  multiselectValue,
  normalizeNumber,
  readInspectorPath,
  resolveInspectorBinding,
} from "../../application/index.js";

const MULTILINE_ROWS = { minimumDefault: 3, maximumDefault: 8, limit: 100 } as const;
const PROGRESS_HEIGHT = { minimum: 4, maximum: 64, fallback: 16 } as const;
const RGB_CHANNEL_MAX = 255;

/** Formats detached values without coercing option identities. */
export function displayValue(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }

  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === "object" ? JSON.stringify(item) : String(item))).join(", ");
  }

  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Computes multiline row limits with normalized multiline taking precedence. */
export function multilineOptions(field: FieldSchema): { minimumRows: number; maximumRows: number; expands: boolean } | null {
  if (field.multiline === false) {
    return null;
  }

  const area = getFirstMetadataEntry(field, METADATA_NAMES.TextArea);
  const fixed = getFirstMetadataEntry(field, METADATA_NAMES.MultiLineProperty);
  if (!field.multiline && !area && !fixed) {
    return null;
  }

  const rows = (value: JsonValue | undefined, fallback: number) =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? Math.min(value, MULTILINE_ROWS.limit) : fallback;
  const minimumRows = rows(area?.values.minimumLines ?? fixed?.values.lines, MULTILINE_ROWS.minimumDefault);

  return {
    minimumRows,
    // The upper limit also accommodates the minimum when the authored limits are reversed.
    maximumRows: area ? Math.max(minimumRows, rows(area.values.maximumLines, MULTILINE_ROWS.maximumDefault)) : minimumRows,
    expands: Boolean(area),
  };
}

/** Reads a static nonempty suffix label. */
export function suffixLabel(field: FieldSchema): { label: string; overlay: boolean } | null {
  const hint = getFirstMetadataEntry(field, METADATA_NAMES.SuffixLabel),
    label = typeof hint?.values.label === "string" ? hint.values.label.trim() : "";
  return label ? { label, overlay: hint?.values.overlay === true } : null;
}

/** Reads and bounds static numeric progress-meter presentation. */
export function progressOptions(field: FieldSchema): {
  minimum: number;
  maximum: number;
  height: number;
  color: string | null;
  segmented: boolean;
  drawValueLabel: boolean;
} | null {
  if (field.control !== FIELD_CONTROL.number && field.control !== FIELD_CONTROL.range) {
    return null;
  }

  const hint = getFirstMetadataEntry(field, METADATA_NAMES.ProgressBar);
  if (!hint) {
    return null;
  }

  const minimum = hint.values.minimum,
    maximum = hint.values.maximum;
  if (
    typeof minimum !== "number" ||
    typeof maximum !== "number" ||
    !Number.isFinite(minimum) ||
    !Number.isFinite(maximum) ||
    maximum <= minimum
  ) {
    return null;
  }

  const rgb = [hint.values.red, hint.values.green, hint.values.blue];
  const color = rgb.every((value) => typeof value === "number" && Number.isFinite(value))
    ? `rgb(${rgb.map((value) => Math.round(Math.min(1, Math.max(0, value as number)) * RGB_CHANNEL_MAX)).join(",")})`
    : null;
  const height =
    typeof hint.values.height === "number" && Number.isFinite(hint.values.height)
      ? hint.values.height
      : PROGRESS_HEIGHT.fallback;

  return {
    minimum,
    maximum,
    color,
    height: Math.min(PROGRESS_HEIGHT.maximum, Math.max(PROGRESS_HEIGHT.minimum, Math.round(height))),
    segmented: hint.values.segmented === true,
    drawValueLabel: hint.values.drawValueLabel !== false,
  };
}

/** Describes normalized collection limits without interpreting source attributes. */
export function collectionHelp(field: FieldSchema): string {
  if (field.value.type !== VALUE_TYPE.array || (field.value.minItems === undefined && field.value.maxItems === undefined)) {
    return "";
  }

  return field.value.minItems === field.value.maxItems
    ? `Exactly ${field.value.minItems} items.`
    : `${field.value.minItems ?? 0}–${field.value.maxItems ?? "unlimited"} items.`;
}
