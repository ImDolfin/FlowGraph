import { ARIA_ATTRIBUTE, ARIA_ROLE, DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES } from "./dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { FIELD_CONTROL, OPTION_SOURCE_KIND, type OptionItem } from "../contracts/fields.js";
import { VALUE_TYPE } from "../contracts/json.js";
import { equalJson } from "../bindings/json-path.js";
import { displayValue, getFirstMetadataEntry, hasMetadata, multiselectValue } from "./metadata.js";
import { type ControlContext } from "./control-context.js";
import { bindCommit } from "./text-control.js";

/** Selects the typed option control and metadata presentation for a field. */
export function createChoiceControl(context: ControlContext): HTMLElement {
  const { options, field } = context;
  const staticItems = field.options?.kind === OPTION_SOURCE_KIND.static ? field.options.items : undefined;
  const enumItems =
    field.value.type === VALUE_TYPE.string ? field.value.enum?.map((value) => ({ value, label: value })) : undefined;
  // An empty provider result is authoritative. The enum is a fallback only when no option source supplies items.
  const items = options.items ?? staticItems ?? enumItems ?? [];
  if (field.control === FIELD_CONTROL.multiselect) {
    return createMultiselectControl(context, items);
  }

  if (hasMetadata(field, METADATA_NAMES.EnumToggleButtons)) {
    return createEnumButtonsControl(context, items);
  }

  if (hasMetadata(field, METADATA_NAMES.EnumPaging)) {
    return createEnumPagingControl(context, items);
  }

  return createSelectControl(context, items, staticItems, enumItems);
}

function createMultiselectControl(context: ControlContext, items: readonly OptionItem[]): HTMLElement {
  const { document, field, value, commit, element, labelControl } = context;
  const wrapper = labelControl(element(HTML_TAG.div, FIELD_CLASSES.choices));
  wrapper.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.group);
  const stored = Array.isArray(value) ? value : [],
    inverted = getFirstMetadataEntry(field, METADATA_NAMES.SelectionList)?.values.storesUnselectedValues === true;
  // Some schemas store the unchecked values. Convert them to checked rows before rendering.
  const checked = items
    .filter((item) => inverted !== stored.some((value) => equalJson(value, item.value)))
    .map((item) => item.value);
  if (!items.length) {
    const empty = element(HTML_TAG.small);
    empty.textContent = "No options available.";
    wrapper.append(empty);
  }

  for (const [index, item] of items.entries()) {
    const label = element(HTML_TAG.label),
      input = element(HTML_TAG.input);
    input.type = INPUT_TYPE.checkbox;
    input.checked = checked.some((value) => equalJson(value, item.value));
    input.setAttribute(ARIA_ATTRIBUTE.label, item.label);
    input.addEventListener(DOM_EVENT.change, () => {
      // Checkbox order matches the option order, which keeps the original JSON values available for the commit.
      const selected = [...wrapper.querySelectorAll<HTMLInputElement>(HTML_TAG.input)];
      const picked = items.filter((_, index) => selected[index]!.checked).map((item) => item.value);
      commit(multiselectValue(field, items, stored, picked));
    });
    input.setAttribute(FIELD_ATTRIBUTES.optionIndex, String(index));
    label.append(input, document.createTextNode(item.label));
    wrapper.append(label);
  }

  return wrapper;
}

function createEnumButtonsControl(context: ControlContext, items: readonly OptionItem[]): HTMLElement {
  const { value, commit, element, button, labelControl } = context;
  const wrapper = labelControl(element(HTML_TAG.div, FIELD_CLASSES.enumControl));
  wrapper.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.group);
  for (const item of items) {
    const choice = button(item.label, () => commit(item.value));
    choice.setAttribute(ARIA_ATTRIBUTE.pressed, String(equalJson(value, item.value)));
    wrapper.append(choice);
  }

  return wrapper;
}

function createEnumPagingControl(context: ControlContext, items: readonly OptionItem[]): HTMLElement {
  const { value, commit, element, button } = context;
  const wrapper = element(HTML_TAG.div, FIELD_CLASSES.enumControl),
    index = items.findIndex((item) => equalJson(item.value, value));
  const previous = button("Previous value", () => {
      if (index > 0) {
        commit(items[index - 1]!.value);
      }
    }),
    next = button("Next value", () => {
      if (index < items.length - 1) {
        commit(items[index + 1]!.value);
      }
    });
  previous.disabled = index <= 0;
  next.disabled = index < 0 || index >= items.length - 1;
  previous.setAttribute(FIELD_ATTRIBUTES.intrinsicDisabled, String(previous.disabled));
  next.setAttribute(FIELD_ATTRIBUTES.intrinsicDisabled, String(next.disabled));
  const label = element(HTML_TAG.span);
  label.textContent = index < 0 ? displayValue(value) : items[index]!.label;
  wrapper.append(previous, label, next);

  return wrapper;
}

function createSelectControl(
  context: ControlContext,
  items: readonly OptionItem[],
  staticItems: readonly OptionItem[] | undefined,
  enumItems: readonly OptionItem[] | undefined,
): HTMLElement {
  const { options, field, value, commit, element, labelControl } = context;
  const select = labelControl(element(HTML_TAG.select));
  const selected = items.findIndex((item) => equalJson(item.value, value));
  // Keep the authored value visible when the current options no longer contain it.
  if (selected < 0) {
    const unknown = element(HTML_TAG.option);
    unknown.value = "";
    unknown.textContent =
      value === undefined || value === null ? field.placeholder || "Select…" : `Current: ${displayValue(value)}`;
    select.append(unknown);
  }

  // Use the option index in the DOM to preserve typed values that stringify the same way.
  for (const [index, item] of items.entries()) {
    const option = element(HTML_TAG.option);
    option.value = String(index);
    option.textContent = item.label;
    option.selected = selected === index;
    select.append(option);
  }

  select.addEventListener(DOM_EVENT.change, () => {
    const currentItems = options.items ?? staticItems ?? enumItems ?? [];
    const item = currentItems[Number(select.value)];
    if (select.value !== "" && item) {
      commit(item.value);
    }
  });
  if (field.allowCustomValue) {
    return createCustomSelectControl(context, select);
  }

  return select;
}

function createCustomSelectControl(context: ControlContext, select: HTMLSelectElement): HTMLElement {
  const { field, value, commit, element, labelControl } = context;
  const wrapper = element(HTML_TAG.div),
    custom = labelControl(element(HTML_TAG.input));
  custom.type = INPUT_TYPE.text;
  custom.value = typeof value === "string" ? value : "";
  custom.placeholder = "Custom value";
  custom.setAttribute(ARIA_ATTRIBUTE.label, `${field.label} custom value`);
  bindCommit(custom, field, () => commit(custom.value));
  wrapper.append(select, custom);
  return wrapper;
}
