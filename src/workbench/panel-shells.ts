import { PANEL_KIND, PANEL_ROLE, type PanelSchema } from "../contracts/index.js";
import { element as createElement } from "./ui/dom.js";
import {
  ARIA_ATTRIBUTE,
  ARIA_ROLE,
  DOM_EVENT,
  HTML_TAG,
  INPUT_TYPE,
  KEYBOARD_KEY,
  TAB_INDEX,
  TAB_NAVIGATION_KEYS,
} from "./ui/runtime-values.js";
import { WORKBENCH_ACTION, WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS, type WorkbenchAction } from "./dom-hooks.js";
import { buildReorderedPanelKeys } from "./layout/panel-order.js";
import type { Rect } from "./layout/panel-layout-placement.js";
import { DOCK_PLACEMENT } from "./layout/types.js";
import { createPanelShell, type PanelElements } from "./panel-shell.js";
import { initialPanel, usesCentralCanvas, type MutableUiState } from "./storage.js";

const PANEL_ID_AFFIX = "-panel-";

/** Owns panel shell identity, visibility and shared tab chrome. */
export class WorkbenchPanelShells {
  private readonly panels = new Map<string, PanelElements>();
  private nextPanelId = 0;
  private nextGroupId = 0;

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
      if (usesCentralCanvas(definition)) {
        this.ui.panels.get(definition.id)!.tabGroupId = null;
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

    const group = this.ui.panels.get(id)!.tabGroupId;
    if (group !== null && visible) {
      this.ui.activeTabs[group] = id;
    }

    for (const member of this.groupIds(id)) {
      this.ui.panels.get(member)!.visible = visible;
    }
  }

  /** Restores declaration order, groups and original geometry. */
  resetLayout(definitions: readonly PanelSchema[]): void {
    this.ui.panelOrder = definitions.map((panel) => panel.id);
    for (const definition of definitions) {
      const state = this.ui.panels.get(definition.id)!;
      const defaults = initialPanel(definition);
      state.layout = defaults.layout;
      state.tabGroupId = defaults.tabGroupId;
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
    return usesCentralCanvas(panel.definition) && layout.autoPosition && layout.dockTo === null;
  }

  /** Returns the current members of a known panel's window in tab order. */
  groupIds(id: string): string[] {
    this.panel(id);
    const group = this.ui.panels.get(id)!.tabGroupId;
    return group === null ? [id] : this.ui.panelOrder.filter((key) => this.ui.panels.get(key)!.tabGroupId === group);
  }

  /** Returns the panel that owns its tab group's geometry. */
  groupLeader(id: string): string {
    return this.groupIds(id)[0]!;
  }

  /** Resolves the selected member of a shell, falling back to its first tab. */
  activePanel(id: string): string {
    this.panel(id);
    const group = this.ui.panels.get(id)!.tabGroupId;
    if (group === null) {
      return id;
    }

    // A saved selection can outlive a schema change. Resolve it against the current members.
    const members = this.groupIds(id);
    const active = this.ui.activeTabs[group];
    return members.includes(active) ? active : members[0]!;
  }

  /** Checks whether a window can participate in tab transfers. */
  canTransfer(id: string): boolean {
    return this.groupIds(id).every((member) => !usesCentralCanvas(this.panel(member).definition));
  }

  /** Checks the IDs and central canvas restriction before changing window membership. */
  checkTransfer(...ids: string[]): void {
    if (ids.some((id) => !this.panels.has(id))) {
      throw new RangeError("Unknown panel ID.");
    }

    if (ids.some((id) => !this.canTransfer(id))) {
      throw new TypeError("The central graph canvas cannot change tab groups.");
    }
  }

  /** Inserts a source window after the destination's tabs and selects the requested source member. */
  merge(sourceId: string, targetId: string): boolean {
    const source = this.groupIds(sourceId);
    const target = this.groupIds(targetId);
    if (source.includes(targetId)) {
      return false;
    }

    const destination = this.ui.panels.get(target[0]!)!;
    const group = destination.tabGroupId ?? this.createGroupId();
    const order = this.ui.panelOrder.filter((id) => !source.includes(id));
    order.splice(order.indexOf(target.at(-1)!) + 1, 0, ...source);
    this.ui.panelOrder = order;
    destination.tabGroupId = group;
    for (const id of source) {
      this.ui.panels.get(id)!.tabGroupId = group;
    }

    this.ui.activeTabs[group] = sourceId;
    return true;
  }

  /** Gives one tab its own floating rectangle, retaining the original window's slot. */
  detach(id: string, rect: Rect): void {
    const members = this.groupIds(id);
    const state = this.ui.panels.get(id)!;
    if (members.length > 1 && members[0] === id) {
      const next = members[1]!;
      this.ui.panelOrder = buildReorderedPanelKeys(this.ui.panelOrder, next, id, DOCK_PLACEMENT.before);
      this.ui.panels.get(next)!.layout = { ...state.layout };
    }

    state.tabGroupId = null;
    Object.assign(state.layout, { ...rect, autoPosition: false, dockTo: null, dockSpan: null, preferredDockTo: null });
  }

  private createGroupId(): string {
    const used = new Set([...this.ui.panels.values()].map((state) => state.tabGroupId));
    for (const panel of this.panels.values()) {
      used.add(panel.definition.tabGroup?.id ?? null);
    }

    let id: string;
    do {
      id = `window-${++this.nextGroupId}`;
    } while (used.has(id));
    return id;
  }

  /** Copies group geometry and visibility and updates each tablist. */
  synchronizeGroups(): void {
    const activeTabs: Record<string, string> = Object.create(null);
    for (const id of this.ui.panelOrder) {
      const group = this.ui.panels.get(id)!.tabGroupId;
      if (group === null || Object.hasOwn(activeTabs, group)) {
        continue;
      }

      const members = this.groupIds(id);
      const leader = this.ui.panels.get(id)!;
      const active = this.activePanel(id);
      activeTabs[group] = active;
      for (const member of members.slice(1)) {
        const state = this.ui.panels.get(member)!;
        state.layout = { ...leader.layout };
        state.visible = leader.visible;
      }
    }

    this.ui.activeTabs = activeTabs;
    for (const [id, panel] of this.panels) {
      this.updateGroupChrome(id, panel);
    }
  }

  private updateGroupChrome(id: string, panel: PanelElements): void {
    const group = this.ui.panels.get(id)!.tabGroupId;
    const members = this.groupIds(id).map((member) => this.panel(member));
    const active = this.activePanel(id);
    const activePanel = this.panel(active);
    const declared =
      members.length > 1
        ? members.find((member) => member.definition.tabGroup?.id === group)?.definition.tabGroup?.title
        : undefined;
    const inspectorTitle =
      (group === null || members.length < 2) &&
      activePanel.definition.kind === PANEL_KIND.builtin &&
      activePanel.definition.role === PANEL_ROLE.inspector
        ? activePanel.body.querySelector(HTML_TAG.h3)?.textContent
        : undefined;
    const title = declared ?? inspectorTitle ?? activePanel.definition.title;
    const heading = panel.header.querySelector(HTML_TAG.h2)!;
    if (heading.textContent !== title) {
      heading.textContent = title;
    }
    if (group === null || members.length < 2) {
      panel.header.querySelector(`.${WORKBENCH_CLASS.panelTabs}`)?.remove();
      return;
    }

    const tabs = this.ensureGroupTabs(panel, members);
    tabs.setAttribute(ARIA_ATTRIBUTE.label, title);
    for (const tab of tabs.querySelectorAll<HTMLButtonElement>(HTML_TAG.button)) {
      const selected = tab.getAttribute(WORKBENCH_ATTRIBUTE.panelTab) === active;
      tab.setAttribute(ARIA_ATTRIBUTE.selected, String(selected));
      tab.tabIndex = selected ? TAB_INDEX.inOrder : TAB_INDEX.programmaticOnly;
    }
  }

  private ensureGroupTabs(panel: PanelElements, members: PanelElements[]): HTMLElement {
    let tabs = panel.header.querySelector<HTMLElement>(`.${WORKBENCH_CLASS.panelTabs}`);
    // Keep the tab buttons while their labels and order match to avoid losing keyboard focus.
    const key = JSON.stringify(members.map((member) => [member.definition.id, member.definition.title]));
    if (!tabs || tabs.getAttribute(WORKBENCH_ATTRIBUTE.tabMembers) !== key) {
      tabs?.remove();
      tabs = this.element(HTML_TAG.div, WORKBENCH_CLASS.panelTabs);
      tabs.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tablist);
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
