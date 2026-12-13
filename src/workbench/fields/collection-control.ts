import { ARIA_ATTRIBUTE, DOM_BOOLEAN, DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES } from "./dom-hooks.js";
import { VALUE_TYPE, type JsonValue } from "../../contracts/index.js";
import { displayValue } from "./metadata.js";
import { type ControlContext } from "./control-context.js";
import { bindCommit } from "./text-control.js";

const NEW_MAP_KEY = "key";

const FIRST_DUPLICATE_KEY_SUFFIX = 2;

/** Creates ordered string rows while preserving unsupported authored values. */
export function createStringListControl(context: ControlContext): HTMLElement {
  const { field, value, commit, element, button } = context;
  const wrapper = element(HTML_TAG.div, FIELD_CLASSES.stringList),
    values = Array.isArray(value) ? value : [];

  for (const [index, item] of values.entries()) {
    const row = element(HTML_TAG.div, FIELD_CLASSES.listRow),
      input = element(HTML_TAG.input);
    input.type = INPUT_TYPE.text;
    input.value = displayValue(item);
    input.setAttribute(ARIA_ATTRIBUTE.label, `${field.label} item ${index + 1}`);
    bindCommit(input, field, () => {
      // Only the edited row becomes a string. Other rows retain their authored types.
      const next = [...values];
      next[index] = input.value;
      return commit(next);
    });
    row.append(
      input,
      button(`Remove item ${index + 1}`, () => commit(values.filter((_, itemIndex) => index !== itemIndex))),
    );
    wrapper.append(row);
  }

  const add = button("Add item", () => commit([...values, ""]));
  if (field.value.type === VALUE_TYPE.array && field.value.maxItems !== undefined && values.length >= field.value.maxItems) {
    add.disabled = true;
    add.setAttribute(FIELD_ATTRIBUTES.intrinsicDisabled, DOM_BOOLEAN.true);
  }

  wrapper.append(add);

  return wrapper;
}

/** Creates editable string-keyed rows without dropping unknown authored members. */
export function createStringMapControl(context: ControlContext): HTMLElement {
  const { field, value, commit, element, button } = context;
  const wrapper = element(HTML_TAG.div, FIELD_CLASSES.stringMap);
  const values = value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};

  const entries = Object.entries(values);
  const copy = () => Object.fromEntries(entries);

  for (const [key, item] of entries) {
    wrapper.append(createStringMapRow(context, values, copy, key, item));
  }

  if (value !== undefined && (value === null || typeof value !== "object" || Array.isArray(value))) {
    const current = element(HTML_TAG.small);
    current.textContent = `Current value: ${displayValue(value)}. Preserved until an explicit edit.`;
    wrapper.append(current);
  }

  wrapper.append(
    button(`Add ${field.label}`, () => {
      const next = copy();
      let key = NEW_MAP_KEY,
        index = FIRST_DUPLICATE_KEY_SUFFIX;
      // Probe for a free own key before inserting to preserve every existing entry.
      while (Object.hasOwn(next, key)) {
        key = `${NEW_MAP_KEY}${index++}`;
      }

      Object.defineProperty(next, key, { value: "", enumerable: true, configurable: true, writable: true });
      commit(next);
    }),
  );

  return wrapper;
}

function createStringMapRow(
  context: ControlContext,
  values: object,
  copy: () => Record<string, JsonValue>,
  key: string,
  item: JsonValue,
): HTMLElement {
  const { field, commit, element, button } = context;
  const row = element(HTML_TAG.div, FIELD_CLASSES.mapRow);
  row.setAttribute(FIELD_ATTRIBUTES.mapKey, key);
  const name = element(HTML_TAG.input);
  name.type = INPUT_TYPE.text;
  name.value = key;
  name.setAttribute(ARIA_ATTRIBUTE.label, `${field.label} key ${key}`);
  const text = element(HTML_TAG.input);
  text.type = INPUT_TYPE.text;
  text.value = displayValue(item);
  text.setAttribute(ARIA_ATTRIBUTE.label, `${field.label} value ${key}`);
  name.addEventListener(DOM_EVENT.change, () => renameStringMapKey(context, values, copy, key, item, name));
  bindCommit(text, field, () => {
    const next = copy();
    Object.defineProperty(next, key, { value: text.value, enumerable: true, configurable: true, writable: true });
    return commit(next);
  });
  const remove = button("×", () => {
    const next = copy();
    delete next[key];
    commit(next);
  });
  remove.setAttribute(ARIA_ATTRIBUTE.label, `Remove ${field.label} key ${key}`);
  row.append(name, text, remove);
  return row;
}

function renameStringMapKey(
  context: ControlContext,
  values: object,
  copy: () => Record<string, JsonValue>,
  key: string,
  item: JsonValue,
  name: HTMLInputElement,
): void {
  const { options, commit } = context;
  if (!name.value) {
    options.error("Enter a metadata key.");
    return;
  }

  if (name.value !== key && Object.hasOwn(values, name.value)) {
    options.error("That key already exists.");
    return;
  }

  const next = copy();
  delete next[key];
  // Keep keys such as __proto__ as data properties when renaming entries.
  Object.defineProperty(next, name.value, { value: item, enumerable: true, configurable: true, writable: true });
  commit(next);
}
