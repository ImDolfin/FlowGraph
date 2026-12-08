import { getFirstMetadataEntry, getMetadataEntries } from "./metadata.js";
import type { FieldSchema as EditorFieldSchema } from "../contracts/fields.js";
import type { MetadataEntry as EditorMetadata } from "../contracts/json.js";
import { defaultMetadataHints, type MetadataHintRegistry } from "./metadata-registry.js";

export interface SchemaFieldLayoutField {
  field: EditorFieldSchema;
  horizontalLayout?: SchemaFieldHorizontalLayout;
  kind: "field";
}

export interface SchemaFieldHorizontalLayout {
  marginLeft: number;
  marginRight: number;
  width: number;
}

interface SchemaFieldLayoutGroupBase {
  groupId: string;
  horizontalLayout?: SchemaFieldHorizontalLayout;
  items: SchemaFieldLayoutItem[];
  label: string;
  order: number | null;
  visibilityMetadata: EditorMetadata[];
}

export interface SchemaFieldLayoutBox extends SchemaFieldLayoutGroupBase {
  centerLabel: boolean;
  kind: "box";
  showLabel: boolean;
}

export interface SchemaFieldLayoutConditional extends SchemaFieldLayoutGroupBase {
  kind: "conditional";
}

export interface SchemaFieldLayoutFoldout extends SchemaFieldLayoutGroupBase {
  expanded: boolean;
  kind: "foldout";
}

export interface SchemaFieldLayoutHorizontal extends SchemaFieldLayoutGroupBase {
  gap: number;
  kind: "horizontal";
  title: string;
}

export interface SchemaFieldLayoutTitle extends SchemaFieldLayoutGroupBase {
  alignment: "left" | "center" | "right";
  boldTitle: boolean;
  horizontalLine: boolean;
  indent: boolean;
  kind: "title";
  subtitle: string;
}

export interface SchemaFieldLayoutTab extends SchemaFieldLayoutGroupBase {
  kind: "tab";
  textColor: string;
}

export interface SchemaFieldLayoutTabs extends SchemaFieldLayoutGroupBase {
  hideSingleTab: boolean;
  kind: "tabs";
  paddingless: boolean;
  useFixedHeight: boolean;
}

export interface SchemaFieldLayoutToggle extends SchemaFieldLayoutGroupBase {
  kind: "toggle";
  title: string;
  toggleMember: string;
}

export interface SchemaFieldLayoutVertical extends SchemaFieldLayoutGroupBase {
  kind: "vertical";
}

export type SchemaFieldLayoutGroup =
  | SchemaFieldLayoutBox
  | SchemaFieldLayoutConditional
  | SchemaFieldLayoutFoldout
  | SchemaFieldLayoutHorizontal
  | SchemaFieldLayoutTab
  | SchemaFieldLayoutTabs
  | SchemaFieldLayoutTitle
  | SchemaFieldLayoutToggle
  | SchemaFieldLayoutVertical;
export type SchemaFieldLayoutItem = SchemaFieldLayoutField | SchemaFieldLayoutGroup;

type GroupKind = SchemaFieldLayoutGroup["kind"];

interface GroupDefinition {
  alignment?: "left" | "center" | "right";
  boldTitle?: boolean;
  centerLabel: boolean;
  expanded: boolean;
  gap?: number;
  groupId: string;
  horizontalLine?: boolean;
  indent?: boolean;
  kind: GroupKind;
  order: number | null;
  paddingless?: boolean;
  showLabel: boolean;
  subtitle?: string;
  tabName?: string;
  textColor?: string;
  title?: string;
  toggleMember?: string;
  useFixedHeight?: boolean;
  hideSingleTab?: boolean;
  visibilityMetadata: EditorMetadata[];
}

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
  const definitions = collectGroupDefinitions(fields);

  for (const field of fields) {
    appendLayoutField(root, definitions, field);
  }

  sortLayoutItems(root);

  return root;
}

function collectGroupDefinitions(fields: readonly EditorFieldSchema[]): Map<string, GroupDefinition> {
  const definitions = new Map<string, GroupDefinition>();
  for (const field of fields) {
    for (const definition of getFieldGroupDefinitions(field)) {
      const current = definitions.get(definition.groupId);
      definitions.set(definition.groupId, current ? mergeGroupDefinitions(current, definition) : definition);
    }
  }

  return definitions;
}

function getFieldGroupDefinitions(field: EditorFieldSchema): GroupDefinition[] {
  const definitions: GroupDefinition[] = [];

  appendTabDefinitions(definitions, field);

  appendContainerGroupDefinitions(definitions, field);

  appendTitledGroupDefinitions(definitions, field);

  const vertical = getFirstMetadataEntry(field, "VerticalGroup");
  if (vertical) {
    definitions.push(createGroupDefinition("vertical", vertical, {}));
  }

  for (const metadata of [...getMetadataEntries(field, "HideIfGroup"), ...getMetadataEntries(field, "ShowIfGroup")]) {
    definitions.push(
      createGroupDefinition("conditional", metadata, {
        visibilityMetadata: [metadata],
      }),
    );
  }

  if (definitions.length === 0 && field.group?.trim()) {
    definitions.push(createGroupDefinition("box", { name: "Field", values: { groupId: field.group.trim() } }, {}));
  }

  return definitions;
}

function createGroupDefinition(
  kind: GroupKind,
  metadata: EditorMetadata,
  overrides: Partial<GroupDefinition>,
): GroupDefinition {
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
  const visual = current.kind === "conditional" && next.kind !== "conditional" ? next : current;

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
  for (const metadata of right) {
    if (
      !merged.some(
        (candidate) =>
          candidate.name === metadata.name && JSON.stringify(candidate.values) === JSON.stringify(metadata.values),
      )
    ) {
      merged.push(metadata);
    }
  }

  return merged;
}

function createLayoutGroup(definition: GroupDefinition, label: string): SchemaFieldLayoutGroup {
  const common = {
    groupId: definition.groupId,
    label,
    items: [],
    order: definition.order,
    visibilityMetadata: definition.visibilityMetadata,
  };

  const visual = createVisualLayoutGroup(definition, common);
  if (visual) {
    return visual;
  }

  if (definition.kind === "tab") {
    return {
      ...common,
      kind: "tab",
      label: definition.tabName ?? label,
      textColor: definition.textColor ?? "",
    };
  }

  if (definition.kind === "conditional") {
    return { ...common, kind: "conditional" };
  }

  if (definition.kind === "toggle") {
    return {
      ...common,
      kind: "toggle",
      title: definition.title ?? "",
      toggleMember: definition.toggleMember ?? "",
    };
  }

  if (definition.kind === "vertical") {
    return { ...common, kind: "vertical" };
  }

  return {
    ...common,
    kind: "box",
    showLabel: definition.showLabel,
    centerLabel: definition.centerLabel,
  };
}

function getHorizontalLayout(field: EditorFieldSchema, groupId: string): SchemaFieldHorizontalLayout {
  const metadata = getMetadataEntries(field, "HorizontalGroup").find(
    (entry) => String(entry.values.groupId ?? "").trim() === groupId,
  );

  return {
    width: readNonNegativeNumber(metadata?.values.width),
    marginLeft: readNonNegativeNumber(metadata?.values.marginLeft),
    marginRight: readNonNegativeNumber(metadata?.values.marginRight),
  };
}

function readNonNegativeNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function readFiniteNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortLayoutItems(items: SchemaFieldLayoutItem[]): void {
  for (const item of items) {
    if (item.kind !== "field") {
      sortLayoutItems(item.items);
    }
  }

  items.sort((left, right) => getLayoutOrder(left) - getLayoutOrder(right));
}

function getLayoutOrder(item: SchemaFieldLayoutItem): number {
  if (item.kind === "field") {
    return item.field.order ?? Number(getFirstMetadataEntry(item.field, "PropertyOrder")?.values.order ?? 0);
  }

  // Explicit group order wins; otherwise anchor a group to the earliest ordered descendant without changing schema field order.
  if (item.order !== null) {
    return item.order;
  }

  return item.items.length > 0 ? Math.min(...item.items.map(getLayoutOrder)) : 0;
}

function normalizeTitleAlignment(value: unknown): "left" | "center" | "right" {
  switch (String(value ?? "").toLowerCase()) {
    case "centered":
    case "center":
      return "center";
    case "right":
      return "right";
    default:
      return "left";
  }
}

function getPathDepth(groupId: string): number {
  return groupId.length === 0 ? 0 : groupId.split("/").filter(Boolean).length;
}

function appendLayoutField(
  root: SchemaFieldLayoutItem[],
  definitions: Map<string, GroupDefinition>,
  field: EditorFieldSchema,
): void {
  const fieldDefinitions = getFieldGroupDefinitions(field);
  const membership = fieldDefinitions.sort(
    (left, right) => getPathDepth(right.groupId) - getPathDepth(left.groupId),
  )[0];
  if (!membership) {
    root.push({ kind: "field", field });
    return;
  }

  const segments = groupPathSegments(membership.groupId);
  let items = root;
  let parentGroup: SchemaFieldLayoutGroup | null = null;

  for (const [index, segment] of segments.entries()) {
    const groupId = segments.slice(0, index + 1).join("/");
    const definition = definitions.get(groupId) ?? createAncestorDefinition(membership, groupId, segment);

    let group = items.find((item): item is SchemaFieldLayoutGroup => item.kind !== "field" && item.groupId === groupId);
    if (!group) {
      group = createLayoutGroup(definition, segment);
      if (parentGroup?.kind === "horizontal") {
        group.horizontalLayout = getHorizontalLayout(field, parentGroup.groupId);
      }

      items.push(group);
    }

    parentGroup = group;
    items = group.items;
  }

  const fieldItem: SchemaFieldLayoutField = { kind: "field", field };

  if (parentGroup?.kind === "horizontal") {
    fieldItem.horizontalLayout = getHorizontalLayout(field, parentGroup.groupId);
  }

  items.push(fieldItem);
}

function createAncestorDefinition(membership: GroupDefinition, groupId: string, segment: string): GroupDefinition {
  // A missing tab ancestor acts as a layout container.
  return {
    ...membership,
    groupId,
    kind: membership.kind === "tab" ? "vertical" : membership.kind,
    centerLabel: false,
    showLabel: segment.length > 0,
    visibilityMetadata: [],
  };
}

function appendTabDefinitions(definitions: GroupDefinition[], field: EditorFieldSchema): void {
  for (const tabs of getMetadataEntries(field, "TabGroup")) {
    const groupId = String(tabs.values.groupId ?? "").trim();
    const tabName = String(tabs.values.tabName ?? "").trim();
    if (!groupId || !tabName) {
      continue;
    }

    definitions.push(
      createGroupDefinition("tabs", tabs, {
        order: readFiniteNumber(tabs.values.order),
        useFixedHeight: tabs.values.useFixedHeight === true,
        hideSingleTab: tabs.values.hideTabGroupIfTabGroupOnlyHasOneTab === true,
        paddingless: tabs.values.paddingless === true,
      }),
    );
    definitions.push(
      createGroupDefinition("tab", tabs, {
        groupId: `${groupId}/${tabName}`,
        order: null,
        tabName,
        textColor: String(tabs.values.textColor ?? "").trim(),
      }),
    );
  }
}

function appendContainerGroupDefinitions(definitions: GroupDefinition[], field: EditorFieldSchema): void {
  const box = getFirstMetadataEntry(field, "BoxGroup");
  if (box) {
    definitions.push(
      createGroupDefinition("box", box, {
        showLabel: box.values.showLabel !== false,
        centerLabel: box.values.centerLabel === true,
      }),
    );
  }

  const foldout = getFirstMetadataEntry(field, "FoldoutGroup");
  if (foldout) {
    definitions.push(
      createGroupDefinition("foldout", foldout, {
        expanded: foldout.values.expanded !== false,
      }),
    );
  }

  const horizontal = getFirstMetadataEntry(field, "HorizontalGroup");
  if (horizontal) {
    definitions.push(
      createGroupDefinition("horizontal", horizontal, {
        gap: readNonNegativeNumber(horizontal.values.gap),
        title: String(horizontal.values.title ?? "").trim(),
      }),
    );
  }
}

function appendTitledGroupDefinitions(definitions: GroupDefinition[], field: EditorFieldSchema): void {
  const title = getFirstMetadataEntry(field, "TitleGroup");
  if (title) {
    definitions.push(
      createGroupDefinition("title", title, {
        subtitle: String(title.values.subtitle ?? "").trim(),
        alignment: normalizeTitleAlignment(title.values.titleAlignment),
        horizontalLine: title.values.horizontalLine !== false,
        boldTitle: title.values.boldTitle !== false,
        indent: title.values.indent !== false,
      }),
    );
  }

  const toggle = getFirstMetadataEntry(field, "ToggleGroup");
  if (toggle) {
    definitions.push(
      createGroupDefinition("toggle", toggle, {
        title: String(toggle.values.title ?? "").trim(),
        toggleMember: String(toggle.values.toggleMember ?? "").trim(),
      }),
    );
  }
}

function createVisualLayoutGroup(
  definition: GroupDefinition,
  common: Omit<SchemaFieldLayoutGroupBase, "kind">,
): SchemaFieldLayoutGroup | undefined {
  if (definition.kind === "foldout") {
    return { ...common, kind: "foldout", expanded: definition.expanded };
  }

  if (definition.kind === "title") {
    return {
      ...common,
      kind: "title",
      subtitle: definition.subtitle ?? "",
      alignment: definition.alignment ?? "left",
      horizontalLine: definition.horizontalLine !== false,
      boldTitle: definition.boldTitle !== false,
      indent: definition.indent !== false,
    };
  }

  if (definition.kind === "horizontal") {
    return {
      ...common,
      kind: "horizontal",
      gap: definition.gap ?? 0,
      title: definition.title ?? "",
    };
  }

  if (definition.kind === "tabs") {
    return {
      ...common,
      kind: "tabs",
      useFixedHeight: definition.useFixedHeight === true,
      hideSingleTab: definition.hideSingleTab === true,
      paddingless: definition.paddingless === true,
    };
  }

  return undefined;
}

function groupPathSegments(groupId: string): string[] {
  return groupId.length > 0
    ? groupId
        .split("/")
        .map((segment) => segment.trim())
        .filter(Boolean)
    : [""];
}
