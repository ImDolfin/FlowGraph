import { METADATA_NAMES } from "../contracts/metadata.js";
import { FIELD_CONTROL, type FieldSchema } from "../contracts/fields.js";
import { VALUE_TYPE, type JsonPath, type JsonValue, type MetadataEntry } from "../contracts/json.js";
import type { Condition, ValueBinding } from "../contracts/bindings.js";
import { equalJson, readPath } from "../bindings/json-path.js";
import { matchesCondition, resolveBinding, type BindingContext } from "../bindings/evaluate.js";
import {
  METADATA_HINT_CHECK,
  METADATA_RULE_VALUE_KEY,
  defaultMetadataHints,
  type MetadataHintRegistry,
} from "./metadata-registry.js";

const MULTILINE_ROWS = { minimumDefault: 3, maximumDefault: 8, limit: 100 } as const;
const PROGRESS_HEIGHT = { minimum: 4, maximum: 64, fallback: 16 } as const;
const RGB_CHANNEL_MAX = 255;

type MetadataTarget = { readonly metadata?: readonly MetadataEntry[] };

/** Reads authored data for display while retaining incompatible container shapes for raw inspection. */
export function readInspectorPath(root: unknown, path: JsonPath): { found: boolean; value?: JsonValue; error?: string } {
  try {
    return readPath(root, path);
  } catch (failure) {
    return { found: false, error: failure instanceof Error ? failure.message : String(failure) };
  }
}

/** Treats incompatible authored paths as unavailable inputs without weakening strict binding helpers. */
export function resolveInspectorBinding(binding: ValueBinding, context: BindingContext): { found: boolean; value?: JsonValue } {
  try {
    return resolveBinding(binding, context);
  } catch {
    return { found: false };
  }
}

/** Suspends a conditional UI capability when its authored input cannot be traversed. */
export function matchesInspectorCondition(condition: Condition | undefined, context: BindingContext): boolean {
  try {
    return matchesCondition(condition, context);
  } catch {
    return false;
  }
}

/** Returns exact named presentation hints in declaration order. */
export function getMetadataEntries(target: MetadataTarget | undefined, name: string): MetadataEntry[] {
  return (target?.metadata ?? []).filter((entry) => entry.name === name);
}

/** Returns the first exact named presentation hint. */
export function getFirstMetadataEntry(target: MetadataTarget | undefined, name: string): MetadataEntry | undefined {
  return getMetadataEntries(target, name)[0];
}

/** Tests whether a named presentation hint was supplied. */
export function hasMetadata(target: MetadataTarget | undefined, name: string): boolean {
  return getMetadataEntries(target, name).length > 0;
}

/** Evaluates legacy-shaped metadata references through exact schema field IDs and typed JSON values. */
export function matchesMetadataRule(
  rule: MetadataEntry,
  reference: string,
  fields: readonly FieldSchema[],
  target: unknown,
): boolean {
  const id = rule.values[reference];
  const field = fields.find((item) => item.id === id);
  if (!field) {
    return false;
  }

  const result = readInspectorPath(target, field.binding);
  return Object.hasOwn(rule.values, METADATA_RULE_VALUE_KEY)
    ? result.found && equalJson(result.value, rule.values[METADATA_RULE_VALUE_KEY])
    : result.found && Boolean(result.value);
}

/** Resolves field visibility, preferring the normalized condition over presentation hints. */
export function isFieldVisible(
  field: FieldSchema,
  fields: readonly FieldSchema[],
  context: BindingContext,
  fieldTarget: unknown = context.target,
  hints: MetadataHintRegistry = defaultMetadataHints,
): boolean {
  if (hasMetadata(field, METADATA_NAMES.HideInInspector)) {
    return false;
  }

  if (field.visibleWhen) {
    return matchesInspectorCondition(field.visibleWhen, context);
  }

  return hints.matches(METADATA_HINT_CHECK.visible, { field, fields, context, target: fieldTarget });
}

/** Resolves editability without letting metadata override explicit read-only schema. */
export function isFieldEnabled(
  field: FieldSchema,
  fields: readonly FieldSchema[],
  context: BindingContext,
  fieldTarget: unknown = context.target,
  hints: MetadataHintRegistry = defaultMetadataHints,
): boolean {
  if (field.readOnly) {
    return false;
  }

  if (field.enabledWhen) {
    return matchesInspectorCondition(field.enabledWhen, context);
  }

  return hints.matches(METADATA_HINT_CHECK.enabled, { field, fields, context, target: fieldTarget });
}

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

/** Wraps numeric input inclusively, then applies normalized bounds and integer requirements. */
export function normalizeNumber(field: FieldSchema, value: number): number {
  const wrap = getFirstMetadataEntry(field, METADATA_NAMES.Wrap);
  const minimum = wrap?.values.minimum,
    maximum = wrap?.values.maximum;
  if (typeof minimum === "number" && typeof maximum === "number" && maximum > minimum && (value < minimum || value > maximum)) {
    // Normalize the negative remainder so underflow wraps in the same interval as overflow.
    value = ((((value - minimum) % (maximum - minimum)) + maximum - minimum) % (maximum - minimum)) + minimum;
  }

  if (field.value.type === VALUE_TYPE.number) {
    // Round fractional bounds inward to find the integers the schema actually allows.
    const minimum =
      field.value.minimum === undefined ? -Infinity : field.value.integer ? Math.ceil(field.value.minimum) : field.value.minimum;
    const maximum =
      field.value.maximum === undefined ? Infinity : field.value.integer ? Math.floor(field.value.maximum) : field.value.maximum;
    if (minimum > maximum) {
      throw new RangeError(
        field.value.integer ? "Numeric bounds contain no integer value." : "Numeric minimum exceeds maximum.",
      );
    }

    if (field.value.integer) {
      value = Math.round(value);
    }

    value = Math.min(maximum, Math.max(minimum, value));
  }

  return value;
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

/** Converts typed option selections without dropping authored values absent from the current result. */
export function multiselectValue(
  field: FieldSchema,
  items: readonly { readonly value: JsonValue }[],
  previous: readonly JsonValue[],
  selected: readonly JsonValue[],
): readonly JsonValue[] {
  const inverted = getFirstMetadataEntry(field, METADATA_NAMES.SelectionList)?.values.storesUnselectedValues === true;
  const known = items
    .filter((item) => inverted !== selected.some((value) => equalJson(value, item.value)))
    .map((item) => item.value);
  // The rendered choices can update known values only. Carry forward stored values absent from the current options.
  const unknown = previous.filter((value) => !items.some((item) => equalJson(value, item.value)));

  return [...unknown, ...known];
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
