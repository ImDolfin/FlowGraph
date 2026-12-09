import type { FieldSchema as EditorFieldSchema } from "../contracts/fields.js";
import { METADATA_GROUP_PATH_SEPARATOR, METADATA_NAMES } from "../contracts/metadata.js";
import { getFirstMetadataEntry } from "./metadata.js";
import { defaultMetadataHints, type MetadataHintRegistry } from "./metadata-registry.js";
import {
  FIELD_LAYOUT_KIND,
  type SchemaFieldLayoutField,
  type SchemaFieldLayoutGroup,
  type SchemaFieldLayoutItem,
  type GroupDefinition,
} from "./layout-types.js";
import { collectGroupDefinitions, getFieldGroupDefinitions } from "./layout-definitions.js";
import { createLayoutGroup } from "./layout-group-factory.js";
import { getHorizontalLayout } from "./layout-values.js";
export { FIELD_LAYOUT_KIND } from "./layout-types.js";
export type { SchemaFieldLayoutField } from "./layout-types.js";
export type { SchemaFieldHorizontalLayout } from "./layout-types.js";
export type { SchemaFieldLayoutBox } from "./layout-types.js";
export type { SchemaFieldLayoutConditional } from "./layout-types.js";
export type { SchemaFieldLayoutFoldout } from "./layout-types.js";
export type { SchemaFieldLayoutHorizontal } from "./layout-types.js";
export type { SchemaFieldLayoutTitle } from "./layout-types.js";
export type { SchemaFieldLayoutTab } from "./layout-types.js";
export type { SchemaFieldLayoutTabs } from "./layout-types.js";
export type { SchemaFieldLayoutToggle } from "./layout-types.js";
export type { SchemaFieldLayoutVertical } from "./layout-types.js";
export type { SchemaFieldLayoutGroup } from "./layout-types.js";
export type { SchemaFieldLayoutItem } from "./layout-types.js";

/**
 * Builds nested inspector groups from schema paths, placing each field in its deepest declared group and sorting by
 * metadata order.
 */
export function buildSchemaFieldLayout(
  fields: readonly EditorFieldSchema[],
  hints: MetadataHintRegistry = defaultMetadataHints,
): SchemaFieldLayoutItem[] {
  fields = fields.map((field) => hints.layout(field));
  const root: SchemaFieldLayoutItem[] = [];
  // Collect definitions first so a field can use an ancestor declared by a later field.
  const definitions = collectGroupDefinitions(fields);

  for (const field of fields) {
    appendLayoutField(root, definitions, field);
  }

  sortLayoutItems(root);

  return root;
}

function sortLayoutItems(items: SchemaFieldLayoutItem[]): void {
  for (const item of items) {
    if (item.kind !== FIELD_LAYOUT_KIND.field) {
      sortLayoutItems(item.items);
    }
  }

  items.sort((left, right) => getLayoutOrder(left) - getLayoutOrder(right));
}

function getLayoutOrder(item: SchemaFieldLayoutItem): number {
  if (item.kind === FIELD_LAYOUT_KIND.field) {
    return item.field.order ?? Number(getFirstMetadataEntry(item.field, METADATA_NAMES.PropertyOrder)?.values.order ?? 0);
  }

  // Without an explicit order, the earliest descendant determines where the whole group sits among its siblings.
  if (item.order !== null) {
    return item.order;
  }

  return item.items.length > 0 ? Math.min(...item.items.map(getLayoutOrder)) : 0;
}

function getPathDepth(groupId: string): number {
  return groupId.length === 0 ? 0 : groupId.split(METADATA_GROUP_PATH_SEPARATOR).filter(Boolean).length;
}

function appendLayoutField(
  root: SchemaFieldLayoutItem[],
  definitions: Map<string, GroupDefinition>,
  field: EditorFieldSchema,
): void {
  const fieldDefinitions = getFieldGroupDefinitions(field);
  // The deepest declaration places the field once. Its path supplies the ancestor groups.
  const membership = fieldDefinitions.sort((left, right) => getPathDepth(right.groupId) - getPathDepth(left.groupId))[0];
  if (!membership) {
    root.push({ kind: FIELD_LAYOUT_KIND.field, field });
    return;
  }

  const segments = groupPathSegments(membership.groupId);
  let items = root;
  let parentGroup: SchemaFieldLayoutGroup | null = null;

  for (const [index, segment] of segments.entries()) {
    // Use the full path prefix so two branches can have groups with the same leaf name.
    const groupId = segments.slice(0, index + 1).join(METADATA_GROUP_PATH_SEPARATOR);
    const definition = definitions.get(groupId) ?? createAncestorDefinition(membership, groupId, segment);

    let group = items.find(
      (item): item is SchemaFieldLayoutGroup => item.kind !== FIELD_LAYOUT_KIND.field && item.groupId === groupId,
    );
    if (!group) {
      group = createLayoutGroup(definition, segment);
      if (parentGroup?.kind === FIELD_LAYOUT_KIND.horizontal) {
        // The parent sizes this subgroup as one row item, using the field that first creates it.
        group.horizontalLayout = getHorizontalLayout(field, parentGroup.groupId);
      }

      items.push(group);
    }

    parentGroup = group;
    items = group.items;
  }

  const fieldItem: SchemaFieldLayoutField = { kind: FIELD_LAYOUT_KIND.field, field };

  if (parentGroup?.kind === FIELD_LAYOUT_KIND.horizontal) {
    fieldItem.horizontalLayout = getHorizontalLayout(field, parentGroup.groupId);
  }

  items.push(fieldItem);
}

function createAncestorDefinition(membership: GroupDefinition, groupId: string, segment: string): GroupDefinition {
  // A tab page must be declared explicitly; infer its undeclared ancestor as a vertical group.
  return {
    ...membership,
    groupId,
    kind: membership.kind === FIELD_LAYOUT_KIND.tab ? FIELD_LAYOUT_KIND.vertical : membership.kind,
    centerLabel: false,
    showLabel: segment.length > 0,
    visibilityMetadata: [],
  };
}

function groupPathSegments(groupId: string): string[] {
  return groupId.length > 0
    ? groupId
        .split(METADATA_GROUP_PATH_SEPARATOR)
        .map((segment) => segment.trim())
        .filter(Boolean)
    : [""];
}
