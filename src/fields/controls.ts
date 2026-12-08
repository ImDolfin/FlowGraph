import {
  ARIA_ATTRIBUTE,
  ARIA_ROLE,
  CSS_VALUE,
  DOM_BOOLEAN,
  DOM_EVENT,
  HTML_TAG,
  HTML_TAG_NAME,
  INPUT_TYPE,
  KEYBOARD_KEY,
  PERCENT_PER_UNIT,
  TAB_INDEX,
} from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_LINE_HEIGHT, FIELD_STYLE_PROPERTY } from "./dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { FIELD_CONTROL, OPTION_SOURCE_KIND, type FieldSchema, type OptionItem } from "../contracts/fields.js";
import { VALUE_TYPE, type JsonValue } from "../contracts/json.js";
import { equalJson } from "../bindings/json-path.js";
import { isTextAlignment, JSON_PREVIEW_INDENT } from "../ui/dom.js";
import {
  displayValue,
  getFirstMetadataEntry,
  hasMetadata,
  multilineOptions,
  multiselectValue,
  normalizeNumber,
  progressOptions,
} from "./metadata.js";

const DISPLAY_FONT_SIZE_LIMIT = 96;
const DEFAULT_JSON_TEXTAREA_ROWS = 5;
const EXPANDING_TEXTAREA_SELECTOR = `${HTML_TAG.textarea}[${FIELD_ATTRIBUTES.maximumRows}]`;
const FALLBACK_TEXTAREA_LINE_HEIGHT_PIXELS = 18;
const MAX_PROGRESS_SEGMENTS = 100;
const NEW_MAP_KEY = "key";
const FIRST_DUPLICATE_KEY_SUFFIX = 2;
const DISPLAY_WHITE_SPACE = { preserve: "pre-wrap", normal: "normal" } as const;
const TEXTAREA_OVERFLOW = { scroll: CSS_VALUE.auto, hidden: "hidden" } as const;
const NUMBER_INPUT_STEP = { integer: "1", any: "any" } as const;

/** Inputs to one detached field control; commits always return through its model owner. */
export interface FieldControlOptions {
  readonly field: FieldSchema;
  readonly value: JsonValue | undefined;
  readonly items?: readonly OptionItem[];
  readonly commit: (value: JsonValue) => void;
  readonly error: (message: string) => void;
}

/** Creates a schema control without applying defaults or changing authored values on render. */
export function createFieldControl(document: Document, options: FieldControlOptions): HTMLElement {
  const context = fieldControlContext(document, options);
  const { field } = context;
  if (hasMetadata(field, METADATA_NAMES.DisplayAsString)) {
    return createDisplayControl(context);
  }

  if (field.control === FIELD_CONTROL.boolean) {
    return createBooleanControl(context);
  }

  if (field.control === FIELD_CONTROL.number || field.control === FIELD_CONTROL.range) {
    return createNumericControl(context);
  }

  if (field.control === FIELD_CONTROL.select || field.control === FIELD_CONTROL.multiselect) {
    return createChoiceControl(context);
  }

  if (field.control === FIELD_CONTROL.stringList) {
    return createStringListControl(context);
  }

  if (field.control === FIELD_CONTROL.stringMap) {
    return createStringMapControl(context);
  }

  return createTextControl(context);
}

function fieldControlContext(document: Document, options: FieldControlOptions) {
  const { field, value, commit } = options;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "") => {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  };

  const button = (label: string, activate: () => void) => {
    const node = element(HTML_TAG.button);
    node.type = INPUT_TYPE.button;
    node.textContent = label;
    node.addEventListener(DOM_EVENT.click, activate);
    return node;
  };

  const labelControl = <T extends HTMLElement>(control: T): T => {
    control.setAttribute(ARIA_ATTRIBUTE.label, field.label);
    return control;
  };

  return { document, options, field, value, commit, element, button, labelControl };
}

type ControlContext = ReturnType<typeof fieldControlContext>;

function createDisplayControl(context: ControlContext): HTMLElement {
  const { field, value, element, labelControl } = context;
  const display = labelControl(element(HTML_TAG.div, FIELD_CLASSES.display));
  display.textContent = displayValue(value);
  display.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.textbox);
  display.setAttribute(ARIA_ATTRIBUTE.readOnly, DOM_BOOLEAN.true);
  display.tabIndex = TAB_INDEX.inOrder;
  const hint = getFirstMetadataEntry(field, METADATA_NAMES.DisplayAsString)!;
  display.style.whiteSpace = hint.values.overflow === true ? DISPLAY_WHITE_SPACE.preserve : DISPLAY_WHITE_SPACE.normal;
  if (typeof hint.values.fontSize === "number" && hint.values.fontSize > 0) {
    display.style.fontSize = `${Math.min(hint.values.fontSize, DISPLAY_FONT_SIZE_LIMIT)}px`;
  }

  const alignment = String(hint.values.textAlignment).toLowerCase();
  if (isTextAlignment(alignment)) {
    display.style.textAlign = alignment;
  }

  return display;
}

function createBooleanControl(context: ControlContext): HTMLElement {
  const { value, commit, element, labelControl } = context;
  const input = labelControl(element(HTML_TAG.input));
  input.type = INPUT_TYPE.checkbox;
  input.checked = value === true;
  input.addEventListener(DOM_EVENT.change, () => commit(input.checked));
  return input;
}

function createNumericControl(context: ControlContext): HTMLElement {
  const { options, field, value, commit, element, labelControl } = context;
  const input = labelControl(element(HTML_TAG.input));
  input.type = INPUT_TYPE.number;
  input.value = typeof value === "number" ? String(value) : "";
  if (field.value.type === VALUE_TYPE.number) {
    if (field.value.minimum !== undefined) {
      input.min = String(field.value.minimum);
    }

    if (field.value.maximum !== undefined) {
      input.max = String(field.value.maximum);
    }

    input.step = field.value.integer ? NUMBER_INPUT_STEP.integer : NUMBER_INPUT_STEP.any;
  }

  const save = () => {
    if (!input.value.trim() || !Number.isFinite(Number(input.value))) {
      options.error("Enter a finite number.");
      return;
    }

    try {
      commit(normalizeNumber(field, Number(input.value)));
    } catch (failure) {
      options.error(failure instanceof Error ? failure.message : String(failure));
    }
  };

  bindCommit(input, field, save);
  const wrapper = element(HTML_TAG.div, FIELD_CLASSES.numeric);
  wrapper.append(input);
  appendNumericSlider(context, input, save, wrapper);
  appendNumericProgress(context, wrapper);

  return wrapper;
}

function createChoiceControl(context: ControlContext): HTMLElement {
  const { options, field } = context;
  const staticItems = field.options?.kind === OPTION_SOURCE_KIND.static ? field.options.items : undefined;
  const enumItems =
    field.value.type === VALUE_TYPE.string ? field.value.enum?.map((value) => ({ value, label: value })) : undefined;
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

function createStringListControl(context: ControlContext): HTMLElement {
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
      const next = [...values];
      next[index] = input.value;
      commit(next);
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

function createStringMapControl(context: ControlContext): HTMLElement {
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
      while (Object.hasOwn(next, key)) {
        key = `${NEW_MAP_KEY}${index++}`;
      }

      Object.defineProperty(next, key, { value: "", enumerable: true, configurable: true, writable: true });
      commit(next);
    }),
  );

  return wrapper;
}

function createTextControl(context: ControlContext): HTMLElement {
  const { options, field, value, commit, element, labelControl } = context;
  const multiline = multilineOptions(field),
    json = field.control === FIELD_CONTROL.json;
  const input = element(json || multiline ? HTML_TAG.textarea : HTML_TAG.input);
  labelControl(input);
  if (input.tagName === HTML_TAG_NAME.input) {
    (input as HTMLInputElement).type = INPUT_TYPE.text;
  }

  input.value = json ? (value === undefined ? "" : JSON.stringify(value, null, JSON_PREVIEW_INDENT)) : displayValue(value);
  input.placeholder = field.placeholder ?? "";
  if (field.value.type === VALUE_TYPE.string) {
    if (field.value.minLength !== undefined) {
      input.minLength = field.value.minLength;
    }

    if (field.value.maxLength !== undefined) {
      input.maxLength = field.value.maxLength;
    }
  }

  if (input.tagName === HTML_TAG_NAME.textarea) {
    const area = input as HTMLTextAreaElement;
    area.rows = multiline?.minimumRows ?? DEFAULT_JSON_TEXTAREA_ROWS;
    if (multiline?.expands) {
      area.setAttribute(FIELD_ATTRIBUTES.minimumRows, String(multiline.minimumRows));
      area.setAttribute(FIELD_ATTRIBUTES.maximumRows, String(multiline.maximumRows));
      area.addEventListener(DOM_EVENT.input, () => resizeMultilineControls(area));
    }
  }

  bindCommit(input, field, () => {
    if (!json) {
      commit(input.value);
      return;
    }

    try {
      commit(JSON.parse(input.value) as JsonValue);
    } catch {
      options.error("Enter valid JSON.");
    }
  });

  return input;
}

/** Sizes attached expanding text controls from their actual line metrics without queued callbacks. */
export function resizeMultilineControls(container: HTMLElement): void {
  const areas = container.matches(EXPANDING_TEXTAREA_SELECTOR)
    ? [container as HTMLTextAreaElement]
    : [...container.querySelectorAll<HTMLTextAreaElement>(EXPANDING_TEXTAREA_SELECTOR)];
  for (const area of areas) {
    if (!area.isConnected) {
      continue;
    }

    const style = area.ownerDocument.defaultView!.getComputedStyle(area),
      line =
        Number.parseFloat(style.lineHeight) ||
        Number.parseFloat(style.fontSize) * FIELD_LINE_HEIGHT ||
        FALLBACK_TEXTAREA_LINE_HEIGHT_PIXELS;
    const padding = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0),
      border = (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
    const minimum = Number(area.getAttribute(FIELD_ATTRIBUTES.minimumRows) ?? undefined) * line + padding + border,
      maximum = Number(area.getAttribute(FIELD_ATTRIBUTES.maximumRows) ?? undefined) * line + padding + border;
    area.style.height = CSS_VALUE.auto;
    const needed = area.scrollHeight + border;
    area.style.height = `${Math.min(maximum, Math.max(minimum, needed))}px`;
    area.style.overflowY = needed > maximum ? TEXTAREA_OVERFLOW.scroll : TEXTAREA_OVERFLOW.hidden;
  }
}

const delayedBaselines = new WeakMap<HTMLInputElement | HTMLTextAreaElement, string>();

/** Updates a retained delayed control's comparison baseline after an accepted authored value changes. */
export function syncFieldControlBaseline(input: HTMLInputElement | HTMLTextAreaElement): void {
  if (delayedBaselines.has(input)) {
    delayedBaselines.set(input, input.value);
  }
}

function bindCommit(input: HTMLInputElement | HTMLTextAreaElement, field: FieldSchema, commit: () => void): void {
  if (hasMetadata(field, METADATA_NAMES.DelayedProperty) || field.control === FIELD_CONTROL.json) {
    delayedBaselines.set(input, input.value);
    const save = () => {
      if (input.value !== delayedBaselines.get(input)) {
        delayedBaselines.set(input, input.value);
        commit();
      }
    };

    input.addEventListener(DOM_EVENT.blur, save);
    if (input.tagName === HTML_TAG_NAME.input) {
      input.addEventListener(DOM_EVENT.keydown, (event) => {
        if ((event as KeyboardEvent).key === KEYBOARD_KEY.enter) {
          event.preventDefault();
          save();
        }
      });
    }
  } else {
    input.addEventListener(DOM_EVENT.input, commit);
    input.addEventListener(DOM_EVENT.change, commit);
  }
}

function appendNumericSlider(
  context: ControlContext,
  input: HTMLInputElement,
  save: () => void,
  wrapper: HTMLElement,
): void {
  const { field, element } = context;
  if (
    field.control === FIELD_CONTROL.range &&
    field.value.type === VALUE_TYPE.number &&
    field.value.minimum !== undefined &&
    field.value.maximum !== undefined &&
    field.value.maximum > field.value.minimum
  ) {
    const slider = element(HTML_TAG.input);
    slider.type = INPUT_TYPE.range;
    slider.min = input.min;
    slider.max = input.max;
    slider.step = input.step;
    slider.value = input.value;
    slider.setAttribute(ARIA_ATTRIBUTE.label, `${field.label} slider`);
    slider.addEventListener(DOM_EVENT.input, () => {
      input.value = slider.value;
    });
    slider.addEventListener(DOM_EVENT.change, save);
    wrapper.append(slider);
  }
}

function appendNumericProgress(context: ControlContext, wrapper: HTMLElement): void {
  const { field, value, element } = context;
  const progress = progressOptions(field);
  if (progress) {
    const meter = element(HTML_TAG.div, FIELD_CLASSES.progress);
    meter.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.progressbar);
    meter.setAttribute(ARIA_ATTRIBUTE.label, `${field.label} progress`);
    meter.setAttribute(ARIA_ATTRIBUTE.valueMin, String(progress.minimum));
    meter.setAttribute(ARIA_ATTRIBUTE.valueMax, String(progress.maximum));
    meter.setAttribute(ARIA_ATTRIBUTE.valueNow, String(value ?? progress.minimum));
    const fill = element(HTML_TAG.div, FIELD_CLASSES.progressFill);
    const amount = typeof value === "number" ? value : progress.minimum;
    const percent = Math.min(
      PERCENT_PER_UNIT,
      Math.max(0, ((amount - progress.minimum) / (progress.maximum - progress.minimum)) * PERCENT_PER_UNIT),
    );
    fill.style.width = `${percent}%`;
    if (progress.color) {
      fill.style.background = progress.color;
    }

    meter.style.height = `${progress.height}px`;
    meter.classList.toggle(FIELD_CLASSES.progressSegmented, progress.segmented);
    const segments = Math.min(MAX_PROGRESS_SEGMENTS, Math.max(1, Math.round(progress.maximum - progress.minimum)));
    meter.style.setProperty(FIELD_STYLE_PROPERTY.progressSegmentSize, `${PERCENT_PER_UNIT / segments}%`);
    meter.append(fill);
    if (progress.drawValueLabel) {
      const text = element(HTML_TAG.span);
      text.textContent = String(amount);
      meter.append(text);
    }

    wrapper.append(meter);
  }
}

function createMultiselectControl(context: ControlContext, items: readonly OptionItem[]): HTMLElement {
  const { document, field, value, commit, element, labelControl } = context;
  const wrapper = labelControl(element(HTML_TAG.div, FIELD_CLASSES.choices));
  wrapper.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.group);
  const stored = Array.isArray(value) ? value : [],
    inverted = getFirstMetadataEntry(field, METADATA_NAMES.SelectionList)?.values.storesUnselectedValues === true;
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
  if (selected < 0) {
    const unknown = element(HTML_TAG.option);
    unknown.value = "";
    unknown.textContent =
      value === undefined || value === null ? field.placeholder || "Select…" : `Current: ${displayValue(value)}`;
    select.append(unknown);
  }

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
    commit(next);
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
  Object.defineProperty(next, name.value, { value: item, enumerable: true, configurable: true, writable: true });
  commit(next);
}
