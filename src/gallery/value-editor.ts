import type { JsonValue } from "../contracts/json.js";
import type { GalleryParameter as MetadataParameter } from "./types.js";

/** Creates labeled typed controls, including structured options and nullable condition values. */
export function createGalleryValueEditor(
  label: string,
  value: JsonValue,
  commit: (value: JsonValue) => void,
  parameter: MetadataParameter = { label, type: typeof value }
): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "gallery-metadata-value";
  if (parameter.reference === "field" && parameter.nullable && !Array.isArray(value)) {
    const caption = document.createElement("label");
    caption.className = "gallery-metadata-value__label";
    const text = document.createElement("span");
    text.textContent = label;
    const select = document.createElement("select");
    select.setAttribute("aria-label", label);
    select.add(new Option("Unset", ""));
    for (const option of parameter.options ?? []) if (option) select.add(new Option(option, option));
    select.value = String(value ?? "");
    select.addEventListener("change", () => commit(select.value || null));
    caption.append(text, select);
    wrapper.append(caption);
    return wrapper;
  }
  if (parameter.nullable && (parameter.type === "optional" || parameter.type === "number")) {
    const mode = document.createElement("select");
    mode.setAttribute("aria-label", `${label} type`);
    for (const [type, caption] of [["null", parameter.type === "optional" ? "Unset / truthy" : "Unset"], ["string", "Text"], ["number", "Number"], ["boolean", "Boolean"]]) {
      if (type !== "null" && parameter.type !== "optional" && type !== parameter.type) continue;
      mode.add(new Option(caption, type));
    }
    mode.value = value === null ? "null" : typeof value;
    const content = document.createElement("div");
    const render = (current: JsonValue): void => {
      content.replaceChildren();
      if (current !== null) {
        const editor = createGalleryValueEditor(label, current, commit, { ...parameter, nullable: false, type: typeof current });
        editor.querySelector(".gallery-metadata-value__label > span")?.remove();
        content.append(editor);
      }
    };
    mode.addEventListener("change", () => {
      value = mode.value === "null" ? null : mode.value === "boolean" ? true : mode.value === "number" ? 0 : "";
      commit(value);
      render(value);
    });
    const caption = document.createElement("label");
    caption.className = "gallery-metadata-value__label";
    const text = document.createElement("span");
    text.textContent = label;
    caption.append(text, mode);
    wrapper.append(caption, content);
    render(value);
    return wrapper;
  }
  if (Array.isArray(value)) {
    const render = (): void => {
      wrapper.replaceChildren();
      for (const [index, item] of (value as JsonValue[]).entries()) {
        const row = document.createElement("div");
        row.className = "gallery-metadata-list-row";
        row.append(createGalleryValueEditor(`${label} ${index + 1}`, item, next => {
          (value as JsonValue[])[index] = next;
          commit(structuredClone(value));
        }, parameter.reference === "field" ? { ...parameter, type: "string", nullable: false } : undefined));
        const remove = button("Remove item", () => { (value as JsonValue[]).splice(index, 1); commit(structuredClone(value)); render(); });
        remove.setAttribute("aria-label", `Remove ${label} ${index + 1}`);
        row.append(remove);
        wrapper.append(row);
      }
      wrapper.append(button(`Add ${label}`, () => {
        const sample = (value as JsonValue[])[0];
        (value as JsonValue[]).push(structuredClone(sample ?? parameter.itemDefault ?? ""));
        commit(structuredClone(value));
        render();
      }));
    };
    render();
    return wrapper;
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const object = value as Record<string, JsonValue>;
    for (const [key, item] of Object.entries(object)) {
      wrapper.append(createGalleryValueEditor(`${label} ${humanize(key)}`, item ?? null, next => {
        object[key] = next;
        commit(structuredClone(object));
      }));
    }
    return wrapper;
  }
  const caption = document.createElement("label");
  caption.className = "gallery-metadata-value__label";
  const text = document.createElement("span");
  text.textContent = label;
  let input: HTMLInputElement | HTMLSelectElement;
  if (parameter.options) {
    input = document.createElement("select");
    for (const option of parameter.options) input.add(new Option(option, option));
    input.value = String(value ?? "");
  } else {
    input = document.createElement("input");
    input.type = typeof value === "boolean" ? "checkbox" : parameter.type === "number" ? "number" : "text";
    if (input.type === "checkbox") input.checked = Boolean(value);
    else input.value = String(value ?? "");
    if (input.type === "number") {
      input.step = String(parameter.step ?? "any");
      if (parameter.min !== undefined) input.min = String(parameter.min);
      if (parameter.max !== undefined) input.max = String(parameter.max);
    }
  }
  input.setAttribute("aria-label", label);
  input.addEventListener("input", () => {
    if (input instanceof HTMLInputElement && input.type === "number" && (!input.validity.valid || !Number.isFinite(input.valueAsNumber))) return;
    const next = input instanceof HTMLInputElement && input.type === "checkbox" ? input.checked
      : input instanceof HTMLInputElement && input.type === "number" ? input.valueAsNumber
        : parameter.nullable && input.value === "" ? null : input.value;
    commit(next);
  });
  caption.append(text, input);
  wrapper.append(caption);
  return wrapper;
}

export function button(label: string, action: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "secondary";
  element.textContent = label;
  element.addEventListener("click", action);
  return element;
}

export function humanize(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, character => character.toUpperCase());
}
