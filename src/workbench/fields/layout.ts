import { HTML_TAG, PERCENT_PER_UNIT } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_GROUP_CLASS_PREFIX, FIELD_SELECTORS } from "./dom-hooks.js";
import { FIELD_LAYOUT_KIND, buildSchemaFieldLayout, type SchemaFieldLayoutItem } from "./layout-model.js";
import { type InspectorLayoutOptions, type LayoutContext, visible } from "./layout-context.js";
import { appendTabs } from "./layout-tabs.js";
import { configureGroup } from "./layout-groups.js";
export type { InspectorLayoutOptions } from "./layout-context.js";

const HORIZONTAL_FLEX = { automatic: "1 1 0", fixedBasis: "0 1 ", maximumFractionalWidth: 1 } as const;

const FIELD_TARGET_OPTION = "fieldTarget";

/** Arranges field controls in nested boxes, rows, toggles, foldouts and keyboard-accessible tabs. */
export function appendInspectorLayout(container: HTMLElement, options: InspectorLayoutOptions): void {
  const document = container.ownerDocument;
  // A supplied field owner takes precedence even when its value is undefined.
  const fieldTarget = Object.hasOwn(options, FIELD_TARGET_OPTION) ? options.fieldTarget : options.context.target;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "") => {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  };

  const context = { document, options, fieldTarget, element };

  appendLayout(context, container, options.layout ?? buildSchemaFieldLayout(options.fields, options.metadataHints));
}

/** Append Layout. */
function appendLayout(
  context: LayoutContext,
  parent: HTMLElement,
  items: readonly SchemaFieldLayoutItem[],
  disabled = false,
): void {
  for (const item of items) {
    if (item.kind === FIELD_LAYOUT_KIND.field) {
      appendLayoutField(context, parent, item, disabled);
    } else {
      appendGroup(context, parent, item, disabled);
    }
  }
}

function appendLayoutField(
  context: LayoutContext,
  parent: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.field }>,
  disabled: boolean,
): void {
  const { options } = context;
  const field = options.elements.get(item.field.id);
  if (!field) {
    return;
  }

  field.setAttribute(FIELD_ATTRIBUTES.groupDisabled, String(disabled));
  // Apply the parent restriction to both retained inputs and actions in the field frame.
  if (disabled) {
    for (const control of field.querySelectorAll<HTMLInputElement>(FIELD_SELECTORS.disableControls)) {
      control.disabled = true;
    }
  }

  if (item.horizontalLayout) {
    field.style.flex = horizontalFlex(item.horizontalLayout.width);
    field.style.marginLeft = `${item.horizontalLayout.marginLeft}px`;
    field.style.marginRight = `${item.horizontalLayout.marginRight}px`;
  }

  parent.append(field);
}

function horizontalFlex(width: number): string {
  if (!(width > 0)) {
    // Unspecified widths share the row space left after the preferred widths are allocated.
    return HORIZONTAL_FLEX.automatic;
  }

  // Horizontal metadata uses fractions for widths up to one and pixels for larger widths.
  const basis = width <= HORIZONTAL_FLEX.maximumFractionalWidth ? `${width * PERCENT_PER_UNIT}%` : `${width}px`;
  return HORIZONTAL_FLEX.fixedBasis + basis;
}

function appendGroup(
  context: LayoutContext,
  parent: HTMLElement,
  item: Exclude<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.field }>,
  disabled: boolean,
): void {
  const { options, element } = context;
  const tag = item.kind === FIELD_LAYOUT_KIND.foldout ? HTML_TAG.details : HTML_TAG.div;
  const group = element(tag, `${FIELD_CLASSES.group} ${FIELD_GROUP_CLASS_PREFIX}${item.kind}`);
  let childDisabled = disabled;
  let members = item.items;
  group.setAttribute(FIELD_ATTRIBUTES.group, item.groupId);
  group.hidden = !visible(context, item);
  if (item.horizontalLayout) {
    group.style.flex = horizontalFlex(item.horizontalLayout.width);
    group.style.marginLeft = `${item.horizontalLayout.marginLeft}px`;
    group.style.marginRight = `${item.horizontalLayout.marginRight}px`;
  }

  if (item.kind === FIELD_LAYOUT_KIND.tabs) {
    appendTabs(context, parent, group, item, disabled, (parent, items, disabled) => {
      appendLayout(context, parent, items, disabled);
    });
    return;
  }

  ({ members, childDisabled } = configureGroup(context, group, item, members, childDisabled));
  appendLayout(context, group, members, childDisabled);
  // Flat groups can pass schema visibility and still contain only individually hidden field frames.
  if (
    !group.hidden &&
    item.items.every((child) => child.kind === FIELD_LAYOUT_KIND.field && options.elements.get(child.field.id)?.hidden)
  ) {
    group.hidden = true;
  }

  parent.append(group);
}
