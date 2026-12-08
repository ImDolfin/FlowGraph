import {
  ARIA_ATTRIBUTE,
  ARIA_ROLE,
  CSS_FONT_WEIGHT,
  CSS_VISIBILITY,
  DOM_EVENT,
  HTML_TAG,
  INPUT_TYPE,
  KEYBOARD_KEY,
  PERCENT_PER_UNIT,
  TAB_INDEX,
} from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_GROUP_CLASS_PREFIX, FIELD_SELECTORS } from "./dom-hooks.js";
import { METADATA_FIELD_KEYS, METADATA_NAMES } from "../contracts/metadata.js";
import { FIELD_CONTROL, type FieldSchema } from "../contracts/fields.js";
import type { BindingContext } from "../bindings/evaluate.js";
import { randomDomIdSuffix, TEXT_ALIGNMENT } from "../ui/dom.js";
import { hasMetadata, isFieldEnabled, isFieldVisible, matchesMetadataRule, readInspectorPath } from "./metadata.js";
import { FIELD_LAYOUT_KIND, buildSchemaFieldLayout, type SchemaFieldLayoutItem } from "./layout-model.js";
import { resizeMultilineControls } from "./controls.js";
import type { MetadataHintRegistry } from "./metadata-registry.js";

const HORIZONTAL_FLEX = { automatic: "1 1 0", fixedBasis: "0 1 ", maximumFractionalWidth: 1 } as const;
const FIELD_TARGET_OPTION = "fieldTarget";
const TAB_IDS = { instance: "fg-inspector-tabs-", button: "-tab-", page: "-page-" } as const;
const FIELD_TAB_NAVIGATION_KEYS: readonly string[] = [
  KEYBOARD_KEY.arrowLeft,
  KEYBOARD_KEY.arrowRight,
  KEYBOARD_KEY.arrowUp,
  KEYBOARD_KEY.arrowDown,
  KEYBOARD_KEY.home,
  KEYBOARD_KEY.end,
];

/** Instance-local group preferences and the normalized field nodes to arrange. */
export interface InspectorLayoutOptions {
  readonly fields: readonly FieldSchema[];
  readonly context: BindingContext;
  /** Complete field-owning entity, separately from graph-target request bindings. */
  readonly fieldTarget?: unknown;
  readonly elements: ReadonlyMap<string, HTMLElement>;
  readonly tabs: Map<string, string>;
  readonly foldouts: Map<string, boolean>;
  readonly metadataHints?: MetadataHintRegistry;
  readonly commit: (field: FieldSchema, value: boolean) => void;
}

/** Arranges field controls in nested boxes, rows, toggles, foldouts and keyboard-accessible tabs. */
export function appendInspectorLayout(container: HTMLElement, options: InspectorLayoutOptions): void {
  const document = container.ownerDocument;
  const fieldTarget = Object.hasOwn(options, FIELD_TARGET_OPTION) ? options.fieldTarget : options.context.target;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "") => {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  };

  const context = { document, options, fieldTarget, element };

  appendLayout(context, container, buildSchemaFieldLayout(options.fields, options.metadataHints));
}

type LayoutContext = {
  document: Document;
  options: InspectorLayoutOptions;
  fieldTarget: unknown;
  element: <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string) => HTMLElementTagNameMap[K];
};

function visible(context: LayoutContext, item: SchemaFieldLayoutItem): boolean {
  const { options, fieldTarget } = context;
  return item.kind === FIELD_LAYOUT_KIND.field
    ? Boolean(options.elements.get(item.field.id) && !options.elements.get(item.field.id)!.hidden)
    : item.visibilityMetadata.every((rule) =>
        rule.name === METADATA_NAMES.ShowIfGroup
          ? matchesMetadataRule(rule, METADATA_FIELD_KEYS.condition, options.fields, fieldTarget)
          : !matchesMetadataRule(rule, METADATA_FIELD_KEYS.condition, options.fields, fieldTarget),
      ) && item.items.some((child) => visible(context, child));
}

function appendLayout(
  context: LayoutContext,
  parent: HTMLElement,
  items: SchemaFieldLayoutItem[],
  disabled = false,
): void {
  for (const item of items) {
    if (item.kind === FIELD_LAYOUT_KIND.field) {
      appendLayoutField(context, parent, item, disabled);
    } else {
      appendGroup(context, parent, item, disabled);
    }
  }
}

function appendLayoutField(
  context: LayoutContext,
  parent: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.field }>,
  disabled: boolean,
): void {
  const { options } = context;
  const field = options.elements.get(item.field.id);
  if (!field) {
    return;
  }

  field.setAttribute(FIELD_ATTRIBUTES.groupDisabled, String(disabled));
  if (disabled) {
    for (const control of field.querySelectorAll<HTMLInputElement>(FIELD_SELECTORS.disableControls)) {
      control.disabled = true;
    }
  }

  if (item.horizontalLayout) {
    field.style.flex = horizontalFlex(item.horizontalLayout.width);
    field.style.marginLeft = `${item.horizontalLayout.marginLeft}px`;
    field.style.marginRight = `${item.horizontalLayout.marginRight}px`;
  }

  parent.append(field);
}

function horizontalFlex(width: number): string {
  if (!(width > 0)) {
    return HORIZONTAL_FLEX.automatic;
  }

  const basis = width <= HORIZONTAL_FLEX.maximumFractionalWidth ? `${width * PERCENT_PER_UNIT}%` : `${width}px`;
  return HORIZONTAL_FLEX.fixedBasis + basis;
}

function appendGroup(
  context: LayoutContext,
  parent: HTMLElement,
  item: Exclude<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.field }>,
  disabled: boolean,
): void {
  const { options, element } = context;
  const tag = item.kind === FIELD_LAYOUT_KIND.foldout ? HTML_TAG.details : HTML_TAG.div;
  const group = element(tag, `${FIELD_CLASSES.group} ${FIELD_GROUP_CLASS_PREFIX}${item.kind}`);
  let childDisabled = disabled;
  let members = item.items;
  group.setAttribute(FIELD_ATTRIBUTES.group, item.groupId);
  group.hidden = !visible(context, item);
  if (item.horizontalLayout) {
    group.style.flex = horizontalFlex(item.horizontalLayout.width);
    group.style.marginLeft = `${item.horizontalLayout.marginLeft}px`;
    group.style.marginRight = `${item.horizontalLayout.marginRight}px`;
  }

  if (item.kind === FIELD_LAYOUT_KIND.tabs) {
    appendTabs(context, parent, group, item, disabled);
    return;
  }

  ({ members, childDisabled } = configureGroup(context, group, item, members, childDisabled));
  appendLayout(context, group, members, childDisabled);
  if (
    !group.hidden &&
    item.items.every((child) => child.kind === FIELD_LAYOUT_KIND.field && options.elements.get(child.field.id)?.hidden)
  ) {
    group.hidden = true;
  }

  parent.append(group);
}

function appendTabs(
  context: LayoutContext,
  parent: HTMLElement,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.tabs }>,
  disabled: boolean,
): void {
  const { document, options, element } = context;
  const tabs = item.items.filter((child) => child.kind === FIELD_LAYOUT_KIND.tab);
  const visibleTabs = tabs.filter((child) => visible(context, child));
  if (!visibleTabs.length) {
    group.hidden = true;
    parent.append(group);
    return;
  }

  const preferred = options.tabs.get(item.groupId);
  const selected = visibleTabs.find((tab) => tab.groupId === preferred)?.groupId ?? visibleTabs[0]!.groupId;
  options.tabs.set(item.groupId, selected);
  const bar = element(HTML_TAG.div, FIELD_CLASSES.tabBar);
  bar.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tablist);
  bar.setAttribute(ARIA_ATTRIBUTE.label, item.label);
  const pageContainer = element(HTML_TAG.div, FIELD_CLASSES.pages);
  const instanceKey = document.defaultView?.crypto.randomUUID() ?? randomDomIdSuffix();
  const instanceId = TAB_IDS.instance + instanceKey;
  const pages: { button: HTMLButtonElement; page: HTMLElement; id: string }[] = [];
  const state: TabState = { selected, pages };

  for (const tab of visibleTabs) {
    appendTab(context, item, state, tab, bar, instanceId, disabled);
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

function configureGroup(
  context: LayoutContext,
  group: HTMLElement,
  item: Exclude<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.field | typeof FIELD_LAYOUT_KIND.tabs }>,
  members: SchemaFieldLayoutItem[],
  childDisabled: boolean,
) {
  const disabled = childDisabled;
  if (item.kind === FIELD_LAYOUT_KIND.foldout) {
    configureFoldout(context, group as HTMLDetailsElement, item);
  } else if (item.kind === FIELD_LAYOUT_KIND.toggle) {
    ({ members, childDisabled } = configureToggle(context, group, item, disabled));
  } else if (
    item.kind !== FIELD_LAYOUT_KIND.vertical &&
    item.kind !== FIELD_LAYOUT_KIND.conditional &&
    item.kind !== FIELD_LAYOUT_KIND.tab
  ) {
    decorateGroup(context, group, item);
  }

  return { members, childDisabled };
}

function configureFoldout(
  context: LayoutContext,
  group: HTMLDetailsElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.foldout }>,
): void {
  const { options, element } = context;
  const details = group as HTMLDetailsElement;
  details.open = options.foldouts.get(item.groupId) ?? item.expanded;
  const summary = element(HTML_TAG.summary);
  summary.textContent = item.label;
  details.append(summary);
  details.addEventListener(DOM_EVENT.toggle, () => {
    if (!details.isConnected) {
      return;
    }

    options.foldouts.set(item.groupId, details.open);
    if (details.open) {
      resizeMultilineControls(details);
    }
  });
}

function configureToggle(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.toggle }>,
  disabled: boolean,
) {
  const { options, fieldTarget } = context;
  let members = item.items;
  let childDisabled = disabled;

  const field = options.fields.find((field) => field.id === item.toggleMember);
  const binding: ReturnType<typeof readInspectorPath> = field
    ? readInspectorPath(fieldTarget, field.binding)
    : { found: false };

  const value = binding.value === true;

  const controllerItem = item.items.find(
    (child) => child.kind === FIELD_LAYOUT_KIND.field && child.field.id === item.toggleMember,
  );
  const controller = controllerItem?.kind === FIELD_LAYOUT_KIND.field
    ? options.elements.get(controllerItem.field.id)
    : undefined;
  if (controller && field?.control === FIELD_CONTROL.boolean) {
    appendToggleController(context, group, item, disabled, field, controller);
    members = item.items.filter((child) => child !== controllerItem);
  } else {
    appendToggleFallback(context, group, item, disabled, field, binding, value);
  }

  childDisabled ||= !value;
  return { members, childDisabled };
}

function decorateGroup(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, {
    kind: typeof FIELD_LAYOUT_KIND.box | typeof FIELD_LAYOUT_KIND.horizontal | typeof FIELD_LAYOUT_KIND.title;
  }>,
): void {
  const { element } = context;
  const showLabel = item.kind !== FIELD_LAYOUT_KIND.box || item.showLabel;
  const title = item.kind === FIELD_LAYOUT_KIND.horizontal ? item.title : item.label;
  if (showLabel && title) {
    const heading = element(HTML_TAG.div, FIELD_CLASSES.groupTitle);
    heading.textContent = title;
    group.append(heading);
  }

  if (item.kind === FIELD_LAYOUT_KIND.box && item.centerLabel) {
    group.style.textAlign = TEXT_ALIGNMENT.center;
  }

  if (item.kind === FIELD_LAYOUT_KIND.horizontal) {
    group.style.gap = `${item.gap}px`;
  }

  if (item.kind === FIELD_LAYOUT_KIND.title) {
    group.style.textAlign = item.alignment;
    group.classList.toggle(FIELD_CLASSES.titleLine, item.horizontalLine);
    group.classList.toggle(FIELD_CLASSES.titleIndent, item.indent);
    if (!item.boldTitle) {
      group.style.fontWeight = CSS_FONT_WEIGHT.normal;
    }

    if (item.subtitle) {
      const subtitle = element(HTML_TAG.small);
      subtitle.textContent = item.subtitle;
      group.append(subtitle);
    }
  }
}

function appendToggleController(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.toggle }>,
  disabled: boolean,
  field: FieldSchema | undefined,
  controller: HTMLElement,
): void {
  controller.setAttribute(FIELD_ATTRIBUTES.groupDisabled, String(disabled));
  const label = controller.querySelector<HTMLElement>(FIELD_SELECTORS.label);
  if (label && item.title) {
    label.textContent = item.title;
  }

  for (const input of controller.querySelectorAll<HTMLInputElement>(FIELD_SELECTORS.disableControls)) {
    if (disabled) {
      input.disabled = true;
    }
  }

  const checkbox = controller.querySelector<HTMLInputElement>(FIELD_SELECTORS.checkbox);
  if (checkbox && item.title) {
    checkbox.setAttribute(ARIA_ATTRIBUTE.label, item.title);
  }

  group.append(controller);
}

function appendToggleFallback(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: typeof FIELD_LAYOUT_KIND.toggle }>,
  disabled: boolean,
  field: FieldSchema | undefined,
  binding: ReturnType<typeof readInspectorPath>,
  value: boolean,
): void {
  const { options, document, element, fieldTarget } = context;
  const label = element(HTML_TAG.label, FIELD_CLASSES.groupTitle),
    input = element(HTML_TAG.input);
  input.type = INPUT_TYPE.checkbox;
  input.checked = value;
  input.disabled =
    disabled ||
    Boolean(binding.error) ||
    !field ||
    field.control !== FIELD_CONTROL.boolean ||
    hasMetadata(field, METADATA_NAMES.DisplayAsString) ||
    !isFieldEnabled(field, options.fields, options.context, fieldTarget, options.metadataHints) ||
    !isFieldVisible(field, options.fields, options.context, fieldTarget, options.metadataHints);
  input.setAttribute(ARIA_ATTRIBUTE.label, item.title || item.label);
  input.addEventListener(DOM_EVENT.change, () => {
    if (field && !input.disabled) {
      options.commit(field, input.checked);
    }
  });
  label.append(input, document.createTextNode(item.title || item.label));
  group.append(label);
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
  appendLayout(context, page, tab.items, disabled);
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
  const next =
    event.key === KEYBOARD_KEY.home
      ? 0
      : event.key === KEYBOARD_KEY.end
        ? pages.length - 1
        : (index + step + pages.length) % pages.length;
  selectTab(context, item, state, pages[next]!.id, true);
}
