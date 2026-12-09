import { AUTHORED_PROPERTY } from "../contracts/document.js";
import type { FieldSchema } from "../contracts/fields.js";
import type { JsonValue, MetadataEntry } from "../contracts/json.js";
import type { ElementSchema } from "../contracts/schema.js";
import { JSON_PREVIEW_INDENT } from "../ui/dom.js";
import {
  ARIA_ATTRIBUTE,
  ARIA_ROLE,
  DOM_EVENT,
  HTML_TAG,
  KEYBOARD_KEY,
  TAB_INDEX,
  TAB_NAVIGATION_KEYS,
} from "../ui/runtime-values.js";
import { GALLERY_CLASS, GALLERY_CONTROL_ATTRIBUTES } from "./dom-hooks.js";
import { GalleryMetadataEditor } from "./metadata-editor.js";
import type { GalleryCatalog, GalleryContext, GalleryPreset } from "./types.js";
import { button, createGalleryValueEditor } from "./value-editor.js";

const DETAILS_VISIBILITY_LABEL = { show: "Show details", hide: "Hide details" } as const;
const GALLERY_TAB = Object.freeze({ details: "details", metadata: "metadata" } as const);
type GalleryTab = (typeof GALLERY_TAB)[keyof typeof GALLERY_TAB];

interface GalleryDetailsActions {
  preset(): GalleryPreset | undefined;
  context(): GalleryContext | undefined;
  targetSchema(): ElementSchema | undefined;
  select(caseId: string, contextId?: string): void;
  updateFields(fields: readonly FieldSchema[], metadata: readonly MetadataEntry[]): void;
  updateValue(field: FieldSchema, value: JsonValue): void;
  synchronize(): void;
}

/** Owns the overview, metadata editor and accessible detail tabs. */
export class GalleryDetails {
  private tab: GalleryTab = GALLERY_TAB.details;
  private detailsCollapsed = false;

  /** Reads the active context and delegates changes to the owning gallery. */
  constructor(
    private readonly document: Document,
    private readonly details: HTMLElement,
    private readonly catalog: () => GalleryCatalog,
    private readonly values: Record<string, JsonValue>,
    private readonly actions: GalleryDetailsActions,
  ) {}

  private get preset(): GalleryPreset | undefined {
    return this.actions.preset();
  }

  private get context(): GalleryContext | undefined {
    return this.actions.context();
  }

  /** Rebuilds the detail tabs without changing the selected tab or scroll. */
  render(): void {
    if (!this.preset || !this.context) {
      return;
    }

    const top = this.details.scrollTop;
    this.details.replaceChildren();
    this.appendDetailsHeader();
    this.appendDetailsNavigation();
    const overview = this.createOverview();
    const metadata = this.createMetadataView();
    this.details.append(overview, metadata);
    this.setTab(this.tab);
    this.details.scrollTop = top;
    this.actions.synchronize();
  }

  /** Shows feedback when an example or context is unavailable. */
  message(text: string): void {
    this.details.textContent = text;
  }

  /** Refreshes the component data display when the overview is mounted. */
  showData(entity: unknown): void {
    const output = this.details.querySelector(`[${GALLERY_CONTROL_ATTRIBUTES.data}]`);
    if (output) {
      // Show the values object for an element and the full object for other targets.
      output.textContent = JSON.stringify(
        entity && typeof entity === "object" && AUTHORED_PROPERTY.values in entity ? entity.values : entity,
        null,
        JSON_PREVIEW_INDENT,
      );
    }
  }

  /** Refreshes the schema JSON if its disclosure is mounted. */
  showSchema(schema: ElementSchema): void {
    const output = this.details.querySelector(`[${GALLERY_CONTROL_ATTRIBUTES.schema}]`);
    if (output) {
      output.textContent = JSON.stringify(schema, null, JSON_PREVIEW_INDENT);
    }
  }

  private setTab = (next: GalleryTab): void => {
    this.tab = next;
    this.details.classList.toggle(GALLERY_CLASS.metadataActive, next === GALLERY_TAB.metadata);
    for (const name of Object.values(GALLERY_TAB)) {
      const button = this.details.querySelector<HTMLElement>(`[${GALLERY_CONTROL_ATTRIBUTES.tab}="${name}"]`)!;
      button.setAttribute(ARIA_ATTRIBUTE.selected, String(name === this.tab));
      // Only the current tab joins the normal Tab sequence. Arrow keys move between tabs.
      button.tabIndex = name === this.tab ? TAB_INDEX.inOrder : TAB_INDEX.programmaticOnly;
      const panel = this.details.querySelector<HTMLElement>(`[${GALLERY_CONTROL_ATTRIBUTES.view}="${name}"]`)!;
      panel.hidden = name !== this.tab;
    }
  };

  private appendDetailsHeader(): void {
    const preset = this.preset!;
    const heading = this.document.createElement(HTML_TAG.h2);
    heading.className = GALLERY_CLASS.title;
    heading.textContent = preset.title;
    const header = this.document.createElement(HTML_TAG.div);
    header.className = GALLERY_CLASS.detailsHeader;
    const toggle = button(this.detailsCollapsed ? DETAILS_VISIBILITY_LABEL.show : DETAILS_VISIBILITY_LABEL.hide, () => {
      this.detailsCollapsed = !this.detailsCollapsed;
      this.details.classList.toggle(GALLERY_CLASS.detailsCollapsed, this.detailsCollapsed);
      toggle.textContent = this.detailsCollapsed ? DETAILS_VISIBILITY_LABEL.show : DETAILS_VISIBILITY_LABEL.hide;
      toggle.setAttribute(ARIA_ATTRIBUTE.expanded, String(!this.detailsCollapsed));
    });
    toggle.setAttribute(ARIA_ATTRIBUTE.expanded, String(!this.detailsCollapsed));
    header.append(heading, toggle);
    this.details.append(header);
    this.details.classList.toggle(GALLERY_CLASS.detailsCollapsed, this.detailsCollapsed);
  }

  private appendDetailsNavigation(): void {
    const preset = this.preset!;
    const contexts = this.document.createElement(HTML_TAG.div);
    contexts.className = GALLERY_CLASS.contexts;
    for (const item of preset.contexts) {
      const control = button(item.label, () => this.actions.select(this.preset!.id, item.id));
      control.setAttribute(ARIA_ATTRIBUTE.pressed, String(this.context!.id === item.id));
      contexts.append(control);
    }

    this.details.append(contexts);
    const tabs = this.document.createElement(HTML_TAG.div);
    tabs.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tablist);
    tabs.setAttribute(ARIA_ATTRIBUTE.label, "Gallery view");

    for (const name of Object.values(GALLERY_TAB)) {
      const control = button(name === GALLERY_TAB.details ? "Details" : "Metadata", () => this.setTab(name));
      control.setAttribute(GALLERY_CONTROL_ATTRIBUTES.tab, name);
      control.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.tab);
      control.addEventListener(DOM_EVENT.keydown, (event) => {
        if (!TAB_NAVIGATION_KEYS.includes(event.key)) {
          return;
        }

        event.preventDefault();
        const next =
          event.key === KEYBOARD_KEY.home
            ? GALLERY_TAB.details
            : event.key === KEYBOARD_KEY.end
              ? GALLERY_TAB.metadata
              : name === GALLERY_TAB.details
                ? GALLERY_TAB.metadata
                : GALLERY_TAB.details;
        this.setTab(next);
        this.details.querySelector<HTMLElement>(`[${GALLERY_CONTROL_ATTRIBUTES.tab}="${next}"]`)?.focus();
      });
      tabs.append(control);
    }

    this.details.append(
      tabs,
      button("Reset Case", () => this.actions.select(this.preset!.id, this.context!.id)),
    );
  }

  private createOverview(): HTMLElement {
    const preset = this.preset!;
    const context = this.context!;
    const overview = this.document.createElement(HTML_TAG.div);
    overview.setAttribute(GALLERY_CONTROL_ATTRIBUTES.view, GALLERY_TAB.details);
    for (const [label, text] of [
      ["Declaration", preset.declaration],
      ["Test", preset.instructions],
      ["Expected", preset.expectedBehavior],
    ]) {
      const heading = this.document.createElement(HTML_TAG.h3);
      heading.textContent = label!;
      const content = this.document.createElement(HTML_TAG.p);
      content.textContent = text!;
      overview.append(heading, content);
    }

    for (const control of context.controls ?? []) {
      const field = this.actions.targetSchema()?.fields.find((field) => field.id === control.fieldId);
      if (field) {
        const wrapper = createGalleryValueEditor(control.label, this.values[field.id] ?? null, (value) =>
          this.actions.updateValue(field, value),
        );
        wrapper.setAttribute(GALLERY_CONTROL_ATTRIBUTES.control, control.fieldId);
        overview.append(wrapper);
      }
    }

    const dataHeading = this.document.createElement(HTML_TAG.h3);
    dataHeading.textContent = "Component Data";
    const output = this.document.createElement(HTML_TAG.pre);
    output.setAttribute(GALLERY_CONTROL_ATTRIBUTES.data, "");
    overview.append(dataHeading, output);

    return overview;
  }

  private createMetadataView(): HTMLElement {
    const context = this.context!;
    const metadata = this.document.createElement(HTML_TAG.div);
    metadata.setAttribute(GALLERY_CONTROL_ATTRIBUTES.view, GALLERY_TAB.metadata);
    const target = this.actions.targetSchema();
    if (target) {
      const metadataEditor = new GalleryMetadataEditor(
        this.catalog(),
        context,
        target,
        this.values,
        this.actions.updateFields,
        this.actions.updateValue,
      );
      metadata.append(metadataEditor.element);
    }

    const schema = this.document.createElement(HTML_TAG.details),
      summary = this.document.createElement(HTML_TAG.summary);
    summary.textContent = "Schema metadata";
    const json = this.document.createElement(HTML_TAG.pre);
    json.setAttribute(GALLERY_CONTROL_ATTRIBUTES.schema, "");
    json.textContent = JSON.stringify(target, null, JSON_PREVIEW_INDENT);
    schema.append(summary, json);
    metadata.append(schema);

    return metadata;
  }
}
