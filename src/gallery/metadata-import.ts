import { BINDING_SOURCE, type ValueBinding } from "../contracts/bindings.js";
import { AUTHORED_PROPERTY, ELEMENT_KIND } from "../contracts/document.js";
import { FIELD_PROPERTY, OPTION_SOURCE_KIND, type FieldSchema } from "../contracts/fields.js";
import type { JsonPath, JsonValue, MetadataEntry } from "../contracts/json.js";
import { METADATA_GROUP_PATH_SEPARATOR, METADATA_NAMES } from "../contracts/metadata.js";
import type { ElementSchema } from "../contracts/schema.js";
import { getContextEntity } from "./context.js";
import {
  GALLERY_SCHEMA_MEMBER,
  INITIAL_DUPLICATE_SUFFIX,
  createGalleryFieldDraft,
  getGalleryPath,
  getUniqueGalleryFieldName,
  remapGalleryMetadata,
} from "./model.js";
import type { GalleryContext, GalleryPreset } from "./types.js";

const OPTION_OPERATION_MEMBER = "operation";
const METADATA_GROUP_ID_MEMBER = "groupId";

/** Detached field settings and mutable metadata being edited in the gallery. */
export type EditableGalleryField = { base: FieldSchema; metadata: MetadataEntry[] };

/** Merges a matching example into the current draft and returns its first imported field. */
export function combineGalleryPreset(
  preset: GalleryPreset,
  destination: GalleryContext,
  fields: EditableGalleryField[],
  metadata: MetadataEntry[],
  changeValue: (field: FieldSchema, value: JsonValue) => void,
): { selected: string | null } | undefined {
  const context = preset.contexts.find((item) => item.id === destination.id)!;
  const targetId = context.target.kind === ELEMENT_KIND.document ? "" : context.target.id;
  const target =
    context.target.kind === ELEMENT_KIND.node
      ? context.schema.nodes.find((item) => item.type === context.document.nodes.find((node) => node.id === targetId)?.type)
      : context.target.kind === ELEMENT_KIND.connection
        ? context.schema.connections.find(
            (item) => item.type === context.document.connections.find((edge) => edge.id === targetId)?.type,
          )
        : context.schema.blocks.find((item) => item.type === findBlockType(context));
  if (!target) {
    return;
  }

  const incoming = target.fields.map(
    (field) =>
      createGalleryFieldDraft(field, context.baseFields?.find((base) => base.id === field.id) ?? field) as EditableGalleryField,
  );
  // Save the old paths before assigning new ones. Operation requests still refer to the old paths.
  const bindings = new Map(incoming.map((field) => [field, structuredClone(field.base.binding)]));
  const names = new Map<string, string>();

  // Claim all destination names first. A field may reference another field farther down the import.
  for (const field of incoming) {
    const id = getUniqueGalleryFieldName(field.base.id, fields);
    names.set(field.base.id, id);
    Reflect.set(field.base, FIELD_PROPERTY.id, id);
    Reflect.set(field.base, FIELD_PROPERTY.binding, [AUTHORED_PROPERTY.values, id]);
    fields.push(field);
  }

  const remapGroup = groupRemapper(fields, incoming);
  for (const field of incoming) {
    importField(field, incoming, bindings, names, remapGroup, target, context, changeValue);
  }

  mergeOperations(destination, context);
  // The destination keeps its graph display settings when another example is added.
  metadata.push(
    ...remapGalleryMetadata(target.metadata ?? [], names).filter((entry) => entry.name !== METADATA_NAMES.GraphDisplay),
  );
  return { selected: incoming[0]?.base.id ?? null };
}

function groupRemapper(
  fields: readonly EditableGalleryField[],
  incoming: readonly EditableGalleryField[],
): (path: string) => string {
  // Existing roots can appear in the base group or in an attribute that supplies a group ID.
  const groups = new Map<string, string>(),
    occupied = new Set(
      fields
        .filter((field) => !incoming.includes(field))
        .flatMap((field) => [field.base.group ?? "", ...field.metadata.map((entry) => String(entry.values.groupId ?? ""))])
        .map((value) => value.split(METADATA_GROUP_PATH_SEPARATOR)[0])
        .filter(Boolean),
    );
  // Rename the root once per import and keep the nested group structure intact.
  const remapGroup = (path: string): string => {
    const [root, ...tail] = path.split(METADATA_GROUP_PATH_SEPARATOR);
    if (!root) {
      return path;
    }

    if (!groups.has(root)) {
      let name = root,
        suffix = INITIAL_DUPLICATE_SUFFIX;
      while (occupied.has(name)) {
        name = `${root} ${suffix++}`;
      }

      groups.set(root, name);
      occupied.add(name);
    }

    return [groups.get(root), ...tail].join(METADATA_GROUP_PATH_SEPARATOR);
  };

  return remapGroup;
}

function importField(
  field: EditableGalleryField,
  incoming: readonly EditableGalleryField[],
  bindings: ReadonlyMap<EditableGalleryField, JsonPath>,
  names: Map<string, string>,
  remapGroup: (path: string) => string,
  target: ElementSchema,
  context: GalleryContext,
  changeValue: (field: FieldSchema, value: JsonValue) => void,
): void {
  const oldId = [...names].find(([, value]) => value === field.base.id)![0];
  field.metadata = remapGalleryMetadata(field.metadata, names) as MetadataEntry[];
  if (field.base.options?.kind === OPTION_SOURCE_KIND.operation) {
    const options = structuredClone(field.base.options);
    Reflect.set(options, OPTION_OPERATION_MEMBER, {
      ...options.operation,
      request: remapRequest(options.operation.request, incoming, bindings),
    });
    Reflect.set(field.base, FIELD_PROPERTY.options, options);
  }

  if (field.base.group) {
    Reflect.set(field.base, FIELD_PROPERTY.group, remapGroup(field.base.group));
  }

  for (const entry of field.metadata) {
    if (typeof entry.values.groupId === "string") {
      Reflect.set(entry.values, METADATA_GROUP_ID_MEMBER, remapGroup(entry.values.groupId));
    }
  }

  if (field.base.dependsOn) {
    Reflect.set(
      field.base,
      FIELD_PROPERTY.dependsOn,
      field.base.dependsOn.map((id) => names.get(id) ?? id),
    );
  }

  // Read the example value using the original schema. The imported draft already points at its new location.
  const source = target.fields.find((source) => source.id === oldId)!;
  const entity = getContextEntity(context);
  changeValue(field.base, getGalleryPath(entity, source.binding) ?? null);
}

function mergeOperations(destination: GalleryContext, context: GalleryContext): void {
  // A shared ID can reuse an identical declaration. Different declarations would give existing fields new behavior.
  const operations = new Map(destination.schema.operations.map((operation) => [operation.id, operation]));
  for (const operation of context.schema.operations) {
    const previous = operations.get(operation.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(operation)) {
      throw new Error(`Operation '${operation.id}' has a conflicting declaration.`);
    }

    operations.set(operation.id, operation);
  }

  Reflect.set(destination.schema, GALLERY_SCHEMA_MEMBER.operations, [...operations.values()]);
}

function findBlockType(context: GalleryContext): string | undefined {
  return (getContextEntity(context) as { type?: string } | undefined)?.type;
}

function remapRequest(
  binding: ValueBinding,
  fields: readonly EditableGalleryField[],
  original: ReadonlyMap<EditableGalleryField, JsonPath>,
): ValueBinding {
  // Rewrite only target references, descending through request containers to reach nested references.
  if (binding.source === BINDING_SOURCE.literal) {
    return structuredClone(binding);
  }

  if (binding.source === BINDING_SOURCE.object) {
    return {
      source: BINDING_SOURCE.object,
      properties: Object.fromEntries(
        Object.entries(binding.properties).map(([key, value]) => [key, remapRequest(value, fields, original)]),
      ),
    };
  }

  if (binding.source === BINDING_SOURCE.array) {
    return { source: BINDING_SOURCE.array, items: binding.items.map((value) => remapRequest(value, fields, original)) };
  }

  if (binding.source !== BINDING_SOURCE.target) {
    return structuredClone(binding);
  }

  return remapTargetRequest(binding, fields, original);
}

function remapTargetRequest(
  binding: Extract<ValueBinding, { path: JsonPath }>,
  fields: readonly EditableGalleryField[],
  original: ReadonlyMap<EditableGalleryField, JsonPath>,
): ValueBinding {
  const equal = (a: JsonPath, b: JsonPath): boolean => a.length === b.length && a.every((value, index) => value === b[index]);
  // Replace a moved field's path prefix and preserve the suffix that selects data inside the field.
  for (const field of fields) {
    const path = original.get(field)!;
    if (binding.path.length >= path.length && equal(binding.path.slice(0, path.length), path)) {
      return { source: BINDING_SOURCE.target, path: [...field.base.binding, ...binding.path.slice(path.length)] };
    }
  }

  // A reference to the old parent has no single new path. Rebuild its direct children under their original keys.
  const children = fields.filter((field) => {
    const path = original.get(field)!;
    return path.length === binding.path.length + 1 && equal(path.slice(0, -1), binding.path);
  });
  if (children.length) {
    return {
      source: BINDING_SOURCE.object,
      properties: Object.fromEntries(
        children.map((field) => [
          String(original.get(field)!.at(-1)),
          { source: BINDING_SOURCE.target, path: field.base.binding },
        ]),
      ),
    };
  }

  return structuredClone(binding);
}
