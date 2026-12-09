import { FIELD_PROPERTY, type FieldSchema } from "../contracts/fields.js";
import type { JsonPath, JsonValue, MetadataEntry } from "../contracts/json.js";
import type { GalleryAttribute } from "./types.js";
import { readPath, writePath } from "../bindings/json-path.js";
import { METADATA_FIELD_KEYS } from "../contracts/metadata.js";

const SCALAR_FIELD_REFERENCES = [
  METADATA_FIELD_KEYS.fieldName,
  METADATA_FIELD_KEYS.condition,
  METADATA_FIELD_KEYS.toggleMember,
  METADATA_FIELD_KEYS.dataField,
  METADATA_FIELD_KEYS.titleField,
  METADATA_FIELD_KEYS.subtitleField,
] as const;

/** First suffix tried when a gallery field or group name is already in use. */
export const INITIAL_DUPLICATE_SUFFIX = 2;

/** Exact schema members replaced by the gallery's disposable metadata projection. */
export const GALLERY_SCHEMA_MEMBER = Object.freeze({
  appearance: "appearance",
  fields: "fields",
  metadata: "metadata",
  operations: "operations",
} as const);

/** Base settings and independent metadata used to remove effects without retaining stale values. */
export interface GalleryFieldDraft {
  readonly base: FieldSchema;
  readonly metadata: readonly MetadataEntry[];
}

/** Detaches field settings from metadata before editing. */
export function createGalleryFieldDraft(field: FieldSchema, base: FieldSchema = field): GalleryFieldDraft {
  return { base: { ...structuredClone(base), metadata: [] }, metadata: structuredClone(field.metadata ?? []) };
}

/** Applies declared exact-path effects in metadata priority order. */
export function compileGalleryField(draft: GalleryFieldDraft, definitions: readonly GalleryAttribute[]): FieldSchema {
  // Start from base settings each time. Removing an attribute then drops its old writes.
  const field = { ...structuredClone(draft.base), metadata: structuredClone(draft.metadata) };

  // Keep declaration order when effects have the same priority, since they may write the same property.
  const ordered = draft.metadata
    .map((entry, index) => ({ entry, index, definition: definitions.find((item) => item.name === entry.name) }))
    .sort((a, b) => (a.definition?.priority ?? 0) - (b.definition?.priority ?? 0) || a.index - b.index);

  for (const { entry, definition } of ordered) {
    for (const effect of definition?.effects ?? []) {
      const value = effect.parameter ? entry.values[effect.parameter] : effect.value;
      // Null clears a shape constraint. An omitted parameter leaves the current property alone.
      if (value === null && effect.path[0] === FIELD_PROPERTY.value) {
        writePath(field, effect.path, undefined);
      } else if (value !== undefined) {
        setGalleryPath(field, effect.path, value);
      }
    }
  }

  return field;
}

/** Writes one detached JSON property by exact path. */
export function setGalleryPath(target: unknown, path: JsonPath, value: JsonValue): void {
  writePath(target, path, value);
}

/** Selects an unused exact field identity without changing existing fields. */
export function getUniqueGalleryFieldName(name: string, existing: readonly GalleryFieldDraft[]): string {
  let candidate = name,
    suffix = INITIAL_DUPLICATE_SUFFIX;
  while (existing.some((field) => field.base.id === candidate)) {
    candidate = `${name}${suffix++}`;
  }

  return candidate;
}

/** Remaps only declared field references while retaining unknown metadata members. */
export function remapGalleryMetadata(
  metadata: readonly MetadataEntry[],
  names: ReadonlyMap<string, string>,
): readonly MetadataEntry[] {
  return metadata.map((entry) => {
    const values = structuredClone(entry.values) as Record<string, JsonValue>;

    // Rewrite known field references only. The same text can also be a literal label or option.
    for (const key of SCALAR_FIELD_REFERENCES) {
      const value = values[key];
      if (typeof value === "string" && names.has(value)) {
        values[key] = names.get(value)!;
      }
    }

    const badges = values[METADATA_FIELD_KEYS.badgeFields];
    if (Array.isArray(badges)) {
      values[METADATA_FIELD_KEYS.badgeFields] = badges.map((value) =>
        typeof value === "string" ? (names.get(value) ?? value) : value,
      );
    }

    return { name: entry.name, values };
  });
}

/** Reads an exact binding from detached JSON data. */
export function getGalleryPath(target: unknown, path: JsonPath): JsonValue | undefined {
  return readPath(target, path).value;
}
