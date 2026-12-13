import { CSS_VALUE, DOM_EVENT, HTML_TAG, HTML_TAG_NAME, INPUT_TYPE, KEYBOARD_KEY } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_LINE_HEIGHT } from "./dom-hooks.js";
import { METADATA_NAMES, FIELD_CONTROL, VALUE_TYPE, type FieldSchema, type JsonValue } from "../../contracts/index.js";
import { JSON_PREVIEW_INDENT } from "../ui/dom.js";
import { displayValue, hasMetadata, multilineOptions } from "./metadata.js";
import { type ControlContext } from "./control-context.js";

const DEFAULT_JSON_TEXTAREA_ROWS = 5;

const EXPANDING_TEXTAREA_SELECTOR = `${HTML_TAG.textarea}[${FIELD_ATTRIBUTES.maximumRows}]`;

const FALLBACK_TEXTAREA_LINE_HEIGHT_PIXELS = 18;

const TEXTAREA_OVERFLOW = { scroll: CSS_VALUE.auto, hidden: "hidden" } as const;

/** Creates text or JSON controls with the declared multiline and commit rules. */
export function createTextControl(context: ControlContext): HTMLElement {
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
      return commit(input.value);
    }

    // Keep incomplete or invalid JSON out of the authored model.
    let parsed: JsonValue;
    try {
      parsed = JSON.parse(input.value) as JsonValue;
    } catch {
      options.error("Enter valid JSON.");
      return false;
    }

    return commit(parsed);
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
    // Convert row bounds to outer heights. The measured scroll height already includes padding.
    const minimum = Number(area.getAttribute(FIELD_ATTRIBUTES.minimumRows) ?? undefined) * line + padding + border,
      maximum = Number(area.getAttribute(FIELD_ATTRIBUTES.maximumRows) ?? undefined) * line + padding + border;
    // Reset the previous height before measuring so the area can shrink when text is removed.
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

/** Connects immediate or delayed events and retains rejected input for retry.
 * @param input Control whose value and commit events are observed.
 * @param field Field declaration selecting immediate or delayed commit behavior.
 * @param commit Reports whether the owner accepted the current input.
 */
export function bindCommit(input: HTMLInputElement | HTMLTextAreaElement, field: FieldSchema, commit: () => boolean): void {
  if (hasMetadata(field, METADATA_NAMES.DelayedProperty) || field.control === FIELD_CONTROL.json) {
    delayedBaselines.set(input, input.value);
    let committing = false;
    const save = () => {
      const { value } = input;
      const baseline = delayedBaselines.get(input);
      if (committing || input.disabled || value === baseline) {
        return;
      }

      // An accepted commit can redraw the field synchronously and set its authored baseline.
      committing = true;
      try {
        if (commit() && delayedBaselines.get(input) === baseline) {
          delayedBaselines.set(input, value);
        }
      } finally {
        committing = false;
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
