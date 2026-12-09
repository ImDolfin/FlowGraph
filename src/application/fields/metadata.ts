import {
  METADATA_NAMES,
  VALUE_TYPE,
  type FieldSchema,
  type JsonPath,
  type JsonValue,
  type MetadataEntry,
  type Condition,
  type ValueBinding,
} from "../../contracts/index.js";
import {
  equalJson,
  readPath,
  matchesCondition,
  resolveBinding,
  type BindingContext,
} from "../../model/index.js";
import {
  METADATA_HINT_CHECK,
  METADATA_RULE_VALUE_KEY,
  defaultMetadataHints,
  type FieldMetadataRules,
} from "./metadata-registry.js";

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
  hints: FieldMetadataRules = defaultMetadataHints,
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
  hints: FieldMetadataRules = defaultMetadataHints,
): boolean {
  if (field.readOnly) {
    return false;
  }

  if (field.enabledWhen) {
    return matchesInspectorCondition(field.enabledWhen, context);
  }

  return hints.matches(METADATA_HINT_CHECK.enabled, { field, fields, context, target: fieldTarget });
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
