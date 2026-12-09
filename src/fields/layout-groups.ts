import { ARIA_ATTRIBUTE, CSS_FONT_WEIGHT, DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_SELECTORS } from "./dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { FIELD_CONTROL, type FieldSchema } from "../contracts/fields.js";
import { TEXT_ALIGNMENT } from "../ui/dom.js";
import { hasMetadata, isFieldEnabled, isFieldVisible, readInspectorPath } from "./metadata.js";
import { FIELD_LAYOUT_KIND, type SchemaFieldLayoutItem } from "./layout-model.js";
import { resizeMultilineControls } from "./controls.js";
import { type LayoutContext } from "./layout-context.js";

/** Configure Group. */
export function configureGroup(
  context: LayoutContext,
  group: HTMLElement,
  item: Exclude<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.field | typeof FIELD_LAYOUT_KIND.tabs }>,
  members: SchemaFieldLayoutItem[],
  childDisabled: boolean,
) {
  const disabled = childDisabled;
  if (item.kind === FIELD_LAYOUT_KIND.foldout) {
    configureFoldout(context, group as HTMLDetailsElement, item);
  } else if (item.kind === FIELD_LAYOUT_KIND.toggle) {
    ({ members, childDisabled } = configureToggle(context, group, item, disabled));
  } else if (
    item.kind !== FIELD_LAYOUT_KIND.vertical &&
    item.kind !== FIELD_LAYOUT_KIND.conditional &&
    item.kind !== FIELD_LAYOUT_KIND.tab
  ) {
    decorateGroup(context, group, item);
  }

  return { members, childDisabled };
}

function configureFoldout(
  context: LayoutContext,
  group: HTMLDetailsElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.foldout }>,
): void {
  const { options, element } = context;
  const details = group as HTMLDetailsElement;
  details.open = options.foldouts.get(item.groupId) ?? item.expanded;
  const summary = element(HTML_TAG.summary);
  summary.textContent = item.label;
  details.append(summary);
  details.addEventListener(DOM_EVENT.toggle, () => {
    // Ignore toggle events from retired layouts to preserve the current disclosure state.
    if (!details.isConnected) {
      return;
    }

    options.foldouts.set(item.groupId, details.open);
    if (details.open) {
      resizeMultilineControls(details);
    }
  });
}

function configureToggle(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.toggle }>,
  disabled: boolean,
) {
  const { options, fieldTarget } = context;
  let members = item.items;
  let childDisabled = disabled;

  const field = options.fields.find((field) => field.id === item.toggleMember);
  const binding: ReturnType<typeof readInspectorPath> = field ? readInspectorPath(fieldTarget, field.binding) : { found: false };

  const value = binding.value === true;

  const controllerItem = item.items.find(
    (child) => child.kind === FIELD_LAYOUT_KIND.field && child.field.id === item.toggleMember,
  );
  const controller =
    controllerItem?.kind === FIELD_LAYOUT_KIND.field ? options.elements.get(controllerItem.field.id) : undefined;
  // Reuse a direct child controller in the header. Other bindings need a checkbox of their own.
  if (controller && field?.control === FIELD_CONTROL.boolean) {
    appendToggleController(context, group, item, disabled, field, controller);
    // Exclude the controller from the body; mounting it again would move it out of the header.
    members = item.items.filter((child) => child !== controllerItem);
  } else {
    appendToggleFallback(context, group, item, disabled, field, binding, value);
  }

  // Only the group members depend on the toggle value.
  childDisabled ||= !value;
  return { members, childDisabled };
}

function decorateGroup(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<
    SchemaFieldLayoutItem,
    {
      kind: typeof FIELD_LAYOUT_KIND.box | typeof FIELD_LAYOUT_KIND.horizontal | typeof FIELD_LAYOUT_KIND.title;
    }
  >,
): void {
  const { element } = context;
  const showLabel = item.kind !== FIELD_LAYOUT_KIND.box || item.showLabel;
  const title = item.kind === FIELD_LAYOUT_KIND.horizontal ? item.title : item.label;
  if (showLabel && title) {
    const heading = element(HTML_TAG.div, FIELD_CLASSES.groupTitle);
    heading.textContent = title;
    group.append(heading);
  }

  if (item.kind === FIELD_LAYOUT_KIND.box && item.centerLabel) {
    group.style.textAlign = TEXT_ALIGNMENT.center;
  }

  if (item.kind === FIELD_LAYOUT_KIND.horizontal) {
    group.style.gap = `${item.gap}px`;
  }

  if (item.kind === FIELD_LAYOUT_KIND.title) {
    group.style.textAlign = item.alignment;
    group.classList.toggle(FIELD_CLASSES.titleLine, item.horizontalLine);
    group.classList.toggle(FIELD_CLASSES.titleIndent, item.indent);
    if (!item.boldTitle) {
      group.style.fontWeight = CSS_FONT_WEIGHT.normal;
    }

    if (item.subtitle) {
      const subtitle = element(HTML_TAG.small);
      subtitle.textContent = item.subtitle;
      group.append(subtitle);
    }
  }
}

function appendToggleController(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.toggle }>,
  disabled: boolean,
  field: FieldSchema | undefined,
  controller: HTMLElement,
): void {
  controller.setAttribute(FIELD_ATTRIBUTES.groupDisabled, String(disabled));
  const label = controller.querySelector<HTMLElement>(FIELD_SELECTORS.label);
  if (label && item.title) {
    label.textContent = item.title;
  }

  for (const input of controller.querySelectorAll<HTMLInputElement>(FIELD_SELECTORS.disableControls)) {
    if (disabled) {
      input.disabled = true;
    }
  }

  const checkbox = controller.querySelector<HTMLInputElement>(FIELD_SELECTORS.checkbox);
  if (checkbox && item.title) {
    checkbox.setAttribute(ARIA_ATTRIBUTE.label, item.title);
  }

  group.append(controller);
}

function appendToggleFallback(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.toggle }>,
  disabled: boolean,
  field: FieldSchema | undefined,
  binding: ReturnType<typeof readInspectorPath>,
  value: boolean,
): void {
  const { options, document, element, fieldTarget } = context;
  const label = element(HTML_TAG.label, FIELD_CLASSES.groupTitle),
    input = element(HTML_TAG.input);
  input.type = INPUT_TYPE.checkbox;
  input.checked = value;
  // The fallback still follows the controller field's permissions, including its visibility.
  input.disabled =
    disabled ||
    Boolean(binding.error) ||
    !field ||
    field.control !== FIELD_CONTROL.boolean ||
    hasMetadata(field, METADATA_NAMES.DisplayAsString) ||
    !isFieldEnabled(field, options.fields, options.context, fieldTarget, options.metadataHints) ||
    !isFieldVisible(field, options.fields, options.context, fieldTarget, options.metadataHints);
  input.setAttribute(ARIA_ATTRIBUTE.label, item.title || item.label);
  input.addEventListener(DOM_EVENT.change, () => {
    if (field && !input.disabled) {
      options.commit(field, input.checked);
    }
  });
  label.append(input, document.createTextNode(item.title || item.label));
  group.append(label);
}
