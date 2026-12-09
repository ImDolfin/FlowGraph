import type { MetadataEntry as EditorMetadata } from "../contracts/json.js";
import type { FieldSchema as EditorFieldSchema } from "../contracts/fields.js";
import { METADATA_FIELD_KEYS, METADATA_GROUP_PATH_SEPARATOR, METADATA_NAMES } from "../contracts/metadata.js";
import { getFirstMetadataEntry, getMetadataEntries } from "./metadata.js";
import { FIELD_LAYOUT_KIND, type GroupKind, type GroupDefinition } from "./layout-types.js";
import { readNonNegativeNumber, readFiniteNumber, normalizeTitleAlignment } from "./layout-values.js";

/** Merges metadata group declarations while retaining schema order. */
export function collectGroupDefinitions(fields: readonly EditorFieldSchema[]): Map<string, GroupDefinition> {
  const definitions = new Map<string, GroupDefinition>();
  for (const field of fields) {
    for (const definition of getFieldGroupDefinitions(field)) {
      // Multiple fields can describe the same group. Merge their hints into the same path entry.
      const current = definitions.get(definition.groupId);
      definitions.set(definition.groupId, current ? mergeGroupDefinitions(current, definition) : definition);
    }
  }

  return definitions;
}

/** Projects one field's metadata into normalized group declarations. */
export function getFieldGroupDefinitions(field: EditorFieldSchema): GroupDefinition[] {
  const definitions: GroupDefinition[] = [];

  appendTabDefinitions(definitions, field);

  appendContainerGroupDefinitions(definitions, field);

  appendTitledGroupDefinitions(definitions, field);

  const vertical = getFirstMetadataEntry(field, METADATA_NAMES.VerticalGroup);
  if (vertical) {
    definitions.push(createGroupDefinition(FIELD_LAYOUT_KIND.vertical, vertical, {}));
  }

  for (const metadata of [
    ...getMetadataEntries(field, METADATA_NAMES.HideIfGroup),
    ...getMetadataEntries(field, METADATA_NAMES.ShowIfGroup),
  ]) {
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.conditional, metadata, {
        visibilityMetadata: [metadata],
      }),
    );
  }

  // Use the plain group name only when there is no specialized layout metadata.
  if (definitions.length === 0 && field.group?.trim()) {
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.box, { name: "Field", values: { groupId: field.group.trim() } }, {}),
    );
  }

  return definitions;
}

function createGroupDefinition(kind: GroupKind, metadata: EditorMetadata, overrides: Partial<GroupDefinition>): GroupDefinition {
  return {
    kind,
    groupId: String(metadata.values.groupId ?? "").trim(),
    showLabel: true,
    centerLabel: false,
    expanded: true,
    order: null,
    visibilityMetadata: [],
    ...overrides,
  };
}

function mergeGroupDefinitions(current: GroupDefinition, next: GroupDefinition): GroupDefinition {
  // A conditional declaration can add visibility rules without claiming the group's visual style.
  const visual = current.kind === FIELD_LAYOUT_KIND.conditional && next.kind !== FIELD_LAYOUT_KIND.conditional ? next : current;

  return {
    ...visual,
    gap: visual.gap || current.gap || next.gap,
    hideSingleTab: visual.hideSingleTab || current.hideSingleTab || next.hideSingleTab,
    paddingless: visual.paddingless || current.paddingless || next.paddingless,
    textColor: visual.textColor || current.textColor || next.textColor,
    title: visual.title || current.title || next.title,
    toggleMember: visual.toggleMember || current.toggleMember || next.toggleMember,
    useFixedHeight: visual.useFixedHeight || current.useFixedHeight || next.useFixedHeight,
    visibilityMetadata: mergeVisibilityMetadata(current.visibilityMetadata, next.visibilityMetadata),
  };
}

function mergeVisibilityMetadata(left: EditorMetadata[], right: EditorMetadata[]): EditorMetadata[] {
  const merged = [...left];
  // Repeated declarations share a rule when both its name and serialized arguments match.
  for (const metadata of right) {
    if (
      !merged.some(
        (candidate) => candidate.name === metadata.name && JSON.stringify(candidate.values) === JSON.stringify(metadata.values),
      )
    ) {
      merged.push(metadata);
    }
  }

  return merged;
}

function appendTabDefinitions(definitions: GroupDefinition[], field: EditorFieldSchema): void {
  for (const tabs of getMetadataEntries(field, METADATA_NAMES.TabGroup)) {
    const groupId = String(tabs.values.groupId ?? "").trim();
    const tabName = String(tabs.values.tabName ?? "").trim();
    if (!groupId || !tabName) {
      continue;
    }

    // The tab strip owns shared settings. Each named page is a child path for placing its fields.
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.tabs, tabs, {
        order: readFiniteNumber(tabs.values.order),
        useFixedHeight: tabs.values.useFixedHeight === true,
        hideSingleTab: tabs.values.hideTabGroupIfTabGroupOnlyHasOneTab === true,
        paddingless: tabs.values.paddingless === true,
      }),
    );
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.tab, tabs, {
        groupId: `${groupId}${METADATA_GROUP_PATH_SEPARATOR}${tabName}`,
        order: null,
        tabName,
        textColor: String(tabs.values.textColor ?? "").trim(),
      }),
    );
  }
}

function appendContainerGroupDefinitions(definitions: GroupDefinition[], field: EditorFieldSchema): void {
  const box = getFirstMetadataEntry(field, METADATA_NAMES.BoxGroup);
  if (box) {
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.box, box, {
        showLabel: box.values.showLabel !== false,
        centerLabel: box.values.centerLabel === true,
      }),
    );
  }

  const foldout = getFirstMetadataEntry(field, METADATA_NAMES.FoldoutGroup);
  if (foldout) {
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.foldout, foldout, {
        expanded: foldout.values.expanded !== false,
      }),
    );
  }

  const horizontal = getFirstMetadataEntry(field, METADATA_NAMES.HorizontalGroup);
  if (horizontal) {
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.horizontal, horizontal, {
        gap: readNonNegativeNumber(horizontal.values.gap),
        title: String(horizontal.values.title ?? "").trim(),
      }),
    );
  }
}

function appendTitledGroupDefinitions(definitions: GroupDefinition[], field: EditorFieldSchema): void {
  const title = getFirstMetadataEntry(field, METADATA_NAMES.TitleGroup);
  if (title) {
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.title, title, {
        subtitle: String(title.values.subtitle ?? "").trim(),
        alignment: normalizeTitleAlignment(title.values.titleAlignment),
        horizontalLine: title.values.horizontalLine !== false,
        boldTitle: title.values.boldTitle !== false,
        indent: title.values.indent !== false,
      }),
    );
  }

  const toggle = getFirstMetadataEntry(field, METADATA_NAMES.ToggleGroup);
  if (toggle) {
    definitions.push(
      createGroupDefinition(FIELD_LAYOUT_KIND.toggle, toggle, {
        title: String(toggle.values.title ?? "").trim(),
        toggleMember: String(toggle.values[METADATA_FIELD_KEYS.toggleMember] ?? "").trim(),
      }),
    );
  }
}
