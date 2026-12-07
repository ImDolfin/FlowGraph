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
    const node = document.createElement(tag); node.className = className; return node;
  };
  const visible = (item: SchemaFieldLayoutItem): boolean => item.kind === "field"
    ? Boolean(options.elements.get(item.field.id) && !options.elements.get(item.field.id)!.hidden)
    : item.visibilityMetadata.every(rule => rule.name === "ShowIfGroup"
      ? matchesMetadataRule(rule, "condition", options.fields, fieldTarget)
      : !matchesMetadataRule(rule, "condition", options.fields, fieldTarget)) && item.items.some(visible);
  const append = (parent: HTMLElement, items: SchemaFieldLayoutItem[], disabled = false): void => {
    for (const item of items) {
      if (item.kind === "field") {
        const field = options.elements.get(item.field.id);
        if (!field) continue;
        field.dataset.inspectorGroupDisabled = String(disabled);
        if (disabled) for (const control of field.querySelectorAll<HTMLInputElement>("input,button,textarea,select")) control.disabled = true;
        if (item.horizontalLayout) {
          field.style.flex = item.horizontalLayout.width > 0 ? `0 1 ${item.horizontalLayout.width <= 1 ? `${item.horizontalLayout.width * 100}%` : `${item.horizontalLayout.width}px`}` : "1 1 0";
          field.style.marginLeft = `${item.horizontalLayout.marginLeft}px`; field.style.marginRight = `${item.horizontalLayout.marginRight}px`;
        }
        parent.append(field); continue;
      }
      const group = element(item.kind === "foldout" ? "details" : "div", `fg-inspector-group fg-inspector-${item.kind}`);
      let childDisabled = disabled;
      let members = item.items;
      group.dataset.inspectorGroup = item.groupId;
      group.hidden = !visible(item);
      if (item.horizontalLayout) {
        const width = item.horizontalLayout.width;
        group.style.flex = width > 0 ? `0 1 ${width <= 1 ? `${width * 100}%` : `${width}px`}` : "1 1 0";
        group.style.marginLeft = `${item.horizontalLayout.marginLeft}px`; group.style.marginRight = `${item.horizontalLayout.marginRight}px`;
      }
      if (item.kind === "tabs") {
        const tabs = item.items.filter(child => child.kind === "tab");
        const visibleTabs = tabs.filter(visible);
        if (!visibleTabs.length) { group.hidden = true; parent.append(group); continue; }
        const preferred = options.tabs.get(item.groupId);
        let selected = visibleTabs.find(tab => tab.groupId === preferred)?.groupId ?? visibleTabs[0]!.groupId;
        options.tabs.set(item.groupId, selected);
        const bar = element("div", "fg-inspector-tabbar"); bar.setAttribute("role", "tablist"); bar.setAttribute("aria-label", item.label);
        const pageContainer = element("div", "fg-inspector-pages");
        const instanceId = `fg-inspector-tabs-${document.defaultView?.crypto.randomUUID() ?? Math.random().toString(36).slice(2)}`;
        const pages: { button: HTMLButtonElement; page: HTMLElement; id: string }[] = [];
        const select = (id: string, focus = false): void => {
          selected = id; options.tabs.set(item.groupId, id);
          for (const entry of pages) {
            const active = entry.id === id; entry.button.setAttribute("aria-selected", String(active)); entry.button.tabIndex = active ? 0 : -1;
            entry.page.hidden = !active && !item.useFixedHeight; entry.page.style.visibility = item.useFixedHeight && !active ? "hidden" : ""; entry.page.inert = !active; entry.page.setAttribute("aria-hidden", String(!active));
            if (active) resizeMultilineControls(entry.page);
            if (active && focus) entry.button.focus();
          }
        };
        for (const tab of visibleTabs) {
          const button = element("button"); button.type = "button"; button.textContent = tab.label; button.setAttribute("role", "tab"); button.dataset.inspectorTab = tab.groupId;
          if (tab.textColor) button.style.color = tab.textColor;
          const page = element("div", "fg-inspector-tabpage"); page.setAttribute("role", "tabpanel"); page.setAttribute("aria-label", tab.label);
          button.id = `${instanceId}-tab-${pages.length}`; page.id = `${instanceId}-page-${pages.length}`; button.setAttribute("aria-controls", page.id); page.setAttribute("aria-labelledby", button.id);
          append(page, tab.items, disabled); pages.push({ button, page, id: tab.groupId });
          button.addEventListener("click", () => select(tab.groupId));
          button.addEventListener("keydown", event => {
            const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]; if (!keys.includes(event.key)) return;
            event.preventDefault(); const index = pages.findIndex(entry => entry.id === selected);
            const next = event.key === "Home" ? 0 : event.key === "End" ? pages.length - 1 : (index + (event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1) + pages.length) % pages.length;
            select(pages[next]!.id, true);
          });
          bar.append(button);
        }
        bar.hidden = item.hideSingleTab && pages.length === 1;
        group.classList.toggle("fg-inspector-tabs-fixed", item.useFixedHeight); group.classList.toggle("fg-inspector-tabs-paddingless", item.paddingless);
        pageContainer.append(...pages.map(entry => entry.page)); group.append(bar, pageContainer); select(selected); parent.append(group); continue;
      }
      if (item.kind === "foldout") {
        const details = group as HTMLDetailsElement; details.open = options.foldouts.get(item.groupId) ?? item.expanded;
        const summary = element("summary"); summary.textContent = item.label; details.append(summary);
        details.addEventListener("toggle", () => {
          if (!details.isConnected) return;
          options.foldouts.set(item.groupId, details.open);
          if (details.open) resizeMultilineControls(details);
        });
      } else if (item.kind === "toggle") {
        const field = options.fields.find(field => field.id === item.toggleMember);
        const binding: ReturnType<typeof readInspectorPath> = field ? readInspectorPath(fieldTarget, field.binding) : { found: false };
        const value = binding.value === true;
        const controllerItem = item.items.find(child => child.kind === "field" && child.field.id === item.toggleMember);
        const controller = controllerItem?.kind === "field" ? options.elements.get(controllerItem.field.id) : undefined;
        if (controller && field?.control === "boolean") {
          controller.dataset.inspectorGroupDisabled = String(disabled);
          const label = controller.querySelector<HTMLElement>(".fg-inspector-label"); if (label && item.title) label.textContent = item.title;
          for (const input of controller.querySelectorAll<HTMLInputElement>("input,button,textarea,select")) if (disabled) input.disabled = true;
          const checkbox = controller.querySelector<HTMLInputElement>('input[type="checkbox"]'); if (checkbox && item.title) checkbox.setAttribute("aria-label", item.title);
          group.append(controller); members = item.items.filter(child => child !== controllerItem);
        } else {
          const label = element("label", "fg-inspector-group-title"), input = element("input"); input.type = "checkbox"; input.checked = value; input.disabled = disabled || Boolean(binding.error) || !field || field.control !== "boolean" || hasMetadata(field, "DisplayAsString") || !isFieldEnabled(field, options.fields, options.context, fieldTarget, options.metadataHints) || !isFieldVisible(field, options.fields, options.context, fieldTarget, options.metadataHints);
          input.setAttribute("aria-label", item.title || item.label); input.addEventListener("change", () => { if (field && !input.disabled) options.commit(field, input.checked); });
          label.append(input, document.createTextNode(item.title || item.label)); group.append(label);
        }
        childDisabled ||= !value;
      } else if (item.kind !== "vertical" && item.kind !== "conditional" && item.kind !== "tab") {
        const showLabel = item.kind !== "box" || item.showLabel;
        const title = item.kind === "horizontal" ? item.title : item.label;
        if (showLabel && title) { const heading = element("div", "fg-inspector-group-title"); heading.textContent = title; group.append(heading); }
        if (item.kind === "box" && item.centerLabel) group.style.textAlign = "center";
        if (item.kind === "horizontal") group.style.gap = `${item.gap}px`;
        if (item.kind === "title") {
          group.style.textAlign = item.alignment; group.classList.toggle("fg-inspector-title-line", item.horizontalLine); group.classList.toggle("fg-inspector-title-indent", item.indent);
          if (!item.boldTitle) group.style.fontWeight = "normal";
          if (item.subtitle) { const subtitle = element("small"); subtitle.textContent = item.subtitle; group.append(subtitle); }
        }
      }
      append(group, members, childDisabled);
      if (!group.hidden && item.items.every(child => child.kind === "field" && options.elements.get(child.field.id)?.hidden)) group.hidden = true;
      parent.append(group);
    }
  };
  append(container, buildSchemaFieldLayout(options.fields, options.metadataHints));
}
