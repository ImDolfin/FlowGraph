import { FIELD_CONTROL, METADATA_FIELD_KEYS, METADATA_NAMES, type FieldSchema } from "../../contracts/index.js";
import type { BindingContext } from "../../model/index.js";
import { hasMetadata, isFieldEnabled, isFieldVisible, matchesMetadataRule, readInspectorPath } from "./metadata.js";
import type { FieldMetadataRules } from "./metadata-registry.js";
import { FIELD_LAYOUT_KIND, type SchemaFieldLayoutGroup, type SchemaFieldLayoutItem } from "./layout-types.js";

/** Availability of a field in its current authored and schema context. */
export interface FieldLayoutState {
  readonly field: FieldSchema;
  readonly binding: ReturnType<typeof readInspectorPath>;
  readonly visible: boolean;
  readonly enabled: boolean;
  readonly groupDisabled: boolean;
}

/** Evaluated fields and permitted toggle headers keyed by exact IDs. */
export interface FieldLayoutProjection {
  readonly fields: ReadonlyMap<string, FieldLayoutState>;
  readonly toggleHeaders: ReadonlyMap<string, string>;
}

/** Evaluates one field before applying restrictions from its containing groups. */
export function evaluateField(
  field: FieldSchema,
  fields: readonly FieldSchema[],
  context: BindingContext,
  fieldTarget: unknown,
  hints?: FieldMetadataRules,
): FieldLayoutState {
  const binding = readInspectorPath(fieldTarget, field.binding);
  return {
    field,
    binding,
    visible: isFieldVisible(field, fields, context, fieldTarget, hints),
    enabled: !binding.error && !hasMetadata(field, METADATA_NAMES.DisplayAsString) &&
      isFieldEnabled(field, fields, context, fieldTarget, hints),
    groupDisabled: false,
  };
}

/** Evaluates the authored visibility conditions declared on a group. */
export function matchesFieldGroup(group: SchemaFieldLayoutGroup, fields: readonly FieldSchema[], target: unknown): boolean {
  return group.visibilityMetadata.every((rule) => {
    const matches = matchesMetadataRule(rule, METADATA_FIELD_KEYS.condition, fields, target);
    return rule.name === METADATA_NAMES.ShowIfGroup ? matches : !matches;
  });
}

/** Applies layout group conditions and toggle restrictions using only schema and authored data. */
export function projectFieldLayout(
  layout: readonly SchemaFieldLayoutItem[],
  fields: readonly FieldSchema[],
  context: BindingContext,
  fieldTarget: unknown = context.target,
  hints?: FieldMetadataRules,
): FieldLayoutProjection {
  const evaluated = new Map(fields.map((field) => [field.id, evaluateField(field, fields, context, fieldTarget, hints)]));
  const projected = new Map<string, FieldLayoutState>();
  const toggleHeaders = new Map<string, string>();

  const visible = (item: SchemaFieldLayoutItem): boolean => {
    if (item.kind === FIELD_LAYOUT_KIND.field) {
      return evaluated.get(item.field.id)?.visible === true;
    }

    return matchesFieldGroup(item, fields, fieldTarget) && item.items.some(visible);
  };

  const visit = (item: SchemaFieldLayoutItem, hidden: boolean, disabled: boolean): void => {
    if (item.kind === FIELD_LAYOUT_KIND.field) {
      const state = evaluated.get(item.field.id);
      if (state) {
        projected.set(item.field.id, { ...state, visible: state.visible && !hidden, groupDisabled: disabled });
      }

      return;
    }

    const groupHidden = hidden || !visible(item);
    const toggle = item.kind === FIELD_LAYOUT_KIND.toggle ? evaluated.get(item.toggleMember) : undefined;
    const controller = toggle?.field.control === FIELD_CONTROL.boolean ? toggle : undefined;
    if (controller?.enabled && controller.visible && !groupHidden && !disabled) {
      toggleHeaders.set(item.groupId, controller.field.id);
    }

    const membersDisabled = disabled || (item.kind === FIELD_LAYOUT_KIND.toggle && toggle?.binding.value !== true);
    for (const child of item.items) {
      const isController = child.kind === FIELD_LAYOUT_KIND.field && child.field.id === controller?.field.id;
      visit(child, groupHidden, isController ? disabled : membersDisabled);
    }
  };

  for (const item of layout) {
    visit(item, false, false);
  }

  return { fields: projected, toggleHeaders };
}
