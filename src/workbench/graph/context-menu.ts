import { ARIA_ATTRIBUTE, ARIA_ROLE, DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";
import { ELEMENT_KIND, type Point } from "../../contracts/index.js";
import { element } from "../ui/dom.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES } from "./dom-hooks.js";
import { menuPosition } from "./interactions/menus.js";

/** Distinguishes creation entries and graph commands. */
export const MENU_ENTRY_KIND = Object.freeze({
  node: ELEMENT_KIND.node,
  block: ELEMENT_KIND.block,
  command: "command",
} as const);

/** One definition addition or contextual command in the graph menu. */
export interface MenuEntry {
  /** Visible action name. */
  readonly label: string;
  /** Supporting definition key or command explanation. */
  readonly detail: string;
  /** Distinguishes catalog definitions from view commands. */
  readonly kind: (typeof MENU_ENTRY_KIND)[keyof typeof MENU_ENTRY_KIND];
  /** Optional input chosen when creating a connected node. */
  readonly inputPortId?: string;
  /** Whether the action is currently unavailable. */
  readonly disabled?: boolean;
  /** Executes the action after this menu retires. */
  readonly run: () => void;
}

export interface MenuGroup {
  readonly title: string;
  readonly entries: readonly MenuEntry[];
}

/** Owns one transient definition menu and retires all of its callbacks together. */
export class GraphContextMenu {
  readonly element: HTMLElement;
  private listeners: AbortController | null = null;
  constructor(private readonly document: Document) {
    this.element = element(document, HTML_TAG.div, GRAPH_DOM_CLASSES.contextMenu);
    this.element.hidden = true;
    this.element.setAttribute(GRAPH_DOM_ATTRIBUTES.contextMenu, "");
    this.element.dataset.graphMenu = "";
    this.element.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.menu);
  }

  show(point: Point, groups: readonly MenuGroup[], empty: string, width: number, height: number): void {
    this.hide();
    const window = this.document.defaultView!;
    this.listeners = new window.AbortController();

    let count = 0;
    for (const group of groups) {
      const heading = element(this.document, HTML_TAG.h3);
      heading.textContent = group.title;
      this.element.append(heading);
      for (const entry of group.entries) {
        count++;
        this.element.append(this.createEntry(entry));
      }
    }

    if (!count) {
      const label = element(this.document, HTML_TAG.p);
      label.textContent = empty;
      this.element.append(label);
    }

    // Show the menu before reading its size for edge clamping.
    this.element.hidden = false;
    const position = menuPosition(point.x, point.y, width, height, this.element.offsetWidth, this.element.offsetHeight);
    this.element.style.left = `${position.left}px`;
    this.element.style.top = `${position.top}px`;
  }

  private createEntry(entry: MenuEntry): HTMLButtonElement {
    const button = element(this.document, HTML_TAG.button);
    button.type = INPUT_TYPE.button;
    button.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.menuitem);
    button.disabled = entry.disabled ?? false;
    if (entry.kind === MENU_ENTRY_KIND.command) {
      button.setAttribute(ARIA_ATTRIBUTE.label, entry.label);
    }

    button.dataset.definitionType = entry.detail;
    button.dataset.definitionKind = entry.kind;
    if (entry.inputPortId !== undefined) {
      button.dataset.inputPortId = entry.inputPortId;
    }

    const title = element(this.document, HTML_TAG.span);
    title.textContent = entry.label;
    const detail = element(this.document, HTML_TAG.small);
    detail.textContent = entry.detail;
    button.append(title, detail);

    button.addEventListener(
      DOM_EVENT.click,
      (event) => {
        event.stopPropagation();
        this.hide();
        entry.run();
      },
      { once: true, signal: this.listeners!.signal },
    );

    return button;
  }

  hide(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.element.hidden = true;
    this.element.replaceChildren();
  }
}
