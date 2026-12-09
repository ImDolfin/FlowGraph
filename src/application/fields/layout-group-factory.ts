import { TEXT_ALIGNMENT } from "./layout-types.js";
import {
  FIELD_LAYOUT_KIND,
  type SchemaFieldLayoutGroupBase,
  type SchemaFieldLayoutGroup,
  type GroupDefinition,
} from "./layout-types.js";

/** Creates normalized presentation state for one declared field group. */
export function createLayoutGroup(definition: GroupDefinition, label: string): SchemaFieldLayoutGroup {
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

  if (definition.kind === FIELD_LAYOUT_KIND.tab) {
    return {
      ...common,
      kind: FIELD_LAYOUT_KIND.tab,
      label: definition.tabName ?? label,
      textColor: definition.textColor ?? "",
    };
  }

  if (definition.kind === FIELD_LAYOUT_KIND.conditional) {
    return { ...common, kind: FIELD_LAYOUT_KIND.conditional };
  }

  if (definition.kind === FIELD_LAYOUT_KIND.toggle) {
    return {
      ...common,
      kind: FIELD_LAYOUT_KIND.toggle,
      title: definition.title ?? "",
      toggleMember: definition.toggleMember ?? "",
    };
  }

  if (definition.kind === FIELD_LAYOUT_KIND.vertical) {
    return { ...common, kind: FIELD_LAYOUT_KIND.vertical };
  }

  return {
    ...common,
    kind: FIELD_LAYOUT_KIND.box,
    showLabel: definition.showLabel,
    centerLabel: definition.centerLabel,
  };
}

function createVisualLayoutGroup(
  definition: GroupDefinition,
  common: Omit<SchemaFieldLayoutGroupBase, "kind">,
): SchemaFieldLayoutGroup | undefined {
  if (definition.kind === FIELD_LAYOUT_KIND.foldout) {
    return { ...common, kind: FIELD_LAYOUT_KIND.foldout, expanded: definition.expanded };
  }

  if (definition.kind === FIELD_LAYOUT_KIND.title) {
    // Title decorations default to enabled. Tabs below opt in to their modifiers.
    return {
      ...common,
      kind: FIELD_LAYOUT_KIND.title,
      subtitle: definition.subtitle ?? "",
      alignment: definition.alignment ?? TEXT_ALIGNMENT.left,
      horizontalLine: definition.horizontalLine !== false,
      boldTitle: definition.boldTitle !== false,
      indent: definition.indent !== false,
    };
  }

  if (definition.kind === FIELD_LAYOUT_KIND.horizontal) {
    return {
      ...common,
      kind: FIELD_LAYOUT_KIND.horizontal,
      gap: definition.gap ?? 0,
      title: definition.title ?? "",
    };
  }

  if (definition.kind === FIELD_LAYOUT_KIND.tabs) {
    return {
      ...common,
      kind: FIELD_LAYOUT_KIND.tabs,
      useFixedHeight: definition.useFixedHeight === true,
      hideSingleTab: definition.hideSingleTab === true,
      paddingless: definition.paddingless === true,
    };
  }

  return undefined;
}
