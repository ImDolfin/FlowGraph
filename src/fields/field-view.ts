import { DOM_BOOLEAN, HTML_TAG, HTML_TAG_NAME, VALUE_CONTROL_TAG_NAMES } from "../ui/runtime-values.js";
import { FIELD_CONTROL, type FieldControl } from "../contracts/fields.js";
import { FIELD_ATTRIBUTES, FIELD_SELECTORS, FIELD_CLASSES } from "./dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { equalJson } from "../bindings/json-path.js";
import { createFieldControl, syncFieldControlBaseline, type FieldControlOptions } from "./controls.js";
import { hasMetadata } from "./metadata.js";

const ELEMENT_NODE_TYPE = 1;
const TEXT_NODE_TYPE = 3;
const RETAINED_CONTROLS: readonly FieldControl[] = [
  FIELD_CONTROL.text,
  FIELD_CONTROL.boolean,
  FIELD_CONTROL.number,
  FIELD_CONTROL.range,
  FIELD_CONTROL.json,
  FIELD_CONTROL.select,
];

/** Pure inputs to a retained schema control. Context-sensitive callbacks are replaced on every update. */
export interface FieldViewModel extends FieldControlOptions {
  readonly enabled: boolean;
  readonly unavailable?: boolean;
}

/** Retains ordinary scalar controls across commits, including native focus, caret and composition state. */
export class FieldView {
  readonly element: HTMLElement;
  private current: FieldViewModel;
  private control: HTMLElement;

  constructor(document: Document, model: FieldViewModel) {
    this.current = model;
    this.element = document.createElement(HTML_TAG.div);
    this.element.className = FIELD_CLASSES.view;
    this.control = this.create(model);
    this.element.append(this.control);
    this.applyEnabled();
  }

  /** Applies a new view model without replacing compatible scalar controls or their event handlers. */
  update(model: FieldViewModel): void {
    const previous = this.current;
    this.current = model;

    if (
      !equalJson(previous.field, model.field) ||
      !equalJson(previous.items, model.items) ||
      !equalJson(previous.value, model.value)
    ) {
      const next = this.create(model);
      if (this.scalar(model) && equalJson(previous.field, model.field)) {
        // Reset delayed edit tracking only when the authored value changes. Option updates keep that baseline.
        syncScalar(this.control, next, !equalJson(previous.value, model.value));
      } else {
        this.control.replaceWith(next);
        this.control = next;
      }
    }

    this.applyEnabled();
  }

  /** Applies group editability after the retained control has joined the current layout. */
  applyEnabled(): void {
    const groupDisabled =
      this.element.closest<HTMLElement>(FIELD_SELECTORS.groupDisabled)?.getAttribute(FIELD_ATTRIBUTES.groupDisabled) ===
      DOM_BOOLEAN.true;

    for (const input of this.element.querySelectorAll<HTMLInputElement>(FIELD_SELECTORS.disableViewControls)) {
      input.disabled =
        !this.current.enabled ||
        Boolean(this.current.unavailable) ||
        groupDisabled ||
        input.getAttribute(FIELD_ATTRIBUTES.intrinsicDisabled) === DOM_BOOLEAN.true;
      if (input.tagName !== HTML_TAG_NAME.button) {
        input.required = Boolean(this.current.field.required);
      }
    }
  }

  private create(model: FieldViewModel): HTMLElement {
    // Retained event listeners read from the latest model, including reordered choices.
    const currentItems = () => this.current.items;
    return createFieldControl(this.element.ownerDocument, {
      ...model,
      get items() {
        return currentItems();
      },
      commit: (value) => this.current.commit(value),
      error: (message) => this.current.error(message),
    });
  }

  private scalar(model: FieldViewModel): boolean {
    return (
      RETAINED_CONTROLS.includes(model.field.control) &&
      !hasMetadata(model.field, METADATA_NAMES.EnumToggleButtons) &&
      !hasMetadata(model.field, METADATA_NAMES.EnumPaging)
    );
  }
}

/** Places retained field controls into newly composed layouts without removing focused controls first. */
export class FieldViewPool {
  private readonly views = new Map<string, FieldView>();
  private readonly used = new Set<string>();

  begin(): void {
    this.used.clear();
  }

  /** Returns a detached placeholder; the live control is moved only after the new layout is connected. */
  control(document: Document, key: string, model: FieldViewModel): HTMLElement {
    this.used.add(key);
    const previous = this.views.get(key);
    if (previous) {
      previous.update(model);
    } else {
      this.views.set(key, new FieldView(document, model));
    }

    const placeholder = document.createElement(HTML_TAG.div);
    placeholder.setAttribute(FIELD_ATTRIBUTES.viewPlaceholder, key);
    // Layout can inspect the next controls before the live control is moved into place.
    placeholder.append(this.views.get(key)!.element.cloneNode(true));

    return placeholder;
  }

  /** Resolves placeholders in an attached layout, preserving native focus when moveBefore is supported. */
  mount(container: HTMLElement): void {
    for (const placeholder of container.querySelectorAll<HTMLElement>(FIELD_SELECTORS.viewPlaceholder)) {
      const view = this.views.get(placeholder.getAttribute(FIELD_ATTRIBUTES.viewPlaceholder)!);
      const parent = placeholder.parentElement;
      if (!view || !parent) {
        continue;
      }

      // Copy the attributes applied by layout before swapping in the live control.
      if (placeholder.firstElementChild) {
        syncScalar(view.element, placeholder.firstElementChild as HTMLElement);
      }

      const moveBefore = (parent as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
      // Moving between connected parents preserves native focus when the browser supports it.
      if (moveBefore && view.element.isConnected && parent.isConnected) {
        moveBefore.call(parent, view.element, placeholder);
      } else {
        parent.insertBefore(view.element, placeholder);
      }

      placeholder.remove();
      view.applyEnabled();
    }
  }

  /** Commits a composed layout before retiring old containers. */
  commit(container: HTMLElement, previousChildren: readonly ChildNode[]): void {
    this.mount(container);

    // A retained view may have been a direct child in both layouts. Skip it when clearing the old children.
    const retained = new Set([...this.views.values()].map((view) => view.element));
    for (const child of previousChildren) {
      if (!retained.has(child as HTMLElement)) {
        child.remove();
      }
    }

    for (const key of this.views.keys()) {
      if (!this.used.has(key)) {
        this.views.delete(key);
      }
    }
  }

  dispose(): void {
    this.views.clear();
    this.used.clear();
  }
}

function syncScalar(current: HTMLElement, next: HTMLElement, resetBaseline = false): void {
  const nextValue = (next as HTMLInputElement).value,
    nextChecked = (next as HTMLInputElement).checked;
  if (current.tagName !== next.tagName || current.childNodes.length !== next.childNodes.length) {
    current.replaceChildren(...next.childNodes);
  }

  syncAttributes(current, next);

  if (VALUE_CONTROL_TAG_NAMES.includes(current.tagName)) {
    const input = current as HTMLInputElement;
    // Reassigning the same value can disturb the caret in a retained input.
    if (input.value !== nextValue) {
      input.value = nextValue;
    }

    if (current.tagName === HTML_TAG_NAME.input) {
      input.checked = nextChecked;
    }

    if (resetBaseline && current.tagName !== HTML_TAG_NAME.select) {
      syncFieldControlBaseline(input);
    }
  }

  // Compatible children are paired by position to keep the live nodes and their event listeners.
  for (const [index, node] of [...current.childNodes].entries()) {
    const replacement = next.childNodes[index];
    if (!replacement) {
      continue;
    }

    if (node.nodeType === ELEMENT_NODE_TYPE && replacement.nodeType === ELEMENT_NODE_TYPE) {
      syncScalar(node as HTMLElement, replacement as HTMLElement, resetBaseline);
    } else if (
      node.nodeType === TEXT_NODE_TYPE &&
      replacement.nodeType === TEXT_NODE_TYPE &&
      node.textContent !== replacement.textContent
    ) {
      node.textContent = replacement.textContent;
    }
  }
}

function syncAttributes(current: HTMLElement, next: HTMLElement): void {
  for (const attribute of [...current.attributes]) {
    if (!next.hasAttribute(attribute.name)) {
      current.removeAttribute(attribute.name);
    }
  }

  for (const attribute of [...next.attributes]) {
    if (current.getAttribute(attribute.name) !== attribute.value) {
      current.setAttribute(attribute.name, attribute.value);
    }
  }
}
