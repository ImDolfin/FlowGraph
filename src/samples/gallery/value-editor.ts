import { GALLERY_CLASS } from "./dom-hooks.js";
import { HTML_TAG, INPUT_TYPE, DOM_EVENT, ARIA_ATTRIBUTE } from "../../workbench/index.js";
import { VALUE_TYPE, type JsonValue } from "../../contracts/index.js";
import { GALLERY_PARAMETER, type GalleryParameter as MetadataParameter } from "./types.js";

/** Creates labeled typed controls, including structured options and nullable condition values. */
export function createGalleryValueEditor(
  label: string,
  value: JsonValue,
  commit: (value: JsonValue) => void,
  parameter: MetadataParameter = { label, type: typeof value },
): HTMLElement {
  const wrapper = document.createElement(HTML_TAG.div);
  wrapper.className = GALLERY_CLASS.metadataValue;
  // Nullable field references use an unset choice within the list of IDs.
  if (parameter.reference === GALLERY_PARAMETER.fieldReference && parameter.nullable && !Array.isArray(value)) {
    return createReferenceEditor(wrapper, label, value, commit, parameter);
  }

  if (parameter.nullable && (parameter.type === GALLERY_PARAMETER.optional || parameter.type === VALUE_TYPE.number)) {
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
  const element = document.createElement(HTML_TAG.button);
  element.type = INPUT_TYPE.button;
  element.className = GALLERY_CLASS.secondaryButton;
  element.textContent = label;
  element.addEventListener(DOM_EVENT.click, action);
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
  const caption = document.createElement(HTML_TAG.label);
  caption.className = GALLERY_CLASS.metadataValueLabel;
  const text = document.createElement(HTML_TAG.span);
  text.textContent = label;
  const select = document.createElement(HTML_TAG.select);
  select.setAttribute(ARIA_ATTRIBUTE.label, label);
  select.add(new Option("Unset", ""));
  for (const option of parameter.options ?? []) {
    if (option) {
      select.add(new Option(option, option));
    }
  }

  select.value = String(value ?? "");
  select.addEventListener(DOM_EVENT.change, () => commit(select.value || null));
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
  mode.value = value === null ? VALUE_TYPE.null : typeof value;
  const content = document.createElement(HTML_TAG.div);
  const render = (current: JsonValue): void => {
    content.replaceChildren();
    // The mode control owns nullability. Its nested editor handles the concrete value.
    if (current !== null) {
      const editor = createGalleryValueEditor(label, current, commit, {
        ...parameter,
        nullable: false,
        type: typeof current,
      });
      editor.querySelector(`.${GALLERY_CLASS.metadataValueLabel} > span`)?.remove();
      content.append(editor);
    }
  };

  mode.addEventListener(DOM_EVENT.change, () => {
    // Start the newly selected type with a value its nested control can display.
    value = mode.value === VALUE_TYPE.null
      ? null
      : mode.value === VALUE_TYPE.boolean ? true : mode.value === VALUE_TYPE.number ? 0 : "";
    commit(value);
    render(value);
  });
  const caption = document.createElement(HTML_TAG.label);
  caption.className = GALLERY_CLASS.metadataValueLabel;
  const text = document.createElement(HTML_TAG.span);
  text.textContent = label;
  caption.append(text, mode);
  wrapper.append(caption, content);
  render(value);
  return wrapper;
}

function createNullableMode(label: string, parameter: MetadataParameter): HTMLSelectElement {
  const mode = document.createElement(HTML_TAG.select);
  mode.setAttribute(ARIA_ATTRIBUTE.label, `${label} type`);
  for (const [type, caption] of [
    [VALUE_TYPE.null, parameter.type === GALLERY_PARAMETER.optional ? "Unset / truthy" : "Unset"],
    [VALUE_TYPE.string, "Text"],
    [VALUE_TYPE.number, "Number"],
    [VALUE_TYPE.boolean, "Boolean"],
  ]) {
    if (type !== VALUE_TYPE.null && parameter.type !== GALLERY_PARAMETER.optional && type !== parameter.type) {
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
      const row = document.createElement(HTML_TAG.div);
      row.className = GALLERY_CLASS.metadataListRow;
      row.append(
        createGalleryValueEditor(
          `${label} ${index + 1}`,
          item,
          (next) => {
            (value as JsonValue[])[index] = next;
            // The row keeps editing its local array while the caller receives a detached snapshot.
            commit(structuredClone(value));
          },
          parameter.reference === GALLERY_PARAMETER.fieldReference
            ? { ...parameter, type: VALUE_TYPE.string, nullable: false }
            : undefined,
        ),
      );
      const remove = button("Remove item", () => {
        (value as JsonValue[]).splice(index, 1);
        commit(structuredClone(value));
        // Rebuild rows to bind callbacks to their shifted array indices.
        render();
      });
      remove.setAttribute(ARIA_ATTRIBUTE.label, `Remove ${label} ${index + 1}`);
      row.append(remove);
      wrapper.append(row);
    }

    wrapper.append(
      button(`Add ${label}`, () => {
        // Copy an existing item when possible to preserve the shape of structured values.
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
  const caption = document.createElement(HTML_TAG.label);
  caption.className = GALLERY_CLASS.metadataValueLabel;
  const text = document.createElement(HTML_TAG.span);
  text.textContent = label;
  const input = createScalarInput(value, parameter);

  input.setAttribute(ARIA_ATTRIBUTE.label, label);
  input.addEventListener(DOM_EVENT.input, () => {
    // Keep the last committed number while the input is empty, incomplete or out of range.
    if (
      input instanceof HTMLInputElement &&
      input.type === INPUT_TYPE.number &&
      (!input.validity.valid || !Number.isFinite(input.valueAsNumber))
    ) {
      return;
    }

    const next =
      input instanceof HTMLInputElement && input.type === INPUT_TYPE.checkbox
        ? input.checked
        : input instanceof HTMLInputElement && input.type === INPUT_TYPE.number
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
    input = document.createElement(HTML_TAG.select);
    for (const option of parameter.options) {
      input.add(new Option(option, option));
    }

    input.value = String(value ?? "");
  } else {
    input = document.createElement(HTML_TAG.input);
    input.type = typeof value === "boolean" ? "checkbox" : parameter.type === VALUE_TYPE.number ? "number" : "text";
    if (input.type === INPUT_TYPE.checkbox) {
      input.checked = Boolean(value);
    } else {
      input.value = String(value ?? "");
    }

    if (input.type === INPUT_TYPE.number) {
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
