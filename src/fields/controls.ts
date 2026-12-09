import { ARIA_ATTRIBUTE, ARIA_ROLE, DOM_BOOLEAN, DOM_EVENT, HTML_TAG, INPUT_TYPE, TAB_INDEX } from "../ui/runtime-values.js";
import { FIELD_CLASSES } from "./dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { FIELD_CONTROL } from "../contracts/fields.js";
import { isTextAlignment } from "../ui/dom.js";
import { displayValue, getFirstMetadataEntry, hasMetadata } from "./metadata.js";
import { type FieldControlOptions, fieldControlContext, type ControlContext } from "./control-context.js";
import { createNumericControl } from "./numeric-control.js";
import { createChoiceControl } from "./choice-control.js";
import { createStringListControl, createStringMapControl } from "./collection-control.js";
import { createTextControl } from "./text-control.js";
export type { FieldControlOptions } from "./control-context.js";
export { resizeMultilineControls } from "./text-control.js";
export { syncFieldControlBaseline } from "./text-control.js";

const DISPLAY_FONT_SIZE_LIMIT = 96;

const DISPLAY_WHITE_SPACE = { preserve: "pre-wrap", normal: "normal" } as const;

/** Creates a schema control without applying defaults or changing authored values on render. */
export function createFieldControl(document: Document, options: FieldControlOptions): HTMLElement {
  const context = fieldControlContext(document, options);
  const { field } = context;
  // DisplayAsString takes precedence over the underlying editor control.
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
