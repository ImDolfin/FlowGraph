import type { FieldSchema, OptionItem } from "../contracts/fields.js";
import type { JsonValue } from "../contracts/json.js";
import { equalJson } from "../bindings/json-path.js";
import {
  displayValue,
  getFirstMetadataEntry,
  hasMetadata,
  multilineOptions,
  multiselectValue,
  normalizeNumber,
  progressOptions,
} from "./metadata.js";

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
  if (hasMetadata(field, "DisplayAsString")) {
    return createDisplayControl(context);
  }

  if (field.control === "boolean") {
    return createBooleanControl(context);
  }

  if (field.control === "number" || field.control === "range") {
    return createNumericControl(context);
  }

  if (field.control === "select" || field.control === "multiselect") {
    return createChoiceControl(context);
  }

  if (field.control === "string-list") {
    return createStringListControl(context);
  }

  if (field.control === "string-map") {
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
    const node = element("button");
    node.type = "button";
    node.textContent = label;
    node.addEventListener("click", activate);
    return node;
  };

  const labelControl = <T extends HTMLElement>(control: T): T => {
    control.setAttribute("aria-label", field.label);
    return control;
  };

  return { document, options, field, value, commit, element, button, labelControl };
}

type ControlContext = ReturnType<typeof fieldControlContext>;

function createDisplayControl(context: ControlContext): HTMLElement {
  const { field, value, element, labelControl } = context;
  const display = labelControl(element("div", "fg-inspector-display"));
  display.textContent = displayValue(value);
  display.setAttribute("role", "textbox");
  display.setAttribute("aria-readonly", "true");
  display.tabIndex = 0;
  const hint = getFirstMetadataEntry(field, "DisplayAsString")!;
  display.style.whiteSpace = hint.values.overflow === true ? "pre-wrap" : "normal";
  if (typeof hint.values.fontSize === "number" && hint.values.fontSize > 0) {
    display.style.fontSize = `${Math.min(hint.values.fontSize, 96)}px`;
  }

  if (["left", "right", "center"].includes(String(hint.values.textAlignment).toLowerCase())) {
    display.style.textAlign = String(hint.values.textAlignment).toLowerCase();
  }

  return display;
}

function createBooleanControl(context: ControlContext): HTMLElement {
  const { value, commit, element, labelControl } = context;
  const input = labelControl(element("input"));
  input.type = "checkbox";
  input.checked = value === true;
  input.addEventListener("change", () => commit(input.checked));
  return input;
}

function createNumericControl(context: ControlContext): HTMLElement {
  const { options, field, value, commit, element, labelControl } = context;
  const input = labelControl(element("input"));
  input.type = "number";
  input.value = typeof value === "number" ? String(value) : "";
  if (field.value.type === "number") {
    if (field.value.minimum !== undefined) {
      input.min = String(field.value.minimum);
    }

    if (field.value.maximum !== undefined) {
      input.max = String(field.value.maximum);
    }

    input.step = field.value.integer ? "1" : "any";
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
  const wrapper = element("div", "fg-inspector-numeric");
  wrapper.append(input);
  appendNumericSlider(context, input, save, wrapper);
  appendNumericProgress(context, wrapper);

  return wrapper;
}

function createChoiceControl(context: ControlContext): HTMLElement {
  const { options, field } = context;
  const staticItems = field.options?.kind === "static" ? field.options.items : undefined;
  const enumItems =
    field.value.type === "string" ? field.value.enum?.map((value) => ({ value, label: value })) : undefined;
  const items = options.items ?? staticItems ?? enumItems ?? [];
  if (field.control === "multiselect") {
    return createMultiselectControl(context, items);
  }

  if (hasMetadata(field, "EnumToggleButtons")) {
    return createEnumButtonsControl(context, items);
  }

  if (hasMetadata(field, "EnumPaging")) {
    return createEnumPagingControl(context, items);
  }

  return createSelectControl(context, items, staticItems, enumItems);
}

function createStringListControl(context: ControlContext): HTMLElement {
  const { field, value, commit, element, button } = context;
  const wrapper = element("div", "fg-inspector-string-list"),
    values = Array.isArray(value) ? value : [];

  for (const [index, item] of values.entries()) {
    const row = element("div", "fg-inspector-list-row"),
      input = element("input");
    input.type = "text";
    input.value = displayValue(item);
    input.setAttribute("aria-label", `${field.label} item ${index + 1}`);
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
  if (field.value.type === "array" && field.value.maxItems !== undefined && values.length >= field.value.maxItems) {
    add.disabled = true;
    add.dataset.inspectorIntrinsicDisabled = "true";
  }

  wrapper.append(add);

  return wrapper;
}

function createStringMapControl(context: ControlContext): HTMLElement {
  const { field, value, commit, element, button } = context;
  const wrapper = element("div", "fg-inspector-string-map");
  const values = value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};

  const entries = Object.entries(values);
  const copy = () => Object.fromEntries(entries);

  for (const [key, item] of entries) {
    wrapper.append(createStringMapRow(context, values, copy, key, item));
  }

  if (value !== undefined && (value === null || typeof value !== "object" || Array.isArray(value))) {
    const current = element("small");
    current.textContent = `Current value: ${displayValue(value)}. Preserved until an explicit edit.`;
    wrapper.append(current);
  }

  wrapper.append(
    button(`Add ${field.label}`, () => {
      const next = copy();
      let key = "key",
        index = 2;
      while (Object.hasOwn(next, key)) {
        key = `key${index++}`;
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
    json = field.control === "json";
  const input = json || multiline ? element("textarea") : element("input");
  labelControl(input);
  if (input.tagName === "INPUT") {
    (input as HTMLInputElement).type = "text";
  }

  input.value = json ? (value === undefined ? "" : JSON.stringify(value, null, 2)) : displayValue(value);
  input.placeholder = field.placeholder ?? "";
  if (field.value.type === "string") {
    if (field.value.minLength !== undefined) {
      input.minLength = field.value.minLength;
    }

    if (field.value.maxLength !== undefined) {
      input.maxLength = field.value.maxLength;
    }
  }

  if (input.tagName === "TEXTAREA") {
    const area = input as HTMLTextAreaElement;
    area.rows = multiline?.minimumRows ?? 5;
    if (multiline?.expands) {
      area.dataset.inspectorMinimumRows = String(multiline.minimumRows);
      area.dataset.inspectorMaximumRows = String(multiline.maximumRows);
      area.addEventListener("input", () => resizeMultilineControls(area));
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
  const areas = container.matches("textarea[data-inspector-maximum-rows]")
    ? [container as HTMLTextAreaElement]
    : [...container.querySelectorAll<HTMLTextAreaElement>("textarea[data-inspector-maximum-rows]")];
  for (const area of areas) {
    if (!area.isConnected) {
      continue;
    }

    const style = area.ownerDocument.defaultView!.getComputedStyle(area),
      line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.45 || 18;
    const padding = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0),
      border = (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
    const minimum = Number(area.dataset.inspectorMinimumRows) * line + padding + border,
      maximum = Number(area.dataset.inspectorMaximumRows) * line + padding + border;
    area.style.height = "auto";
    const needed = area.scrollHeight + border;
    area.style.height = `${Math.min(maximum, Math.max(minimum, needed))}px`;
    area.style.overflowY = needed > maximum ? "auto" : "hidden";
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
  if (hasMetadata(field, "DelayedProperty") || field.control === "json") {
    delayedBaselines.set(input, input.value);
    const save = () => {
      if (input.value !== delayedBaselines.get(input)) {
        delayedBaselines.set(input, input.value);
        commit();
      }
    };

    input.addEventListener("blur", save);
    if (input.tagName === "INPUT") {
      input.addEventListener("keydown", (event) => {
        if ((event as KeyboardEvent).key === "Enter") {
          event.preventDefault();
          save();
        }
      });
    }
  } else {
    input.addEventListener("input", commit);
    input.addEventListener("change", commit);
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
    field.control === "range" &&
    field.value.type === "number" &&
    field.value.minimum !== undefined &&
    field.value.maximum !== undefined &&
    field.value.maximum > field.value.minimum
  ) {
    const slider = element("input");
    slider.type = "range";
    slider.min = input.min;
    slider.max = input.max;
    slider.step = input.step;
    slider.value = input.value;
    slider.setAttribute("aria-label", `${field.label} slider`);
    slider.addEventListener("input", () => {
      input.value = slider.value;
    });
    slider.addEventListener("change", save);
    wrapper.append(slider);
  }
}

function appendNumericProgress(context: ControlContext, wrapper: HTMLElement): void {
  const { field, value, element } = context;
  const progress = progressOptions(field);
  if (progress) {
    const meter = element("div", "fg-inspector-progress");
    meter.setAttribute("role", "progressbar");
    meter.setAttribute("aria-label", `${field.label} progress`);
    meter.setAttribute("aria-valuemin", String(progress.minimum));
    meter.setAttribute("aria-valuemax", String(progress.maximum));
    meter.setAttribute("aria-valuenow", String(value ?? progress.minimum));
    const fill = element("div", "fg-inspector-progress-fill");
    const amount = typeof value === "number" ? value : progress.minimum;
    const percent = Math.min(
      100,
      Math.max(0, ((amount - progress.minimum) / (progress.maximum - progress.minimum)) * 100),
    );
    fill.style.width = `${percent}%`;
    if (progress.color) {
      fill.style.background = progress.color;
    }

    meter.style.height = `${progress.height}px`;
    meter.classList.toggle("fg-inspector-progress-segmented", progress.segmented);
    meter.style.setProperty(
      "--fg-progress-segment-size",
      `${100 / Math.min(100, Math.max(1, Math.round(progress.maximum - progress.minimum)))}%`,
    );
    meter.append(fill);
    if (progress.drawValueLabel) {
      const text = element("span");
      text.textContent = String(amount);
      meter.append(text);
    }

    wrapper.append(meter);
  }
}

function createMultiselectControl(context: ControlContext, items: readonly OptionItem[]): HTMLElement {
  const { document, field, value, commit, element, labelControl } = context;
  const wrapper = labelControl(element("div", "fg-inspector-choices"));
  wrapper.setAttribute("role", "group");
  const stored = Array.isArray(value) ? value : [],
    inverted = getFirstMetadataEntry(field, "SelectionList")?.values.storesUnselectedValues === true;
  const checked = items
    .filter((item) => inverted !== stored.some((value) => equalJson(value, item.value)))
    .map((item) => item.value);
  if (!items.length) {
    const empty = element("small");
    empty.textContent = "No options available.";
    wrapper.append(empty);
  }

  for (const [index, item] of items.entries()) {
    const label = element("label"),
      input = element("input");
    input.type = "checkbox";
    input.checked = checked.some((value) => equalJson(value, item.value));
    input.setAttribute("aria-label", item.label);
    input.addEventListener("change", () => {
      const selected = [...wrapper.querySelectorAll<HTMLInputElement>("input")];
      const picked = items.filter((_, index) => selected[index]!.checked).map((item) => item.value);
      commit(multiselectValue(field, items, stored, picked));
    });
    input.dataset.optionIndex = String(index);
    label.append(input, document.createTextNode(item.label));
    wrapper.append(label);
  }

  return wrapper;
}

function createEnumButtonsControl(context: ControlContext, items: readonly OptionItem[]): HTMLElement {
  const { value, commit, element, button, labelControl } = context;
  const wrapper = labelControl(element("div", "fg-inspector-enum"));
  wrapper.setAttribute("role", "group");
  for (const item of items) {
    const choice = button(item.label, () => commit(item.value));
    choice.setAttribute("aria-pressed", String(equalJson(value, item.value)));
    wrapper.append(choice);
  }

  return wrapper;
}

function createEnumPagingControl(context: ControlContext, items: readonly OptionItem[]): HTMLElement {
  const { value, commit, element, button } = context;
  const wrapper = element("div", "fg-inspector-enum"),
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
  previous.dataset.inspectorIntrinsicDisabled = String(previous.disabled);
  next.dataset.inspectorIntrinsicDisabled = String(next.disabled);
  const label = element("span");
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
  const select = labelControl(element("select"));
  const selected = items.findIndex((item) => equalJson(item.value, value));
  if (selected < 0) {
    const unknown = element("option");
    unknown.value = "";
    unknown.textContent =
      value === undefined || value === null ? field.placeholder || "Select…" : `Current: ${displayValue(value)}`;
    select.append(unknown);
  }

  for (const [index, item] of items.entries()) {
    const option = element("option");
    option.value = String(index);
    option.textContent = item.label;
    option.selected = selected === index;
    select.append(option);
  }

  select.addEventListener("change", () => {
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
  const wrapper = element("div"),
    custom = labelControl(element("input"));
  custom.type = "text";
  custom.value = typeof value === "string" ? value : "";
  custom.placeholder = "Custom value";
  custom.setAttribute("aria-label", `${field.label} custom value`);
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
  const row = element("div", "fg-inspector-map-row");
  row.dataset.mapKey = key;
  const name = element("input");
  name.type = "text";
  name.value = key;
  name.setAttribute("aria-label", `${field.label} key ${key}`);
  const text = element("input");
  text.type = "text";
  text.value = displayValue(item);
  text.setAttribute("aria-label", `${field.label} value ${key}`);
  name.addEventListener("change", () => renameStringMapKey(context, values, copy, key, item, name));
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
  remove.setAttribute("aria-label", `Remove ${field.label} key ${key}`);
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
