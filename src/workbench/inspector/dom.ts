import { DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";

/** Creates inspector elements in the owning document realm. */
export class InspectorDom {
  /** Uses the document belonging to the mounted inspector. */
  constructor(private readonly document: Document) {}

  /** Creates a native element with the supplied inspector class. */
  element<K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] {
    const node = this.document.createElement(tag);
    node.className = className;
    return node;
  }

  /** Creates an inspector button with an explicit activation handler. */
  button(label: string, activate: () => void): HTMLButtonElement {
    const button = this.element(HTML_TAG.button);
    // An inspector embedded in a form must keep its actions from submitting that form.
    button.type = INPUT_TYPE.button;
    button.textContent = label;
    button.addEventListener(DOM_EVENT.click, activate);
    return button;
  }
}
