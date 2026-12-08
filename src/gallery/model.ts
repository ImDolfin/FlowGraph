import type { FieldSchema } from "../contracts/fields.js";
import type { JsonPath, JsonValue, MetadataEntry } from "../contracts/json.js";
import type { GalleryAttribute } from "./types.js";
import { readPath, writePath } from "../bindings/json-path.js";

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
  const field = { ...structuredClone(draft.base), metadata: structuredClone(draft.metadata) };

  const ordered = draft.metadata
    .map((entry, index) => ({ entry, index, definition: definitions.find((item) => item.name === entry.name) }))
    .sort((a, b) => (a.definition?.priority ?? 0) - (b.definition?.priority ?? 0) || a.index - b.index);

  for (const { entry, definition } of ordered) {
    for (const effect of definition?.effects ?? []) {
      const value = effect.parameter ? entry.values[effect.parameter] : effect.value;
      if (value === null && effect.path[0] === "value") {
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
    suffix = 2;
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

    for (const key of ["fieldName", "condition", "toggleMember", "dataField", "titleField", "subtitleField"]) {
      const value = values[key];
      if (typeof value === "string" && names.has(value)) {
        values[key] = names.get(value)!;
      }
    }

    if (Array.isArray(values.badgeFields)) {
      values.badgeFields = values.badgeFields.map((value) =>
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
