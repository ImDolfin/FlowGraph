import { GALLERY_CLASS, GALLERY_CONTROL_ATTRIBUTES } from "./dom-hooks.js";
import {
  HTML_TAG,
  ARIA_ATTRIBUTE,
  ARIA_ROLE,
  TAB_INDEX,
  INPUT_TYPE,
  DOM_EVENT,
  KEYBOARD_KEY,
  SLOT_ATTRIBUTE,
  TAB_NAVIGATION_KEYS,
} from "../ui/runtime-values.js";
import { GALLERY_ATTRIBUTES } from "../ui/gallery-preview.js";
import { PANEL_KIND, PANEL_ROLE, type BuiltInPanelSchema } from "../contracts/panels.js";
import { AUTHORED_PROPERTY, ELEMENT_KIND } from "../contracts/document.js";
import { METADATA_FIELD_KEYS, METADATA_NAMES } from "../contracts/metadata.js";
import { mountWorkbench } from "../workbench/mount-workbench.js";
import { WORKBENCH_EVENT, type Workbench } from "../workbench/types.js";
import type { ElementSchema, GraphPresentation } from "../contracts/schema.js";
import type { FieldSchema } from "../contracts/fields.js";

import type { JsonValue, MetadataEntry } from "../contracts/json.js";
import {
  GALLERY_LAYOUT,
  type GalleryContext,
  type GalleryPreset,
  type GallerySelection,
  type InspectorGallery,
  type InspectorGalleryOptions,
} from "./types.js";
import { GalleryMetadataEditor, getContextEntity } from "./metadata-editor.js";
import { GALLERY_SCHEMA_MEMBER, getGalleryPath, setGalleryPath } from "./model.js";
import { button, createGalleryValueEditor } from "./value-editor.js";
import { galleryStyles } from "./styles.js";
import { JSON_PREVIEW_INDENT } from "../ui/dom.js";

const MAX_PREVIEW_SCALE = 1;
const EXAMPLE_PREVIEW_ROLES: readonly BuiltInPanelSchema["role"][] = [
  PANEL_ROLE.console, PANEL_ROLE.validation, PANEL_ROLE.json,
];
const COLLAPSE_EXAMPLES_LABEL = "Collapse examples";
const LIVE_PREVIEW_LABEL = "Live preview";
const DETAILS_VISIBILITY_LABEL = { show: "Show details", hide: "Hide details" } as const;
const FILTER_ATTRIBUTES_LABEL = "Filter attributes";
const GALLERY_TOOLBAR_SLOT = "gallery-toolbar-start";
const GALLERY_CONTEXT_MEMBER = { schema: "schema", document: "document" } as const;
const PROJECTED_APPEARANCE_FIELDS: readonly string[] = ["title", "subtitle", "badges", "color"];

const GALLERY_TAB = Object.freeze({ details: "details", metadata: "metadata" } as const);
type GalleryTab = (typeof GALLERY_TAB)[keyof typeof GALLERY_TAB];

/** Mounts an isolated, resettable metadata gallery using the ordinary packaged workbench. */
export function mountInspectorGallery(container: HTMLElement, options: InspectorGalleryOptions): InspectorGallery {
  return new GalleryMount(container, options).mount();
}

class GalleryMount {
  private document!: Document;
  private window!: (Window & typeof globalThis) | null;
  private columns!: boolean;
  private root!: HTMLElement;
  private shadow!: ShadowRoot;
  private toolbarSource!: {
    element: HTMLElement;
    parent: ParentNode | null;
    next: ChildNode | null;
    slot: string | null;
  } | null;
  private toolbarSlot!: HTMLSlotElement | undefined;
  private style!: HTMLStyleElement;
  private layout!: HTMLDivElement;
  private cases!: HTMLElement;
  private preview!: HTMLDivElement;
  private collapse!: HTMLButtonElement;
  private details!: HTMLElement;
  private workbench!: Workbench | null;
  private stopSynchronize!: (() => void) | null;
  private disposed!: boolean;
  private fitFrame!: number;
  private previewObserver!: ResizeObserver | null;
  private preset!: GalleryPreset | undefined;
  private context!: GalleryContext | undefined;
  private tab!: GalleryTab;
  private filter!: string;
  private detailsCollapsed!: boolean;
  private unprojectedAppearance!: GraphPresentation | undefined;
  private metadataEditor!: GalleryMetadataEditor | null;
  private values!: Record<string, JsonValue>;
  private selection!: GallerySelection;
  constructor(
    private readonly container: HTMLElement,
    private readonly options: InspectorGalleryOptions,
  ) {
    this.createShell();
    this.createPreviewHeader();
    this.createDetailsShell();
    this.initializeState();
  }

  private createShell(): void {
    this.document = this.container.ownerDocument;
    this.window = this.document.defaultView;
    this.columns = this.options.layout === GALLERY_LAYOUT.columns;
    this.root = this.document.createElement(HTML_TAG.section);
    this.shadow = this.root.attachShadow({ mode: "open" });
    this.root.setAttribute(GALLERY_ATTRIBUTES.layout, this.columns ? GALLERY_LAYOUT.columns : GALLERY_LAYOUT.overlay);
    this.toolbarSource = this.options.toolbarStart
      ? {
          element: this.options.toolbarStart,
          parent: this.options.toolbarStart.parentNode,
          next: this.options.toolbarStart.nextSibling,
          slot: this.options.toolbarStart.getAttribute(SLOT_ATTRIBUTE),
        }
      : null;
    this.toolbarSlot = this.toolbarSource ? this.document.createElement(HTML_TAG.slot) : undefined;
    if (this.toolbarSource && this.toolbarSlot) {
      this.toolbarSlot.name = GALLERY_TOOLBAR_SLOT;
      this.toolbarSource.element.slot = this.toolbarSlot.name;
      this.root.append(this.toolbarSource.element);
    }

    this.root.className = GALLERY_CLASS.root;
    this.style = this.document.createElement(HTML_TAG.style);
    this.style.textContent = galleryStyles;
    this.layout = this.document.createElement(HTML_TAG.div);
    this.layout.className = GALLERY_CLASS.layout;
    this.cases = this.document.createElement(HTML_TAG.nav);
    this.cases.className = GALLERY_CLASS.cases;
    this.cases.setAttribute(ARIA_ATTRIBUTE.label, "Metadata examples");
    this.preview = this.document.createElement(HTML_TAG.div);
    this.preview.className = GALLERY_CLASS.preview;
  }

  private createPreviewHeader(): void {
    if (this.columns) {
      this.preview.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.region);
      this.preview.setAttribute(ARIA_ATTRIBUTE.label, LIVE_PREVIEW_LABEL);
      const header = this.document.createElement(HTML_TAG.header);
      header.className = GALLERY_CLASS.previewHeader;
      const heading = this.document.createElement(HTML_TAG.h2);
      heading.textContent = LIVE_PREVIEW_LABEL;
      const description = this.document.createElement(HTML_TAG.p);
      description.textContent = "Edit the control, then explore its metadata.";
      header.append(heading, description);
      this.preview.append(header);
    }
  }

  private createDetailsShell(): void {
    this.collapse = button(COLLAPSE_EXAMPLES_LABEL, () => {
      const collapsed = this.layout.classList.toggle(GALLERY_CLASS.casesCollapsed);
      this.collapse.textContent = collapsed ? "›" : "‹";
      this.collapse.setAttribute(ARIA_ATTRIBUTE.label, collapsed ? "Show examples" : COLLAPSE_EXAMPLES_LABEL);
      this.collapse.setAttribute(ARIA_ATTRIBUTE.expanded, String(!collapsed));
    });
    this.collapse.className = GALLERY_CLASS.collapse;
    this.collapse.textContent = "‹";
    this.collapse.setAttribute(ARIA_ATTRIBUTE.label, COLLAPSE_EXAMPLES_LABEL);
    this.collapse.setAttribute(ARIA_ATTRIBUTE.expanded, "true");
    this.details = this.document.createElement(HTML_TAG.aside);
    this.details.className = GALLERY_CLASS.details;
    this.details.setAttribute(ARIA_ATTRIBUTE.label, "Example details");
    this.layout.append(this.cases, this.preview, this.details);
    this.shadow.append(this.style, this.collapse, this.layout);
    this.container.append(this.root);
  }

  private initializeState(): void {
    this.workbench = null;
    this.stopSynchronize = null;
    this.disposed = false;
    this.fitFrame = 0;
    this.previewObserver = null;
    this.tab = GALLERY_TAB.details;
    this.filter = "";
    this.detailsCollapsed = false;
    this.metadataEditor = null;
    this.values = Object.create(null);
    this.selection = { caseId: "", context: "" };
  }

  private assertAlive = (): void => {
    if (this.disposed) {
      throw new Error("The gallery is disposed.");
    }
  };

  private targetSchema = (): ElementSchema | undefined => {
    if (!this.context) {
      return undefined;
    }

    const entity = getContextEntity(this.context) as { type?: string } | undefined;
    return this.context.target.kind === ELEMENT_KIND.node
      ? this.context.schema.nodes.find((item) => item.type === entity?.type)
      : this.context.target.kind === ELEMENT_KIND.connection
        ? this.context.schema.connections.find((item) => item.type === entity?.type)
        : this.context.schema.blocks.find((item) => item.type === entity?.type);
  };

  private synchronize = (): void => {
    if (!this.context || !this.workbench) {
      return;
    }

    Reflect.set(this.context, GALLERY_CONTEXT_MEMBER.document, structuredClone(this.workbench.model.snapshot.document));
    const entity = getContextEntity(this.context);
    for (const field of this.targetSchema()?.fields ?? []) {
      this.values[field.id] = getGalleryPath(entity, field.binding) ?? null;
    }

    const data = this.details.querySelector(`[${GALLERY_CONTROL_ATTRIBUTES.data}]`);
    if (data) {
      data.textContent = JSON.stringify(
        entity && typeof entity === "object" && AUTHORED_PROPERTY.values in entity ? entity.values : entity,
        null,
        JSON_PREVIEW_INDENT,
      );
    }
  };

  private fitPreview = (): void => {
    if (!this.workbench || !this.context || this.disposed) {
      return;
    }

    this.workbench.fitGraph();
    const viewport = this.workbench.graphSnapshot?.viewport;
    const graph = this.context.schema.panels.find(
      (panel) => panel.kind === PANEL_KIND.builtin && panel.role === PANEL_ROLE.graph,
    );
    if (viewport && viewport.scale > MAX_PREVIEW_SCALE && graph) {
      const { width, height } = this.workbench.panelBody(graph.id).getBoundingClientRect();
      this.workbench.setGraphViewport({
        x: width / 2 + (viewport.x - width / 2) / viewport.scale,
        y: height / 2 + (viewport.y - height / 2) / viewport.scale,
        scale: MAX_PREVIEW_SCALE,
      });
    }
  };

  private scheduleFit = (): void => {
    const window = this.window;
    if (!window || this.disposed) {
      return;
    }

    if (this.fitFrame) {
      window.cancelAnimationFrame(this.fitFrame);
    }

    const current = this.workbench;
    this.fitFrame = window.requestAnimationFrame(() => {
      this.fitFrame = window.requestAnimationFrame(() => {
        this.fitFrame = 0;
        if (this.workbench === current && !this.disposed) {
          this.fitPreview();
        }
      });
    });
  };

  private renderPreview = (): void => {
    if (!this.context || this.disposed) {
      return;
    }

    this.stopSynchronize?.();
    this.workbench?.dispose();
    if (this.options.projectSchema) {
      Reflect.set(
        this.context,
        GALLERY_CONTEXT_MEMBER.schema,
        this.options.projectSchema(
          structuredClone(this.context.schema),
          this.context.target,
          structuredClone(this.context.document),
        ),
      );
    }

    this.workbench = mountWorkbench(this.preview, {
      schema: this.context.schema,
      document: this.context.document,
      dataOptions: this.options.dataOptions,
      actions: this.options.actions,
      toolbarStart: this.toolbarSlot,
    });
    this.workbench.root.setAttribute(GALLERY_ATTRIBUTES.preview, "");
    if (this.columns) {
      this.workbench.root.setAttribute(GALLERY_ATTRIBUTES.layout, GALLERY_LAYOUT.columns);
    }

    if (this.columns && this.toolbarSource) {
      this.workbench.root.setAttribute(GALLERY_ATTRIBUTES.applicationToolbar, "");
    }

    this.appendBuiltinPreviewContent();
    this.workbench.model.select({ targets: [this.context.target], primary: this.context.target });
    this.workbench.refresh();
    this.stopSynchronize = this.workbench.on(WORKBENCH_EVENT.change, this.synchronize);
    if (this.columns) {
      this.scheduleFit();
    } else {
      this.fitPreview();
    }

    this.synchronize();
  };

  private updateFields = (fields: readonly FieldSchema[], metadata: readonly MetadataEntry[]): void => {
    this.synchronize();
    const target = this.targetSchema();
    if (!target || !this.context) {
      return;
    }

    Reflect.set(target, GALLERY_SCHEMA_MEMBER.fields, fields);
    Reflect.set(target, GALLERY_SCHEMA_MEMBER.metadata, metadata);

    const graph = metadata.find((entry) => entry.name === METADATA_NAMES.GraphDisplay);
    if (graph && this.context.target.kind === ELEMENT_KIND.node) {
      const binding = (name: JsonValue | undefined) => fields.find((field) => field.id === name)?.binding;
      const title = binding(graph.values[METADATA_FIELD_KEYS.titleField]);
      const subtitle = binding(graph.values[METADATA_FIELD_KEYS.subtitleField]);
      const badges = graph.values[METADATA_FIELD_KEYS.badgeFields];
      Reflect.set(target, GALLERY_SCHEMA_MEMBER.appearance, {
        ...this.unprojectedAppearance,
        ...(title ? { title } : {}),
        ...(subtitle ? { subtitle } : {}),
        badges: (Array.isArray(badges) ? badges : []).map(binding).filter(Boolean),
        ...(typeof graph.values.color === "string" && graph.values.color ? { color: graph.values.color } : {}),
      });
    } else if (this.context.target.kind === ELEMENT_KIND.node) {
      if (this.unprojectedAppearance) {
        Reflect.set(target, GALLERY_SCHEMA_MEMBER.appearance, structuredClone(this.unprojectedAppearance));
      } else {
        Reflect.deleteProperty(target, GALLERY_SCHEMA_MEMBER.appearance);
      }
    }

    this.renderPreview();

    const output = this.details.querySelector(`[${GALLERY_CONTROL_ATTRIBUTES.schema}]`);
    if (output) {
      output.textContent = JSON.stringify(target, null, JSON_PREVIEW_INDENT);
    }
  };

  private updateValue = (field: FieldSchema, value: JsonValue): void => {
    this.synchronize();
    if (!this.context) {
      return;
    }

    const entity = getContextEntity(this.context);
    if (!entity) {
      return;
    }

    setGalleryPath(entity, field.binding, value);
    this.values[field.id] = structuredClone(value);
    this.renderPreview();
  };

  private setTab = (next: GalleryTab): void => {
    this.tab = next;
    this.details.classList.toggle(GALLERY_CLASS.metadataActive, next === GALLERY_TAB.metadata);
    for (const name of Object.values(GALLERY_TAB)) {
      const button = this.details.querySelector<HTMLElement>(`[${GALLERY_CONTROL_ATTRIBUTES.tab}="${name}"]`)!;
      button.setAttribute(ARIA_ATTRIBUTE.selected, String(name === this.tab));
      button.tabIndex = name === this.tab ? TAB_INDEX.inOrder : TAB_INDEX.programmaticOnly;
      const panel = this.details.querySelector<HTMLElement>(`[${GALLERY_CONTROL_ATTRIBUTES.view}="${name}"]`)!;
      panel.hidden = name !== this.tab;
    }
  };

  private renderDetails = (): void => {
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
    this.synchronize();
  };

  private renderCases = (): void => {
    const top = this.cases.scrollTop;
    this.cases.replaceChildren();
    const title = this.document.createElement(HTML_TAG.h2);
    title.textContent = this.columns ? "Control examples" : "Inspector Attribute Gallery";
    this.cases.append(title);
    const search = this.document.createElement(HTML_TAG.input);
    search.type = INPUT_TYPE.search;
    search.placeholder = FILTER_ATTRIBUTES_LABEL;
    search.setAttribute(ARIA_ATTRIBUTE.label, FILTER_ATTRIBUTES_LABEL);
    search.value = this.filter;
    search.addEventListener(DOM_EVENT.input, () => {
      const start = search.selectionStart,
        end = search.selectionEnd;
      this.filter = search.value;
      this.renderCases();
      const next = this.cases.querySelector<HTMLInputElement>(HTML_TAG.input)!;
      next.focus();
      if (start !== null && end !== null) {
        next.setSelectionRange(start, end);
      }
    });
    this.cases.append(search);
    const groups = new Map<string, GalleryPreset[]>();
    for (const example of this.options.catalog.presets) {
      if (
        `${example.title} ${example.category} ${example.metadataNames.join(" ")}`
          .toLowerCase()
          .includes(this.filter.toLowerCase())
      ) {
        groups.set(example.category, [...(groups.get(example.category) ?? []), example]);
      }
    }

    for (const [category, presets] of groups) {
      const heading = this.document.createElement(HTML_TAG.h3);
      heading.textContent = category;
      this.cases.append(heading);
      for (const example of presets) {
        const control = button(example.title, () => this.select(example.id));
        control.title = example.id;
        control.setAttribute(GALLERY_CONTROL_ATTRIBUTES.case, example.id);
        control.setAttribute(ARIA_ATTRIBUTE.current, String(this.selection.caseId === example.id));
        this.cases.append(control);
      }
    }

    this.cases.scrollTop = top;
  };

  private select = (caseId: string, contextId?: string): void => {
    this.assertAlive();

    const selected = this.options.catalog.presets.find((item) => item.id === caseId) ?? this.options.catalog.presets[0];
    if (!selected) {
      this.details.textContent = "The gallery has no available examples.";
      return;
    }

    const source = contextId ? selected.contexts.find((item) => item.id === contextId) : selected.contexts[0];
    if (!source) {
      this.details.textContent = `Example '${selected.id}' does not support context '${contextId}'.`;
      return;
    }

    this.preset = selected;
    this.context = structuredClone(source);
    const definition = this.targetSchema();
    const appearance = structuredClone((definition as { appearance?: GraphPresentation } | undefined)?.appearance);
    if (appearance && (definition?.metadata ?? []).some((entry) => entry.name === METADATA_NAMES.GraphDisplay)) {
      const unrelated = Object.fromEntries(
          Object.entries(appearance).filter(([name]) => !PROJECTED_APPEARANCE_FIELDS.includes(name)),
      );
      this.unprojectedAppearance = Object.keys(unrelated).length ? unrelated : undefined;
    } else {
      this.unprojectedAppearance = appearance;
    }

    this.selection = { caseId: selected.id, context: source.id };

    this.options.onSelectionChange?.({ ...this.selection });
    this.renderPreview();
    this.renderCases();
    this.renderDetails();
  };

  private dispose = (): void => {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.stopSynchronize?.();
    this.previewObserver?.disconnect();
    if (this.fitFrame && this.window) {
      this.window.cancelAnimationFrame(this.fitFrame);
    }

    this.fitFrame = 0;
    this.workbench?.dispose();
    this.workbench = null;
    if (this.toolbarSource) {
      if (this.toolbarSource.parent) {
        this.toolbarSource.parent.insertBefore(
          this.toolbarSource.element,
          this.toolbarSource.next?.parentNode === this.toolbarSource.parent ? this.toolbarSource.next : null,
        );
      } else {
        this.toolbarSource.element.remove();
      }

      if (this.toolbarSource.slot === null) {
        this.toolbarSource.element.removeAttribute(SLOT_ATTRIBUTE);
      } else {
        this.toolbarSource.element.setAttribute(SLOT_ATTRIBUTE, this.toolbarSource.slot);
      }
    }

    this.root.remove();
  };

  mount(): InspectorGallery {
    if (this.columns && this.window?.ResizeObserver) {
      this.previewObserver = new this.window.ResizeObserver(this.scheduleFit);
      this.previewObserver.observe(this.preview);
    }

    try {
      this.select(this.options.initialCaseId ?? this.options.catalog.presets[0]?.id ?? "", this.options.initialContext);
    } catch (failure) {
      this.dispose();
      throw failure;
    }

    const snapshot = () => ({ ...this.selection });
    return {
      root: this.root,
      get snapshot() {
        return snapshot();
      },
      select: this.select,
      focus: (target) => {
        this.assertAlive();
        this.workbench?.model.select({ targets: [target], primary: target });
        this.workbench?.refresh();
        this.workbench?.fitGraph(true);
      },
      dispose: this.dispose,
    };
  }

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
      const control = button(item.label, () => this.select(this.preset!.id, item.id));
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
      button("Reset Case", () => this.select(this.preset!.id, this.context!.id)),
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
      const field = this.targetSchema()?.fields.find((field) => field.id === control.fieldId);
      if (field) {
        const wrapper = createGalleryValueEditor(control.label, this.values[field.id] ?? null, (value) =>
          this.updateValue(field, value),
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
    const target = this.targetSchema();
    if (target) {
      this.metadataEditor = new GalleryMetadataEditor(
        this.options.catalog,
        context,
        target,
        this.values,
        this.updateFields,
        this.updateValue,
      );
      metadata.append(this.metadataEditor.element);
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

  private appendBuiltinPreviewContent(): void {
    const context = this.context!;
    const workbench = this.workbench!;

    for (const panel of context.schema.panels) {
      if (panel.kind === PANEL_KIND.builtin && EXAMPLE_PREVIEW_ROLES.includes(panel.role)) {
        const body = workbench.panelBody(panel.id),
          content = this.document.createElement(panel.role === PANEL_ROLE.json ? "pre" : "p");
        content.textContent =
          panel.role === PANEL_ROLE.json
            ? JSON.stringify(context.document, null, JSON_PREVIEW_INDENT)
            : panel.role === PANEL_ROLE.console
              ? "No actions logged yet."
              : "No validation issues displayed.";
        body.append(content);
      }
    }
  }
}
