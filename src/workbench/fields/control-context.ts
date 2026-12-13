import { ARIA_ATTRIBUTE, DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";
import type { FieldSchema, OptionItem, JsonValue } from "../../contracts/index.js";

/** Inputs to one detached field control; commits always return through its model owner. */
export interface FieldControlOptions {
  readonly field: FieldSchema;
  readonly value: JsonValue | undefined;
  readonly items?: readonly OptionItem[];
  /** Sends numeric input to an owner that applies normalized field rules. */
  readonly rawNumber?: boolean;
  /** Commits through the field owner.
   * @param value Proposed authored input.
   * @returns True for an applied or unchanged input, false to retain it for retry.
   */
  readonly commit: (value: JsonValue) => boolean;
  readonly error: (message: string) => void;
}

/** Creates element and commit helpers for one field's owning document. */
export function fieldControlContext(document: Document, options: FieldControlOptions) {
  const { field, value, commit } = options;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "") => {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  };

  const button = (label: string, activate: () => void) => {
    const node = element(HTML_TAG.button);
    // Controls can be mounted inside a host form. These buttons handle only their own action.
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

/** Dependencies shared by one field's control builders. */
export type ControlContext = ReturnType<typeof fieldControlContext>;
