import type { JsonValue } from "../contracts/json.js";
import type { GalleryParameter as MetadataParameter } from "./types.js";

/** Creates labeled typed controls, including structured options and nullable condition values. */
export function createGalleryValueEditor(
  label: string,
  value: JsonValue,
  commit: (value: JsonValue) => void,
  parameter: MetadataParameter = { label, type: typeof value },
): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "gallery-metadata-value";
  if (parameter.reference === "field" && parameter.nullable && !Array.isArray(value)) {
    return createReferenceEditor(wrapper, label, value, commit, parameter);
  }

  if (parameter.nullable && (parameter.type === "optional" || parameter.type === "number")) {
    return createNullableEditor(wrapper, label, value, commit, parameter);
  }

  if (Array.isArray(value)) {
    return createArrayEditor(wrapper, label, value, commit, parameter);
  }

  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return createObjectEditor(wrapper, label, value, commit);
  }

  return createScalarEditor(wrapper, label, value, commit, parameter);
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
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (character) => character.toUpperCase());
}

function createReferenceEditor(
  wrapper: HTMLElement,
  label: string,
  value: JsonValue,
  commit: (value: JsonValue) => void,
  parameter: MetadataParameter,
): HTMLElement {
  const caption = document.createElement("label");
  caption.className = "gallery-metadata-value__label";
  const text = document.createElement("span");
  text.textContent = label;
  const select = document.createElement("select");
  select.setAttribute("aria-label", label);
  select.add(new Option("Unset", ""));
  for (const option of parameter.options ?? []) {
    if (option) {
      select.add(new Option(option, option));
    }
  }

  select.value = String(value ?? "");
  select.addEventListener("change", () => commit(select.value || null));
  caption.append(text, select);
  wrapper.append(caption);

  return wrapper;
}

function createNullableEditor(
  wrapper: HTMLElement,
  label: string,
  value: JsonValue,
  commit: (value: JsonValue) => void,
  parameter: MetadataParameter,
): HTMLElement {
  const mode = createNullableMode(label, parameter);
  mode.value = value === null ? "null" : typeof value;
  const content = document.createElement("div");
  const render = (current: JsonValue): void => {
    content.replaceChildren();
    if (current !== null) {
      const editor = createGalleryValueEditor(label, current, commit, {
        ...parameter,
        nullable: false,
        type: typeof current,
      });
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

function createNullableMode(label: string, parameter: MetadataParameter): HTMLSelectElement {
  const mode = document.createElement("select");
  mode.setAttribute("aria-label", `${label} type`);
  for (const [type, caption] of [
    ["null", parameter.type === "optional" ? "Unset / truthy" : "Unset"],
    ["string", "Text"],
    ["number", "Number"],
    ["boolean", "Boolean"],
  ]) {
    if (type !== "null" && parameter.type !== "optional" && type !== parameter.type) {
      continue;
    }

    mode.add(new Option(caption, type));
  }

  return mode;
}

function createArrayEditor(
  wrapper: HTMLElement,
  label: string,
  value: JsonValue,
  commit: (value: JsonValue) => void,
  parameter: MetadataParameter,
): HTMLElement {
  const render = (): void => {
    wrapper.replaceChildren();
    for (const [index, item] of (value as JsonValue[]).entries()) {
      const row = document.createElement("div");
      row.className = "gallery-metadata-list-row";
      row.append(
        createGalleryValueEditor(
          `${label} ${index + 1}`,
          item,
          (next) => {
            (value as JsonValue[])[index] = next;
            commit(structuredClone(value));
          },
          parameter.reference === "field" ? { ...parameter, type: "string", nullable: false } : undefined,
        ),
      );
      const remove = button("Remove item", () => {
        (value as JsonValue[]).splice(index, 1);
        commit(structuredClone(value));
        render();
      });
      remove.setAttribute("aria-label", `Remove ${label} ${index + 1}`);
      row.append(remove);
      wrapper.append(row);
    }

    wrapper.append(
      button(`Add ${label}`, () => {
        const sample = (value as JsonValue[])[0];
        (value as JsonValue[]).push(structuredClone(sample ?? parameter.itemDefault ?? ""));
        commit(structuredClone(value));
        render();
      }),
    );
  };

  render();

  return wrapper;
}

function createObjectEditor(
  wrapper: HTMLElement,
  label: string,
  value: JsonValue,
  commit: (value: JsonValue) => void,
): HTMLElement {
  const object = value as Record<string, JsonValue>;

  for (const [key, item] of Object.entries(object)) {
    wrapper.append(
      createGalleryValueEditor(`${label} ${humanize(key)}`, item ?? null, (next) => {
        object[key] = next;
        commit(structuredClone(object));
      }),
    );
  }

  return wrapper;
}

function createScalarEditor(
  wrapper: HTMLElement,
  label: string,
  value: JsonValue,
  commit: (value: JsonValue) => void,
  parameter: MetadataParameter,
): HTMLElement {
  const caption = document.createElement("label");
  caption.className = "gallery-metadata-value__label";
  const text = document.createElement("span");
  text.textContent = label;
  const input = createScalarInput(value, parameter);

  input.setAttribute("aria-label", label);
  input.addEventListener("input", () => {
    if (
      input instanceof HTMLInputElement &&
      input.type === "number" &&
      (!input.validity.valid || !Number.isFinite(input.valueAsNumber))
    ) {
      return;
    }

    const next =
      input instanceof HTMLInputElement && input.type === "checkbox"
        ? input.checked
        : input instanceof HTMLInputElement && input.type === "number"
          ? input.valueAsNumber
          : parameter.nullable && input.value === ""
            ? null
            : input.value;
    commit(next);
  });
  caption.append(text, input);
  wrapper.append(caption);

  return wrapper;
}

function createScalarInput(value: JsonValue, parameter: MetadataParameter): HTMLInputElement | HTMLSelectElement {
  let input: HTMLInputElement | HTMLSelectElement;
  if (parameter.options) {
    input = document.createElement("select");
    for (const option of parameter.options) {
      input.add(new Option(option, option));
    }

    input.value = String(value ?? "");
  } else {
    input = document.createElement("input");
    input.type = typeof value === "boolean" ? "checkbox" : parameter.type === "number" ? "number" : "text";
    if (input.type === "checkbox") {
      input.checked = Boolean(value);
    } else {
      input.value = String(value ?? "");
    }

    if (input.type === "number") {
      input.step = String(parameter.step ?? "any");
      if (parameter.min !== undefined) {
        input.min = String(parameter.min);
      }

      if (parameter.max !== undefined) {
        input.max = String(parameter.max);
      }
    }
  }

  return input;
}
