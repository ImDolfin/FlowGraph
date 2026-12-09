import { HTML_TAG, ARIA_ATTRIBUTE, INPUT_TYPE, DOM_EVENT } from "../ui/runtime-values.js";

/** Creates panel controls in the mounted document realm. */
export class PanelDom {
  /** Uses the panel's owning document. */
  constructor(private readonly document: Document) {}

  /** Creates a native element in the panel document. */
  element<K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] {
    const element = this.document.createElement(tag);
    element.className = className;

    return element;
  }

  /** Creates an accessible panel button with an explicit activation handler. */
  button(label: string, activate: () => void): HTMLButtonElement {
    const button = this.element(HTML_TAG.button);
    // Keep panel actions from submitting an enclosing host form.
    button.type = INPUT_TYPE.button;
    button.textContent = label;
    button.setAttribute(ARIA_ATTRIBUTE.label, label);
    button.addEventListener(DOM_EVENT.click, activate);

    return button;
  }
}
