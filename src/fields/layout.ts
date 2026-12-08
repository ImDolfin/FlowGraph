import type { FieldSchema } from "../contracts/fields.js";
import type { BindingContext } from "../bindings/evaluate.js";
import { hasMetadata, isFieldEnabled, isFieldVisible, matchesMetadataRule, readInspectorPath } from "./metadata.js";
import { buildSchemaFieldLayout, type SchemaFieldLayoutItem } from "./layout-model.js";
import { resizeMultilineControls } from "./controls.js";
import type { MetadataHintRegistry } from "./metadata-registry.js";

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
  const fieldTarget = Object.hasOwn(options, "fieldTarget") ? options.fieldTarget : options.context.target;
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
  return item.kind === "field"
    ? Boolean(options.elements.get(item.field.id) && !options.elements.get(item.field.id)!.hidden)
    : item.visibilityMetadata.every((rule) =>
        rule.name === "ShowIfGroup"
          ? matchesMetadataRule(rule, "condition", options.fields, fieldTarget)
          : !matchesMetadataRule(rule, "condition", options.fields, fieldTarget),
      ) && item.items.some((child) => visible(context, child));
}

function appendLayout(
  context: LayoutContext,
  parent: HTMLElement,
  items: SchemaFieldLayoutItem[],
  disabled = false,
): void {
  for (const item of items) {
    if (item.kind === "field") {
      appendLayoutField(context, parent, item, disabled);
    } else {
      appendGroup(context, parent, item, disabled);
    }
  }
}

function appendLayoutField(
  context: LayoutContext,
  parent: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: "field" }>,
  disabled: boolean,
): void {
  const { options } = context;
  const field = options.elements.get(item.field.id);
  if (!field) {
    return;
  }

  field.dataset.inspectorGroupDisabled = String(disabled);
  if (disabled) {
    for (const control of field.querySelectorAll<HTMLInputElement>("input,button,textarea,select")) {
      control.disabled = true;
    }
  }

  if (item.horizontalLayout) {
    field.style.flex =
      item.horizontalLayout.width > 0
        ? "0 1 " +
          (item.horizontalLayout.width <= 1
            ? `${item.horizontalLayout.width * 100}%`
            : `${item.horizontalLayout.width}px`)
        : "1 1 0";
    field.style.marginLeft = `${item.horizontalLayout.marginLeft}px`;
    field.style.marginRight = `${item.horizontalLayout.marginRight}px`;
  }

  parent.append(field);
}

function appendGroup(
  context: LayoutContext,
  parent: HTMLElement,
  item: Exclude<SchemaFieldLayoutItem, { kind: "field" }>,
  disabled: boolean,
): void {
  const { options, element } = context;
  const group = element(item.kind === "foldout" ? "details" : "div", `fg-inspector-group fg-inspector-${item.kind}`);
  let childDisabled = disabled;
  let members = item.items;
  group.dataset.inspectorGroup = item.groupId;
  group.hidden = !visible(context, item);
  if (item.horizontalLayout) {
    const width = item.horizontalLayout.width;
    group.style.flex = width > 0 ? `0 1 ${width <= 1 ? `${width * 100}%` : `${width}px`}` : "1 1 0";
    group.style.marginLeft = `${item.horizontalLayout.marginLeft}px`;
    group.style.marginRight = `${item.horizontalLayout.marginRight}px`;
  }

  if (item.kind === "tabs") {
    appendTabs(context, parent, group, item, disabled);
    return;
  }

  ({ members, childDisabled } = configureGroup(context, group, item, members, childDisabled));
  appendLayout(context, group, members, childDisabled);
  if (
    !group.hidden &&
    item.items.every((child) => child.kind === "field" && options.elements.get(child.field.id)?.hidden)
  ) {
    group.hidden = true;
  }

  parent.append(group);
}

function appendTabs(
  context: LayoutContext,
  parent: HTMLElement,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: "tabs" }>,
  disabled: boolean,
): void {
  const { document, options, element } = context;
  const tabs = item.items.filter((child) => child.kind === "tab");
  const visibleTabs = tabs.filter((child) => visible(context, child));
  if (!visibleTabs.length) {
    group.hidden = true;
    parent.append(group);
    return;
  }

  const preferred = options.tabs.get(item.groupId);
  const selected = visibleTabs.find((tab) => tab.groupId === preferred)?.groupId ?? visibleTabs[0]!.groupId;
  options.tabs.set(item.groupId, selected);
  const bar = element("div", "fg-inspector-tabbar");
  bar.setAttribute("role", "tablist");
  bar.setAttribute("aria-label", item.label);
  const pageContainer = element("div", "fg-inspector-pages");
  const instanceKey = document.defaultView?.crypto.randomUUID() ?? Math.random().toString(36).slice(2);
  const instanceId = `fg-inspector-tabs-${instanceKey}`;
  const pages: { button: HTMLButtonElement; page: HTMLElement; id: string }[] = [];
  const state: TabState = { selected, pages };

  for (const tab of visibleTabs) {
    appendTab(context, item, state, tab, bar, instanceId, disabled);
  }

  bar.hidden = item.hideSingleTab && pages.length === 1;
  group.classList.toggle("fg-inspector-tabs-fixed", item.useFixedHeight);
  group.classList.toggle("fg-inspector-tabs-paddingless", item.paddingless);
  pageContainer.append(...pages.map((entry) => entry.page));
  group.append(bar, pageContainer);
  selectTab(context, item, state, selected);
  parent.append(group);
  return;
}

function configureGroup(
  context: LayoutContext,
  group: HTMLElement,
  item: Exclude<SchemaFieldLayoutItem, { kind: "field" | "tabs" }>,
  members: SchemaFieldLayoutItem[],
  childDisabled: boolean,
) {
  const disabled = childDisabled;
  if (item.kind === "foldout") {
    configureFoldout(context, group as HTMLDetailsElement, item);
  } else if (item.kind === "toggle") {
    ({ members, childDisabled } = configureToggle(context, group, item, disabled));
  } else if (item.kind !== "vertical" && item.kind !== "conditional" && item.kind !== "tab") {
    decorateGroup(context, group, item);
  }

  return { members, childDisabled };
}

function configureFoldout(
  context: LayoutContext,
  group: HTMLDetailsElement,
  item: Extract<SchemaFieldLayoutItem, { kind: "foldout" }>,
): void {
  const { options, element } = context;
  const details = group as HTMLDetailsElement;
  details.open = options.foldouts.get(item.groupId) ?? item.expanded;
  const summary = element("summary");
  summary.textContent = item.label;
  details.append(summary);
  details.addEventListener("toggle", () => {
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
  item: Extract<SchemaFieldLayoutItem, { kind: "toggle" }>,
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

  const controllerItem = item.items.find((child) => child.kind === "field" && child.field.id === item.toggleMember);
  const controller = controllerItem?.kind === "field" ? options.elements.get(controllerItem.field.id) : undefined;
  if (controller && field?.control === "boolean") {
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
  item: Exclude<
    SchemaFieldLayoutItem,
    { kind: "field" | "foldout" | "toggle" | "tabs" | "tab" | "vertical" | "conditional" }
  >,
): void {
  const { element } = context;
  const showLabel = item.kind !== "box" || item.showLabel;
  const title = item.kind === "horizontal" ? item.title : item.label;
  if (showLabel && title) {
    const heading = element("div", "fg-inspector-group-title");
    heading.textContent = title;
    group.append(heading);
  }

  if (item.kind === "box" && item.centerLabel) {
    group.style.textAlign = "center";
  }

  if (item.kind === "horizontal") {
    group.style.gap = `${item.gap}px`;
  }

  if (item.kind === "title") {
    group.style.textAlign = item.alignment;
    group.classList.toggle("fg-inspector-title-line", item.horizontalLine);
    group.classList.toggle("fg-inspector-title-indent", item.indent);
    if (!item.boldTitle) {
      group.style.fontWeight = "normal";
    }

    if (item.subtitle) {
      const subtitle = element("small");
      subtitle.textContent = item.subtitle;
      group.append(subtitle);
    }
  }
}

function appendToggleController(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: "toggle" }>,
  disabled: boolean,
  field: FieldSchema | undefined,
  controller: HTMLElement,
): void {
  controller.dataset.inspectorGroupDisabled = String(disabled);
  const label = controller.querySelector<HTMLElement>(".fg-inspector-label");
  if (label && item.title) {
    label.textContent = item.title;
  }

  for (const input of controller.querySelectorAll<HTMLInputElement>("input,button,textarea,select")) {
    if (disabled) {
      input.disabled = true;
    }
  }

  const checkbox = controller.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (checkbox && item.title) {
    checkbox.setAttribute("aria-label", item.title);
  }

  group.append(controller);
}

function appendToggleFallback(
  context: LayoutContext,
  group: HTMLElement,
  item: Extract<SchemaFieldLayoutItem, { kind: "toggle" }>,
  disabled: boolean,
  field: FieldSchema | undefined,
  binding: ReturnType<typeof readInspectorPath>,
  value: boolean,
): void {
  const { options, document, element, fieldTarget } = context;
  const label = element("label", "fg-inspector-group-title"),
    input = element("input");
  input.type = "checkbox";
  input.checked = value;
  input.disabled =
    disabled ||
    Boolean(binding.error) ||
    !field ||
    field.control !== "boolean" ||
    hasMetadata(field, "DisplayAsString") ||
    !isFieldEnabled(field, options.fields, options.context, fieldTarget, options.metadataHints) ||
    !isFieldVisible(field, options.fields, options.context, fieldTarget, options.metadataHints);
  input.setAttribute("aria-label", item.title || item.label);
  input.addEventListener("change", () => {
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
  item: Extract<SchemaFieldLayoutItem, { kind: "tabs" }>,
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
    entry.button.setAttribute("aria-selected", String(active));
    entry.button.tabIndex = active ? 0 : -1;
    entry.page.hidden = !active && !item.useFixedHeight;
    entry.page.style.visibility = item.useFixedHeight && !active ? "hidden" : "";
    entry.page.inert = !active;
    entry.page.setAttribute("aria-hidden", String(!active));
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
  item: Extract<SchemaFieldLayoutItem, { kind: "tabs" }>,
  state: TabState,
  tab: Extract<SchemaFieldLayoutItem, { kind: "tab" }>,
  bar: HTMLElement,
  instanceId: string,
  disabled: boolean,
): void {
  const { element } = context;
  const button = element("button");
  button.type = "button";
  button.textContent = tab.label;
  button.setAttribute("role", "tab");
  button.dataset.inspectorTab = tab.groupId;
  if (tab.textColor) {
    button.style.color = tab.textColor;
  }

  const page = element("div", "fg-inspector-tabpage");
  page.setAttribute("role", "tabpanel");
  page.setAttribute("aria-label", tab.label);
  button.id = `${instanceId}-tab-${state.pages.length}`;
  page.id = `${instanceId}-page-${state.pages.length}`;
  button.setAttribute("aria-controls", page.id);
  page.setAttribute("aria-labelledby", button.id);
  appendLayout(context, page, tab.items, disabled);
  state.pages.push({ button, page, id: tab.groupId });
  button.addEventListener("click", () => selectTab(context, item, state, tab.groupId));
  button.addEventListener("keydown", (event) => moveTab(context, item, state, event));
  bar.append(button);
}

function moveTab(
  context: LayoutContext,
  item: Extract<SchemaFieldLayoutItem, { kind: "tabs" }>,
  state: TabState,
  event: KeyboardEvent,
): void {
  const { pages, selected } = state;
  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
  if (!keys.includes(event.key)) {
    return;
  }

  event.preventDefault();

  const index = pages.findIndex((entry) => entry.id === selected);
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? pages.length - 1
        : (index + (event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1) + pages.length) % pages.length;
  selectTab(context, item, state, pages[next]!.id, true);
}
