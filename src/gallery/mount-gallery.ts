import { mountWorkbench } from "../workbench/mount-workbench.js";
import type { Workbench } from "../workbench/types.js";
import type { ElementSchema, GraphPresentation } from "../contracts/schema.js";
import type { FieldSchema } from "../contracts/fields.js";

import type { JsonValue, MetadataEntry } from "../contracts/json.js";
import type {
  GalleryContext,
  GalleryPreset,
  GallerySelection,
  InspectorGallery,
  InspectorGalleryOptions,
} from "./types.js";
import { GalleryMetadataEditor, getContextEntity } from "./metadata-editor.js";
import { getGalleryPath, setGalleryPath } from "./model.js";
import { button, createGalleryValueEditor } from "./value-editor.js";
import { galleryStyles } from "./styles.js";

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
  private tab!: "details" | "metadata";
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
    this.columns = this.options.layout === "columns";
    this.root = this.document.createElement("section");
    this.shadow = this.root.attachShadow({ mode: "open" });
    this.root.dataset.galleryLayout = this.columns ? "columns" : "overlay";
    this.toolbarSource = this.options.toolbarStart
      ? {
          element: this.options.toolbarStart,
          parent: this.options.toolbarStart.parentNode,
          next: this.options.toolbarStart.nextSibling,
          slot: this.options.toolbarStart.getAttribute("slot"),
        }
      : null;
    this.toolbarSlot = this.toolbarSource ? this.document.createElement("slot") : undefined;
    if (this.toolbarSource && this.toolbarSlot) {
      this.toolbarSlot.name = "gallery-toolbar-start";
      this.toolbarSource.element.slot = this.toolbarSlot.name;
      this.root.append(this.toolbarSource.element);
    }

    this.root.className = "flowgraph-gallery";
    this.style = this.document.createElement("style");
    this.style.textContent = galleryStyles;
    this.layout = this.document.createElement("div");
    this.layout.className = "fg-gallery";
    this.cases = this.document.createElement("nav");
    this.cases.className = "fg-gallery-cases";
    this.cases.setAttribute("aria-label", "Metadata examples");
    this.preview = this.document.createElement("div");
    this.preview.className = "fg-gallery-preview";
  }

  private createPreviewHeader(): void {
    if (this.columns) {
      this.preview.setAttribute("role", "region");
      this.preview.setAttribute("aria-label", "Live preview");
      const header = this.document.createElement("header");
      header.className = "fg-gallery-preview-header";
      const heading = this.document.createElement("h2");
      heading.textContent = "Live preview";
      const description = this.document.createElement("p");
      description.textContent = "Edit the control, then explore its metadata.";
      header.append(heading, description);
      this.preview.append(header);
    }
  }

  private createDetailsShell(): void {
    this.collapse = button("Collapse examples", () => {
      const collapsed = this.layout.classList.toggle("cases-collapsed");
      this.collapse.textContent = collapsed ? "›" : "‹";
      this.collapse.setAttribute("aria-label", collapsed ? "Show examples" : "Collapse examples");
      this.collapse.setAttribute("aria-expanded", String(!collapsed));
    });
    this.collapse.className = "fg-gallery-collapse";
    this.collapse.textContent = "‹";
    this.collapse.setAttribute("aria-label", "Collapse examples");
    this.collapse.setAttribute("aria-expanded", "true");
    this.details = this.document.createElement("aside");
    this.details.className = "fg-gallery-details";
    this.details.setAttribute("aria-label", "Example details");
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
    this.tab = "details";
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
    return this.context.target.kind === "node"
      ? this.context.schema.nodes.find((item) => item.type === entity?.type)
      : this.context.target.kind === "connection"
        ? this.context.schema.connections.find((item) => item.type === entity?.type)
        : this.context.schema.blocks.find((item) => item.type === entity?.type);
  };

  private synchronize = (): void => {
    if (!this.context || !this.workbench) {
      return;
    }

    Reflect.set(this.context, "document", structuredClone(this.workbench.model.snapshot.document));
    const entity = getContextEntity(this.context);
    for (const field of this.targetSchema()?.fields ?? []) {
      this.values[field.id] = getGalleryPath(entity, field.binding) ?? null;
    }

    const data = this.details.querySelector("[data-gallery-data]");
    if (data) {
      data.textContent = JSON.stringify(
        entity && typeof entity === "object" && "values" in entity ? entity.values : entity,
        null,
        2,
      );
    }
  };

  private fitPreview = (): void => {
    if (!this.workbench || !this.context || this.disposed) {
      return;
    }

    this.workbench.fitGraph();
    const viewport = this.workbench.graphSnapshot?.viewport;
    const graph = this.context.schema.panels.find((panel) => panel.kind === "builtin" && panel.role === "graph");
    if (viewport && viewport.scale > 1 && graph) {
      const { width, height } = this.workbench.panelBody(graph.id).getBoundingClientRect();
      this.workbench.setGraphViewport({
        x: width / 2 + (viewport.x - width / 2) / viewport.scale,
        y: height / 2 + (viewport.y - height / 2) / viewport.scale,
        scale: 1,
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
        "schema",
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
    this.workbench.root.dataset.galleryPreview = "";
    if (this.columns) {
      this.workbench.root.dataset.galleryLayout = "columns";
    }

    if (this.columns && this.toolbarSource) {
      this.workbench.root.dataset.galleryApplicationToolbar = "";
    }

    this.appendBuiltinPreviewContent();
    this.workbench.model.select({ targets: [this.context.target], primary: this.context.target });
    this.workbench.refresh();
    this.stopSynchronize = this.workbench.on("change", this.synchronize);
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

    Reflect.set(target, "fields", fields);
    Reflect.set(target, "metadata", metadata);

    const graph = metadata.find((entry) => entry.name === "GraphDisplay");
    if (graph && this.context.target.kind === "node") {
      const binding = (name: JsonValue | undefined) => fields.find((field) => field.id === name)?.binding;
      Reflect.set(target, "appearance", {
        ...this.unprojectedAppearance,
        ...(binding(graph.values.titleField) ? { title: binding(graph.values.titleField) } : {}),
        ...(binding(graph.values.subtitleField) ? { subtitle: binding(graph.values.subtitleField) } : {}),
        badges: (Array.isArray(graph.values.badgeFields) ? graph.values.badgeFields : []).map(binding).filter(Boolean),
        ...(typeof graph.values.color === "string" && graph.values.color ? { color: graph.values.color } : {}),
      });
    } else if (this.context.target.kind === "node") {
      if (this.unprojectedAppearance) {
        Reflect.set(target, "appearance", structuredClone(this.unprojectedAppearance));
      } else {
        Reflect.deleteProperty(target, "appearance");
      }
    }

    this.renderPreview();

    const output = this.details.querySelector("[data-gallery-schema]");
    if (output) {
      output.textContent = JSON.stringify(target, null, 2);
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

  private setTab = (next: "details" | "metadata"): void => {
    this.tab = next;
    this.details.classList.toggle("is-metadata", next === "metadata");
    for (const name of ["details", "metadata"]) {
      const button = this.details.querySelector<HTMLElement>(`[data-gallery-tab="${name}"]`)!;
      button.setAttribute("aria-selected", String(name === this.tab));
      button.tabIndex = name === this.tab ? 0 : -1;
      const panel = this.details.querySelector<HTMLElement>(`[data-gallery-view="${name}"]`)!;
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
    const title = this.document.createElement("h2");
    title.textContent = this.columns ? "Control examples" : "Inspector Attribute Gallery";
    this.cases.append(title);
    const search = this.document.createElement("input");
    search.type = "search";
    search.placeholder = "Filter attributes";
    search.setAttribute("aria-label", "Filter attributes");
    search.value = this.filter;
    search.addEventListener("input", () => {
      const start = search.selectionStart,
        end = search.selectionEnd;
      this.filter = search.value;
      this.renderCases();
      const next = this.cases.querySelector<HTMLInputElement>("input")!;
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
      const heading = this.document.createElement("h3");
      heading.textContent = category;
      this.cases.append(heading);
      for (const example of presets) {
        const control = button(example.title, () => this.select(example.id));
        control.title = example.id;
        control.dataset.galleryCase = example.id;
        control.setAttribute("aria-current", String(this.selection.caseId === example.id));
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
    if (appearance && (definition?.metadata ?? []).some((entry) => entry.name === "GraphDisplay")) {
      const unrelated = Object.fromEntries(
        Object.entries(appearance).filter(([name]) => !["title", "subtitle", "badges", "color"].includes(name)),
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
        this.toolbarSource.element.removeAttribute("slot");
      } else {
        this.toolbarSource.element.setAttribute("slot", this.toolbarSource.slot);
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
    const heading = this.document.createElement("h2");
    heading.className = "fg-gallery-title";
    heading.textContent = preset.title;
    const header = this.document.createElement("div");
    header.className = "fg-gallery-details-header";
    const toggle = button(this.detailsCollapsed ? "Show details" : "Hide details", () => {
      this.detailsCollapsed = !this.detailsCollapsed;
      this.details.classList.toggle("details-collapsed", this.detailsCollapsed);
      toggle.textContent = this.detailsCollapsed ? "Show details" : "Hide details";
      toggle.setAttribute("aria-expanded", String(!this.detailsCollapsed));
    });
    toggle.setAttribute("aria-expanded", String(!this.detailsCollapsed));
    header.append(heading, toggle);
    this.details.append(header);
    this.details.classList.toggle("details-collapsed", this.detailsCollapsed);
  }

  private appendDetailsNavigation(): void {
    const preset = this.preset!;
    const contexts = this.document.createElement("div");
    contexts.className = "fg-gallery-contexts";
    for (const item of preset.contexts) {
      const control = button(item.label, () => this.select(this.preset!.id, item.id));
      control.setAttribute("aria-pressed", String(this.context!.id === item.id));
      contexts.append(control);
    }

    this.details.append(contexts);
    const tabs = this.document.createElement("div");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Gallery view");

    for (const name of ["details", "metadata"] as const) {
      const control = button(name === "details" ? "Details" : "Metadata", () => this.setTab(name));
      control.dataset.galleryTab = name;
      control.setAttribute("role", "tab");
      control.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
          return;
        }

        event.preventDefault();
        const next =
          event.key === "Home"
            ? "details"
            : event.key === "End"
              ? "metadata"
              : name === "details"
                ? "metadata"
                : "details";
        this.setTab(next);
        this.details.querySelector<HTMLElement>(`[data-gallery-tab="${next}"]`)?.focus();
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
    const overview = this.document.createElement("div");
    overview.dataset.galleryView = "details";
    for (const [label, text] of [
      ["Declaration", preset.declaration],
      ["Test", preset.instructions],
      ["Expected", preset.expectedBehavior],
    ]) {
      const heading = this.document.createElement("h3");
      heading.textContent = label!;
      const content = this.document.createElement("p");
      content.textContent = text!;
      overview.append(heading, content);
    }

    for (const control of context.controls ?? []) {
      const field = this.targetSchema()?.fields.find((field) => field.id === control.fieldId);
      if (field) {
        const wrapper = createGalleryValueEditor(control.label, this.values[field.id] ?? null, (value) =>
          this.updateValue(field, value),
        );
        wrapper.dataset.galleryControl = control.fieldId;
        overview.append(wrapper);
      }
    }

    const dataHeading = this.document.createElement("h3");
    dataHeading.textContent = "Component Data";
    const output = this.document.createElement("pre");
    output.dataset.galleryData = "";
    overview.append(dataHeading, output);

    return overview;
  }

  private createMetadataView(): HTMLElement {
    const context = this.context!;
    const metadata = this.document.createElement("div");
    metadata.dataset.galleryView = "metadata";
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

    const schema = this.document.createElement("details"),
      summary = this.document.createElement("summary");
    summary.textContent = "Schema metadata";
    const json = this.document.createElement("pre");
    json.dataset.gallerySchema = "";
    json.textContent = JSON.stringify(target, null, 2);
    schema.append(summary, json);
    metadata.append(schema);

    return metadata;
  }

  private appendBuiltinPreviewContent(): void {
    const context = this.context!;
    const workbench = this.workbench!;

    for (const panel of context.schema.panels) {
      if (panel.kind === "builtin" && ["console", "validation", "json"].includes(panel.role)) {
        const body = workbench.panelBody(panel.id),
          content = this.document.createElement(panel.role === "json" ? "pre" : "p");
        content.textContent =
          panel.role === "json"
            ? JSON.stringify(context.document, null, 2)
            : panel.role === "console"
              ? "No actions logged yet."
              : "No validation issues displayed.";
        body.append(content);
      }
    }
  }
}
