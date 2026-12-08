import { equalJson } from "../bindings/json-path.js";
import { createFieldControl, syncFieldControlBaseline, type FieldControlOptions } from "./controls.js";
import { hasMetadata } from "./metadata.js";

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
    this.element = document.createElement("div");
    this.element.className = "fg-field-view";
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
      this.element.closest<HTMLElement>("[data-inspector-group-disabled]")?.dataset.inspectorGroupDisabled === "true";

    for (const input of this.element.querySelectorAll<HTMLInputElement>("input,button,select,textarea")) {
      input.disabled =
        !this.current.enabled ||
        Boolean(this.current.unavailable) ||
        groupDisabled ||
        input.dataset.inspectorIntrinsicDisabled === "true";
      if (input.tagName !== "BUTTON") {
        input.required = Boolean(this.current.field.required);
      }
    }
  }

  private create(model: FieldViewModel): HTMLElement {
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
      ["text", "boolean", "number", "range", "json", "select"].includes(model.field.control) &&
      !hasMetadata(model.field, "EnumToggleButtons") &&
      !hasMetadata(model.field, "EnumPaging")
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

    const placeholder = document.createElement("div");
    placeholder.dataset.fieldViewPlaceholder = key;
    // Layout can inspect the next controls before the live control is moved into place.
    placeholder.append(this.views.get(key)!.element.cloneNode(true));

    return placeholder;
  }

  /** Resolves placeholders in an attached layout, preserving native focus when moveBefore is supported. */
  mount(container: HTMLElement): void {
    for (const placeholder of container.querySelectorAll<HTMLElement>("[data-field-view-placeholder]")) {
      const view = this.views.get(placeholder.dataset.fieldViewPlaceholder!);
      const parent = placeholder.parentElement;
      if (!view || !parent) {
        continue;
      }

      if (placeholder.firstElementChild) {
        syncScalar(view.element, placeholder.firstElementChild as HTMLElement);
      }

      const moveBefore = (parent as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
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

  if (["INPUT", "TEXTAREA", "SELECT"].includes(current.tagName)) {
    const input = current as HTMLInputElement;
    if (input.value !== nextValue) {
      input.value = nextValue;
    }

    if (current.tagName === "INPUT") {
      input.checked = nextChecked;
    }

    if (resetBaseline && current.tagName !== "SELECT") {
      syncFieldControlBaseline(input);
    }
  }

  for (const [index, node] of [...current.childNodes].entries()) {
    const replacement = next.childNodes[index];
    if (!replacement) {
      continue;
    }

    if (node.nodeType === 1 && replacement.nodeType === 1) {
      syncScalar(node as HTMLElement, replacement as HTMLElement, resetBaseline);
    } else if (node.nodeType === 3 && replacement.nodeType === 3 && node.textContent !== replacement.textContent) {
      node.textContent = replacement.textContent;
    }
  }
}
