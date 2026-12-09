/** Appends the field layout owned by the caller into one tab page. */
export type AppendLayoutItems = (parent: HTMLElement, items: SchemaFieldLayoutItem[], disabled: boolean) => void;

import {
  ARIA_ATTRIBUTE,
  ARIA_ROLE,
  CSS_VISIBILITY,
  DOM_EVENT,
  HTML_TAG,
  INPUT_TYPE,
  KEYBOARD_KEY,
  TAB_INDEX,
} from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES } from "./dom-hooks.js";
import { randomDomIdSuffix } from "../ui/dom.js";
import { FIELD_LAYOUT_KIND, type SchemaFieldLayoutItem } from "./layout-model.js";
import { resizeMultilineControls } from "./controls.js";
import { type LayoutContext, visible } from "./layout-context.js";

const TAB_IDS = { instance: "fg-inspector-tabs-", button: "-tab-", page: "-page-" } as const;

const FIELD_TAB_NAVIGATION_KEYS: readonly string[] = [
  KEYBOARD_KEY.arrowLeft,
  KEYBOARD_KEY.arrowRight,
  KEYBOARD_KEY.arrowUp,
  KEYBOARD_KEY.arrowDown,
  KEYBOARD_KEY.home,
  KEYBOARD_KEY.end,
];

/** Append Tabs. */
export function appendTabs(
  context: LayoutContext,
  parent: HTMLElement,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.tabs }>,
  disabled: boolean,
  appendItems: AppendLayoutItems,
): void {
  const { document, options, element } = context;
  const tabs = item.items.filter((child) => child.kind === FIELD_LAYOUT_KIND.tab);
  const visibleTabs = tabs.filter((child) => visible(context, child));
  if (!visibleTabs.length) {
    group.hidden = true;
    parent.append(group);
    return;
  }

  // A condition can hide the saved page between renders. Start on the first page still visible.
  const preferred = options.tabs.get(item.groupId);
  const selected = visibleTabs.find((tab) => tab.groupId === preferred)?.groupId ?? visibleTabs[0]!.groupId;
  options.tabs.set(item.groupId, selected);
  const bar = element(HTML_TAG.div, FIELD_CLASSES.tabBar);
  bar.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tablist);
  bar.setAttribute(ARIA_ATTRIBUTE.label, item.label);
  const pageContainer = element(HTML_TAG.div, FIELD_CLASSES.pages);
  // Scope ARIA IDs to the rendered instance because separate panels can use the same schema groups.
  const instanceKey = document.defaultView?.crypto.randomUUID() ?? randomDomIdSuffix();
  const instanceId = TAB_IDS.instance + instanceKey;
  const pages: { button: HTMLButtonElement; page: HTMLElement; id: string }[] = [];
  const state: TabState = { selected, pages };

  for (const tab of visibleTabs) {
    appendTab(context, item, state, tab, bar, instanceId, disabled, appendItems);
  }

  bar.hidden = item.hideSingleTab && pages.length === 1;
  group.classList.toggle(FIELD_CLASSES.tabsFixed, item.useFixedHeight);
  group.classList.toggle(FIELD_CLASSES.tabsPaddingless, item.paddingless);
  pageContainer.append(...pages.map((entry) => entry.page));
  group.append(bar, pageContainer);
  selectTab(context, item, state, selected);
  parent.append(group);
  return;
}

interface TabState {
  selected: string;
  pages: { button: HTMLButtonElement; page: HTMLElement; id: string }[];
}

function selectTab(
  context: LayoutContext,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.tabs }>,
  state: TabState,
  id: string,
  focus = false,
): void {
  const { options } = context;
  const { pages } = state;
  state.selected = id;
  options.tabs.set(item.groupId, id);

  for (const entry of pages) {
    const active = entry.id === id;
    entry.button.setAttribute(ARIA_ATTRIBUTE.selected, String(active));
    entry.button.tabIndex = active ? TAB_INDEX.inOrder : TAB_INDEX.programmaticOnly;
    // Fixed-height tabs keep inactive pages in layout while excluding them from keyboard interaction.
    entry.page.hidden = !active && !item.useFixedHeight;
    entry.page.style.visibility = item.useFixedHeight && !active ? CSS_VISIBILITY.hidden : CSS_VISIBILITY.unset;
    entry.page.inert = !active;
    entry.page.setAttribute(ARIA_ATTRIBUTE.hidden, String(!active));
    if (active) {
      resizeMultilineControls(entry.page);
    }

    if (active && focus) {
      entry.button.focus();
    }
  }
}

function appendTab(
  context: LayoutContext,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.tabs }>,
  state: TabState,
  tab: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.tab }>,
  bar: HTMLElement,
  instanceId: string,
  disabled: boolean,
  appendItems: AppendLayoutItems,
): void {
  const { element } = context;
  const button = element(HTML_TAG.button);
  button.type = INPUT_TYPE.button;
  button.textContent = tab.label;
  button.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tab);
  button.setAttribute(FIELD_ATTRIBUTES.tab, tab.groupId);
  if (tab.textColor) {
    button.style.color = tab.textColor;
  }

  const page = element(HTML_TAG.div, FIELD_CLASSES.tabPage);
  page.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tabpanel);
  page.setAttribute(ARIA_ATTRIBUTE.label, tab.label);
  button.id = `${instanceId}${TAB_IDS.button}${state.pages.length}`;
  page.id = `${instanceId}${TAB_IDS.page}${state.pages.length}`;
  button.setAttribute(ARIA_ATTRIBUTE.controls, page.id);
  page.setAttribute(ARIA_ATTRIBUTE.labelledBy, button.id);
  appendItems(page, tab.items, disabled);
  state.pages.push({ button, page, id: tab.groupId });
  button.addEventListener(DOM_EVENT.click, () => selectTab(context, item, state, tab.groupId));
  button.addEventListener(DOM_EVENT.keydown, (event) => moveTab(context, item, state, event));
  bar.append(button);
}

function moveTab(
  context: LayoutContext,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.tabs }>,
  state: TabState,
  event: KeyboardEvent,
): void {
  const { pages, selected } = state;
  if (!FIELD_TAB_NAVIGATION_KEYS.includes(event.key)) {
    return;
  }

  event.preventDefault();

  const index = pages.findIndex((entry) => entry.id === selected);
  const step = event.key === KEYBOARD_KEY.arrowRight || event.key === KEYBOARD_KEY.arrowDown ? 1 : -1;
  // Adding the page count before taking the remainder lets backward navigation wrap from the first page.
  const next =
    event.key === KEYBOARD_KEY.home
      ? 0
      : event.key === KEYBOARD_KEY.end
        ? pages.length - 1
        : (index + step + pages.length) % pages.length;
  selectTab(context, item, state, pages[next]!.id, true);
}
