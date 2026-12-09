import { PANEL_KIND, PANEL_ROLE, type PanelSchema } from "../contracts/panels.js";
import { element as createElement } from "../ui/dom.js";
import {
  ARIA_ATTRIBUTE,
  ARIA_ROLE,
  DOM_EVENT,
  HTML_TAG,
  INPUT_TYPE,
  KEYBOARD_KEY,
  TAB_INDEX,
  TAB_NAVIGATION_KEYS,
} from "../ui/runtime-values.js";
import { WORKBENCH_ACTION, WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS, type WorkbenchAction } from "./dom-hooks.js";
import { createPanelShell, type PanelElements } from "./panel-shell.js";
import { initialPanel, type MutableUiState } from "./storage.js";

const PANEL_ID_AFFIX = "-panel-";

/** Owns panel shell identity, visibility and shared tab chrome. */
export class WorkbenchPanelShells {
  private readonly panels = new Map<string, PanelElements>();
  private nextPanelId = 0;

  /** Uses one workspace and its instance-local geometry and visibility state. */
  constructor(
    private readonly document: Document,
    private readonly workspace: HTMLElement,
    private readonly ui: MutableUiState,
    private readonly prefix: string,
    private readonly retirePanelContents: (id: string) => void,
    private readonly activate: (id: string) => void,
  ) {}

  /** Iterates mounted shell regions in insertion order. */
  values(): IterableIterator<PanelElements> {
    return this.panels.values();
  }

  /** Releases shell references after the root has been removed. */
  clear(): void {
    this.panels.clear();
  }

  /** Reconciles the shell for each accepted schema panel. */
  sync(definitions: readonly PanelSchema[]): void {
    const ids = new Set(definitions.map((panel) => panel.id));
    this.removeObsoletePanels(ids);
    for (const definition of definitions) {
      if (!this.ui.panels.has(definition.id)) {
        this.ui.panels.set(definition.id, initialPanel(definition));
        this.ui.panelOrder.push(definition.id);
      }

      let elements = this.panels.get(definition.id);
      // Reuse the shell and its location when a schema change only calls for replacing the view.
      if (elements && panelContentKind(elements.definition) !== panelContentKind(definition)) {
        this.retirePanelContents(definition.id);
      }

      if (!elements) {
        const titleId = `${this.prefix}${PANEL_ID_AFFIX}${++this.nextPanelId}`;
        const section = createPanelShell(this.document, definition, titleId);
        elements = section;
        this.panels.set(definition.id, elements);
        this.workspace.append(elements.element);
      } else {
        elements = { ...elements, definition };
        this.panels.set(definition.id, elements);
      }

      elements.header.querySelector(HTML_TAG.h2)!.textContent = definition.tabGroup?.title ?? definition.title;
      elements.header
        .querySelector(`[${WORKBENCH_ATTRIBUTE.action}=${WORKBENCH_ACTION.hidePanel}]`)!
        .setAttribute(ARIA_ATTRIBUTE.label, `Hide ${definition.title}`);
      const role = definition.kind === PANEL_KIND.builtin ? definition.role : PANEL_KIND.custom;
      elements.element.setAttribute(WORKBENCH_ATTRIBUTE.panelRole, role);
      elements.element.setAttribute(ARIA_ATTRIBUTE.label, definition.title);
    }
  }

  private removeObsoletePanels(ids: ReadonlySet<string>): void {
    for (const [id, elements] of this.panels) {
      if (!ids.has(id)) {
        this.retirePanelContents(id);
        elements.element.remove();
        this.panels.delete(id);
        this.ui.panels.delete(id);
      }
    }

    this.ui.panelOrder = this.ui.panelOrder.filter((id) => ids.has(id));
  }

  /** Updates visibility for the full shell after the caller has retired its gesture. */
  setVisible(id: string, visible: boolean, beforeChange: () => void): void {
    this.panel(id);
    if (typeof visible !== "boolean") {
      throw new TypeError("Panel visibility must be boolean.");
    }

    beforeChange();

    const group = this.panel(id).definition.tabGroup;
    if (group && visible) {
      this.setActiveTab(group.id, id);
    }

    for (const member of this.groupMembers(id)) {
      this.ui.panels.get(member.definition.id)!.visible = visible;
    }
  }

  /** Restores declaration order and original geometry. */
  resetLayout(definitions: readonly PanelSchema[]): void {
    this.ui.panelOrder = definitions.map((panel) => panel.id);
    for (const definition of definitions) {
      this.ui.panels.get(definition.id)!.layout = initialPanel(definition).layout;
    }
  }

  /** Applies the schema's default visibility to each shell. */
  restoreVisibility(): void {
    for (const panel of this.panels.values()) {
      this.ui.panels.get(panel.definition.id)!.visible = panel.definition.visible !== false;
    }
  }

  /** Identifies the graph panel that fills the space between docked panels. */
  isCentral(id: string): boolean {
    const panel = this.panel(id),
      layout = this.ui.panels.get(id)!.layout;
    return (
      panel.definition.kind === PANEL_KIND.builtin &&
      panel.definition.role === PANEL_ROLE.graph &&
      panel.definition.dock === undefined &&
      layout.autoPosition &&
      layout.dockTo === null
    );
  }

  private groupMembers(id: string): PanelElements[] {
    const panel = this.panel(id),
      group = panel.definition.tabGroup;
    return group
      ? this.ui.panelOrder.map((key) => this.panel(key)).filter((candidate) => candidate.definition.tabGroup?.id === group.id)
      : [panel];
  }

  /** Returns the panel that owns its tab group's geometry. */
  groupLeader(id: string): string {
    return this.groupMembers(id)[0]!.definition.id;
  }

  /** Resolves the selected member of a shell, falling back to its first tab. */
  activePanel(id: string): string {
    const group = this.panel(id).definition.tabGroup;
    if (!group) {
      return id;
    }

    // A saved selection can outlive a schema change. Resolve it against the current members.
    const members = this.groupMembers(id),
      active = Object.hasOwn(this.ui.activeTabs, group.id) ? this.ui.activeTabs[group.id] : undefined;
    return members.find((member) => member.definition.id === active)?.definition.id ?? members[0]!.definition.id;
  }

  private setActiveTab(group: string, id: string): void {
    Object.defineProperty(this.ui.activeTabs, group, {
      value: id,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  /** Copies group geometry and visibility and updates each tablist. */
  synchronizeGroups(): void {
    for (const [id, panel] of this.panels) {
      const group = panel.definition.tabGroup;
      if (!group) {
        panel.header.querySelector(`.${WORKBENCH_CLASS.panelTabs}`)?.remove();
        continue;
      }

      // Each tab has a separate shell, with visibility and geometry copied from the group leader.
      const members = this.groupMembers(id),
        leader = this.ui.panels.get(members[0]!.definition.id)!;
      if (id !== members[0]!.definition.id) {
        const state = this.ui.panels.get(id)!;
        state.layout = { ...leader.layout };
        state.visible = leader.visible;
      }

      const active = this.activePanel(id);
      this.setActiveTab(group.id, active);
      const tabs = this.ensureGroupTabs(panel, group.title, members);
      for (const tab of tabs.querySelectorAll<HTMLButtonElement>(HTML_TAG.button)) {
        const selected = tab.getAttribute(WORKBENCH_ATTRIBUTE.panelTab) === active;
        tab.setAttribute(ARIA_ATTRIBUTE.selected, String(selected));
        // Tab enters the group at the current member. Arrow keys move within the group.
        tab.tabIndex = selected ? TAB_INDEX.inOrder : TAB_INDEX.programmaticOnly;
      }
    }
  }

  private ensureGroupTabs(panel: PanelElements, title: string, members: PanelElements[]): HTMLElement {
    let tabs = panel.header.querySelector<HTMLElement>(`.${WORKBENCH_CLASS.panelTabs}`);
    // Keep the tab buttons while their labels and order match to avoid losing keyboard focus.
    const key = JSON.stringify(members.map((member) => [member.definition.id, member.definition.title]));
    if (!tabs || tabs.getAttribute(WORKBENCH_ATTRIBUTE.tabMembers) !== key) {
      tabs?.remove();
      tabs = this.element(HTML_TAG.div, WORKBENCH_CLASS.panelTabs);
      tabs.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tablist);
      tabs.setAttribute(ARIA_ATTRIBUTE.label, title);
      tabs.setAttribute(WORKBENCH_ATTRIBUTE.tabMembers, key);
      for (const member of members) {
        const tab = this.button(member.definition.title, WORKBENCH_ACTION.activateTab);
        tab.setAttribute(WORKBENCH_ATTRIBUTE.panelTab, member.definition.id);
        tab.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tab);
        tab.addEventListener(DOM_EVENT.keydown, (event) => this.handleTabKey(event, members, member));
        tabs.append(tab);
      }

      panel.header.insertBefore(tabs, panel.header.querySelector(HTML_TAG.button));
    }

    return tabs;
  }

  private handleTabKey(event: KeyboardEvent, members: PanelElements[], member: PanelElements): void {
    if (!TAB_NAVIGATION_KEYS.includes(event.key)) {
      return;
    }

    event.preventDefault();
    const index = members.findIndex((candidate) => candidate.definition.id === member.definition.id);
    // Adding the count before taking the remainder wraps a left arrow from index zero to the last tab.
    const next =
      event.key === KEYBOARD_KEY.home
        ? 0
        : event.key === KEYBOARD_KEY.end
          ? members.length - 1
          : (index + (event.key === KEYBOARD_KEY.arrowLeft ? -1 : 1) + members.length) % members.length;

    this.activate(members[next]!.definition.id);
    // Activation can reveal another member's shell. Focus its corresponding button after the switch.
    this.panel(members[next]!.definition.id)
      .header.querySelector<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.panelTab}="${CSS.escape(members[next]!.definition.id)}"]`)
      ?.focus();
  }

  /** Returns the mounted shell for a known panel ID. */
  panel(id: string): PanelElements {
    const panel = this.panels.get(id);
    if (!panel) {
      throw new TypeError("Unknown panel ID.");
    }

    return panel;
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
    return createElement(this.document, tag, className);
  }

  private button(text: string, action: WorkbenchAction): HTMLButtonElement {
    const button = this.element(HTML_TAG.button);
    button.type = INPUT_TYPE.button;
    button.textContent = text;
    button.setAttribute(WORKBENCH_ATTRIBUTE.action, action);
    return button;
  }
}

function panelContentKind(definition: PanelSchema): string {
  return definition.kind === PANEL_KIND.custom ? PANEL_KIND.custom : definition.role;
}

/** Validates the shell's unique identities and single graph role. */
export function checkPanelDefinitions(definitions: readonly PanelSchema[]): void {
  const ids = new Set<string>();
  let graphCount = 0;
  for (const panel of definitions) {
    if (!panel.id || typeof panel.id !== "string" || ids.has(panel.id)) {
      throw new TypeError("Panel IDs must be nonempty and unique.");
    }

    ids.add(panel.id);
    if (panel.tabGroup && (!panel.tabGroup.id || !panel.tabGroup.title)) {
      throw new TypeError("Tab groups need nonempty identities and titles.");
    }

    if (panel.kind === PANEL_KIND.builtin && panel.role === PANEL_ROLE.graph) {
      graphCount++;
    }
  }

  if (graphCount > 1) {
    throw new TypeError("A workbench supports at most one graph panel.");
  }
}
