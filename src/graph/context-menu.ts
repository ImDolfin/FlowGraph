import type { Point } from "../contracts/document.js";
import { element } from "../ui/dom.js";
import { menuPosition } from "./interactions/menus.js";

/** One definition addition or contextual command in the graph menu. */
export interface MenuEntry {
  /** Visible action name. */
  readonly label: string;
  /** Supporting definition key or command explanation. */
  readonly detail: string;
  /** Distinguishes catalog definitions from view commands. */
  readonly kind: "node" | "block" | "command";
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
    this.element = element(document, "div", "fg-graph-menu");
    this.element.hidden = true;
    this.element.dataset.graphContextMenu = "";
    this.element.dataset.graphMenu = "";
    this.element.setAttribute("role", "menu");
  }

  show(point: Point, groups: readonly MenuGroup[], empty: string, width: number, height: number): void {
    this.hide();
    const window = this.document.defaultView!;
    this.listeners = new window.AbortController();

    let count = 0;
    for (const group of groups) {
      const heading = element(this.document, "h3");
      heading.textContent = group.title;
      this.element.append(heading);
      for (const entry of group.entries) {
        count++;
        this.element.append(this.createEntry(entry));
      }
    }

    if (!count) {
      const label = element(this.document, "p");
      label.textContent = empty;
      this.element.append(label);
    }

    this.element.hidden = false;
    const position = menuPosition(point.x, point.y, width, height, this.element.offsetWidth, this.element.offsetHeight);
    this.element.style.left = `${position.left}px`;
    this.element.style.top = `${position.top}px`;
  }

  private createEntry(entry: MenuEntry): HTMLButtonElement {
    const button = element(this.document, "button");
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.disabled = entry.disabled ?? false;
    if (entry.kind === "command") {
      button.setAttribute("aria-label", entry.label);
    }

    button.dataset.definitionType = entry.detail;
    button.dataset.definitionKind = entry.kind;
    if (entry.inputPortId !== undefined) {
      button.dataset.inputPortId = entry.inputPortId;
    }

    const title = element(this.document, "span");
    title.textContent = entry.label;
    const detail = element(this.document, "small");
    detail.textContent = entry.detail;
    button.append(title, detail);

    button.addEventListener(
      "click",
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
