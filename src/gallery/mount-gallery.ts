import { mountWorkbench } from "../workbench/mount-workbench.js";
import type { Workbench } from "../workbench/types.js";
import type { ElementSchema, EditorSchema, GraphPresentation } from "../contracts/schema.js";
import type { FieldSchema } from "../contracts/fields.js";
import type { EditorDocument } from "../contracts/document.js";
import type { JsonObject, JsonValue, MetadataEntry } from "../contracts/json.js";
import type { GalleryContext, GalleryPreset, GallerySelection, InspectorGallery, InspectorGalleryOptions } from "./types.js";
import { GalleryMetadataEditor, getContextEntity } from "./metadata-editor.js";
import { getGalleryPath, setGalleryPath } from "./model.js";
import { button, createGalleryValueEditor } from "./value-editor.js";
import { galleryStyles } from "./styles.js";

/** Mounts an isolated, resettable metadata gallery using the ordinary packaged workbench. */
export function mountInspectorGallery(container: HTMLElement, options: InspectorGalleryOptions): InspectorGallery {
  const document = container.ownerDocument;
  const window = document.defaultView;
  const columns = options.layout === "columns";
  const root = document.createElement("section"), shadow = root.attachShadow({ mode: "open" });
  root.dataset.galleryLayout = columns ? "columns" : "overlay";
  const toolbarSource = options.toolbarStart ? { element: options.toolbarStart, parent: options.toolbarStart.parentNode, next: options.toolbarStart.nextSibling, slot: options.toolbarStart.getAttribute("slot") } : null;
  const toolbarSlot = toolbarSource ? document.createElement("slot") : undefined;
  if (toolbarSource && toolbarSlot) {
    toolbarSlot.name = "gallery-toolbar-start";
    toolbarSource.element.slot = toolbarSlot.name; root.append(toolbarSource.element);
  }
  root.className = "flowgraph-gallery"; const style = document.createElement("style"); style.textContent = galleryStyles;
  const layout = document.createElement("div"); layout.className = "fg-gallery";
  const cases = document.createElement("nav"); cases.className = "fg-gallery-cases"; cases.setAttribute("aria-label", "Metadata examples");
  const preview = document.createElement("div"); preview.className = "fg-gallery-preview";
  if (columns) {
    preview.setAttribute("role", "region"); preview.setAttribute("aria-label", "Live preview");
    const header = document.createElement("header"); header.className = "fg-gallery-preview-header";
    const heading = document.createElement("h2"); heading.textContent = "Live preview";
    const description = document.createElement("p"); description.textContent = "Edit the control, then explore its metadata.";
    header.append(heading, description); preview.append(header);
  }
  const collapse = button("Collapse examples", () => {
    const collapsed = layout.classList.toggle("cases-collapsed");
    collapse.textContent = collapsed ? "›" : "‹"; collapse.setAttribute("aria-label", collapsed ? "Show examples" : "Collapse examples");
    collapse.setAttribute("aria-expanded", String(!collapsed));
  });
  collapse.className = "fg-gallery-collapse"; collapse.textContent = "‹"; collapse.setAttribute("aria-label", "Collapse examples"); collapse.setAttribute("aria-expanded", "true");
  const details = document.createElement("aside"); details.className = "fg-gallery-details"; details.setAttribute("aria-label", "Example details");
  layout.append(cases, preview, details); shadow.append(style, collapse, layout); container.append(root);
  let workbench: Workbench | null = null, observer: MutationObserver | null = null, disposed = false;
  let fitFrame = 0;
  let previewObserver: ResizeObserver | null = null;
  let preset: GalleryPreset | undefined, context: GalleryContext | undefined, tab: "details" | "metadata" = "details";
  let filter = "", detailsCollapsed = false;
  let unprojectedAppearance: GraphPresentation | undefined;
  let metadataEditor: GalleryMetadataEditor | null = null;
  const values: Record<string, JsonValue> = Object.create(null);
  let selection: GallerySelection = { caseId: "", context: "" };
  const assertAlive = (): void => { if (disposed) throw new Error("The gallery is disposed."); };
  const targetSchema = (): ElementSchema | undefined => {
    if (!context) return undefined; const entity = getContextEntity(context) as { type?: string } | undefined;
    return context.target.kind === "node" ? context.schema.nodes.find(item => item.type === entity?.type)
      : context.target.kind === "connection" ? context.schema.connections.find(item => item.type === entity?.type)
      : context.schema.blocks.find(item => item.type === entity?.type);
  };
  const synchronize = (): void => {
    if (!context || !workbench) return;
    Reflect.set(context, "document", workbench.model.snapshot.document);
    const entity = getContextEntity(context);
    for (const field of targetSchema()?.fields ?? []) values[field.id] = getGalleryPath(entity, field.binding) ?? null;
    const data = details.querySelector("[data-gallery-data]"); if (data) data.textContent = JSON.stringify(entity && typeof entity === "object" && "values" in entity ? entity.values : entity, null, 2);
  };
  const fitPreview = (): void => {
    if (!workbench || !context || disposed) return;
    workbench.fitGraph();
    const viewport = workbench.graphSnapshot?.viewport;
    const graph = context.schema.panels.find(panel => panel.kind === "builtin" && panel.role === "graph");
    if (viewport && viewport.scale > 1 && graph) {
      const { width, height } = workbench.panelBody(graph.id).getBoundingClientRect();
      workbench.setGraphViewport({ x: width / 2 + (viewport.x - width / 2) / viewport.scale,
        y: height / 2 + (viewport.y - height / 2) / viewport.scale, scale: 1 });
    }
  };
  const scheduleFit = (): void => {
    if (!window || disposed) return;
    if (fitFrame) window.cancelAnimationFrame(fitFrame);
    const current = workbench;
    fitFrame = window.requestAnimationFrame(() => {
      fitFrame = window.requestAnimationFrame(() => {
        fitFrame = 0;
        if (workbench === current && !disposed) fitPreview();
      });
    });
  };
  const renderPreview = (): void => {
    if (!context || disposed) return;
    observer?.disconnect(); workbench?.dispose();
    if (options.projectSchema) Reflect.set(context, "schema", options.projectSchema(structuredClone(context.schema), context.target, structuredClone(context.document)));
    workbench = mountWorkbench(preview, { schema: context.schema, document: context.document, dataOptions: options.dataOptions, actions: options.actions, toolbarStart: toolbarSlot });
    workbench.root.dataset.galleryPreview = "";
    if (columns) workbench.root.dataset.galleryLayout = "columns";
    if (columns && toolbarSource) workbench.root.dataset.galleryApplicationToolbar = "";
    for (const panel of context.schema.panels) if (panel.kind === "builtin" && ["console", "validation", "json"].includes(panel.role)) {
      const body = workbench.panelBody(panel.id), content = document.createElement(panel.role === "json" ? "pre" : "p");
      content.textContent = panel.role === "json" ? JSON.stringify(context.document, null, 2) : panel.role === "console" ? "No actions logged yet." : "No validation issues displayed.";
      body.append(content);
    }
    workbench.model.select({ targets: [context.target], primary: context.target }); workbench.refresh();
    observer = new MutationObserver(synchronize); observer.observe(workbench.root.shadowRoot!, { childList: true, subtree: true, attributes: true, characterData: true });
    if (columns) scheduleFit(); else fitPreview();
    synchronize();
  };
  const updateFields = (fields: readonly FieldSchema[], metadata: readonly MetadataEntry[]): void => {
    synchronize(); const target = targetSchema(); if (!target || !context) return;
    Reflect.set(target, "fields", fields); Reflect.set(target, "metadata", metadata);
    const graph = metadata.find(entry => entry.name === "GraphDisplay");
    if (graph && context.target.kind === "node") {
      const binding = (name: JsonValue | undefined) => fields.find(field => field.id === name)?.binding;
      Reflect.set(target, "appearance", { ...unprojectedAppearance, ...(binding(graph.values.titleField) ? { title: binding(graph.values.titleField) } : {}),
        ...(binding(graph.values.subtitleField) ? { subtitle: binding(graph.values.subtitleField) } : {}),
        badges: (Array.isArray(graph.values.badgeFields) ? graph.values.badgeFields : []).map(binding).filter(Boolean),
        ...(typeof graph.values.color === "string" && graph.values.color ? { color: graph.values.color } : {}) });
    } else if (context.target.kind === "node") {
      if (unprojectedAppearance) Reflect.set(target, "appearance", structuredClone(unprojectedAppearance));
      else Reflect.deleteProperty(target, "appearance");
    }
    renderPreview(); const output = details.querySelector("[data-gallery-schema]"); if (output) output.textContent = JSON.stringify(target, null, 2);
  };
  const updateValue = (field: FieldSchema, value: JsonValue): void => {
    synchronize(); if (!context) return; const entity = getContextEntity(context); if (!entity) return;
    setGalleryPath(entity, field.binding, value); values[field.id] = structuredClone(value); renderPreview();
  };
  const setTab = (next: "details" | "metadata"): void => {
    tab = next; details.classList.toggle("is-metadata", next === "metadata");
    for (const name of ["details", "metadata"]) {
      const button = details.querySelector<HTMLElement>(`[data-gallery-tab="${name}"]`)!; button.setAttribute("aria-selected", String(name === tab)); button.tabIndex = name === tab ? 0 : -1;
      const panel = details.querySelector<HTMLElement>(`[data-gallery-view="${name}"]`)!; panel.hidden = name !== tab;
    }
  };
  const renderDetails = (): void => {
    if (!preset || !context) return;
    const top = details.scrollTop; details.replaceChildren();
    const heading = document.createElement("h2"); heading.className = "fg-gallery-title"; heading.textContent = preset.title;
    const header = document.createElement("div"); header.className = "fg-gallery-details-header";
    const toggle = button(detailsCollapsed ? "Show details" : "Hide details", () => { detailsCollapsed = !detailsCollapsed; details.classList.toggle("details-collapsed", detailsCollapsed); toggle.textContent = detailsCollapsed ? "Show details" : "Hide details"; toggle.setAttribute("aria-expanded", String(!detailsCollapsed)); }); toggle.setAttribute("aria-expanded", String(!detailsCollapsed));
    header.append(heading, toggle); details.append(header); details.classList.toggle("details-collapsed", detailsCollapsed);
    const contexts = document.createElement("div"); contexts.className = "fg-gallery-contexts";
    for (const item of preset.contexts) { const control = button(item.label, () => select(preset!.id, item.id)); control.setAttribute("aria-pressed", String(context!.id === item.id)); contexts.append(control); }
    details.append(contexts);
    const tabs = document.createElement("div"); tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", "Gallery view");
    for (const name of ["details", "metadata"] as const) {
      const control = button(name === "details" ? "Details" : "Metadata", () => setTab(name)); control.dataset.galleryTab = name; control.setAttribute("role", "tab");
      control.addEventListener("keydown", event => { if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; event.preventDefault();
        const next = event.key === "Home" ? "details" : event.key === "End" ? "metadata" : name === "details" ? "metadata" : "details"; setTab(next); details.querySelector<HTMLElement>(`[data-gallery-tab="${next}"]`)?.focus(); });
      tabs.append(control);
    }
    details.append(tabs, button("Reset Case", () => select(preset!.id, context!.id)));
    const overview = document.createElement("div"); overview.dataset.galleryView = "details";
    for (const [label, text] of [["Declaration", preset.declaration], ["Test", preset.instructions], ["Expected", preset.expectedBehavior]]) {
      const heading = document.createElement("h3"); heading.textContent = label!; const content = document.createElement("p"); content.textContent = text!; overview.append(heading, content);
    }
    for (const control of context.controls ?? []) { const field = targetSchema()?.fields.find(field => field.id === control.fieldId); if (field) {
      const wrapper = createGalleryValueEditor(control.label, values[field.id] ?? null, value => updateValue(field, value));
      wrapper.dataset.galleryControl = control.fieldId; overview.append(wrapper);
    } }
    const dataHeading = document.createElement("h3"); dataHeading.textContent = "Component Data";
    const output = document.createElement("pre"); output.dataset.galleryData = ""; overview.append(dataHeading, output);
    const metadata = document.createElement("div"); metadata.dataset.galleryView = "metadata";
    const target = targetSchema(); if (target) { metadataEditor = new GalleryMetadataEditor(options.catalog, context, target, values, updateFields, updateValue); metadata.append(metadataEditor.element); }
    const schema = document.createElement("details"), summary = document.createElement("summary"); summary.textContent = "Schema metadata";
    const json = document.createElement("pre"); json.dataset.gallerySchema = ""; json.textContent = JSON.stringify(target, null, 2); schema.append(summary, json); metadata.append(schema);
    details.append(overview, metadata); setTab(tab); details.scrollTop = top; synchronize();
  };
  const renderCases = (): void => {
    const top = cases.scrollTop; cases.replaceChildren();
    const title = document.createElement("h2"); title.textContent = columns ? "Control examples" : "Inspector Attribute Gallery"; cases.append(title);
    const search = document.createElement("input"); search.type = "search"; search.placeholder = "Filter attributes"; search.setAttribute("aria-label", "Filter attributes"); search.value = filter;
    search.addEventListener("input", () => { const start = search.selectionStart, end = search.selectionEnd; filter = search.value; renderCases(); const next = cases.querySelector<HTMLInputElement>("input")!; next.focus(); if (start !== null && end !== null) next.setSelectionRange(start, end); }); cases.append(search);
    const groups = new Map<string, GalleryPreset[]>(); for (const example of options.catalog.presets) if (`${example.title} ${example.category} ${example.metadataNames.join(" ")}`.toLowerCase().includes(filter.toLowerCase())) groups.set(example.category, [...groups.get(example.category) ?? [], example]);
    for (const [category, presets] of groups) { const heading = document.createElement("h3"); heading.textContent = category; cases.append(heading);
      for (const example of presets) { const control = button(example.title, () => select(example.id)); control.title = example.id; control.dataset.galleryCase = example.id;
        control.setAttribute("aria-current", String(selection.caseId === example.id)); cases.append(control); }
    }
    cases.scrollTop = top;
  };
  const select = (caseId: string, contextId?: string): void => {
    assertAlive(); const selected = options.catalog.presets.find(item => item.id === caseId) ?? options.catalog.presets[0];
    if (!selected) { details.textContent = "The gallery has no available examples."; return; }
    const source = contextId ? selected.contexts.find(item => item.id === contextId) : selected.contexts[0];
    if (!source) { details.textContent = `Example '${selected.id}' does not support context '${contextId}'.`; return; }
    preset = selected; context = structuredClone(source);
    const definition = targetSchema();
    const appearance = structuredClone((definition as { appearance?: GraphPresentation } | undefined)?.appearance);
    if (appearance && (definition?.metadata ?? []).some(entry => entry.name === "GraphDisplay")) {
      const unrelated = Object.fromEntries(Object.entries(appearance).filter(([name]) => !["title", "subtitle", "badges", "color"].includes(name)));
      unprojectedAppearance = Object.keys(unrelated).length ? unrelated : undefined;
    } else unprojectedAppearance = appearance;
    selection = { caseId: selected.id, context: source.id }; options.onSelectionChange?.({ ...selection }); renderPreview(); renderCases(); renderDetails();
  };
  const dispose = (): void => {
    if (disposed) return;
    disposed = true; observer?.disconnect(); previewObserver?.disconnect();
    if (fitFrame && window) window.cancelAnimationFrame(fitFrame);
    fitFrame = 0; workbench?.dispose(); workbench = null;
    if (toolbarSource) {
      if (toolbarSource.parent) toolbarSource.parent.insertBefore(toolbarSource.element, toolbarSource.next?.parentNode === toolbarSource.parent ? toolbarSource.next : null);
      else toolbarSource.element.remove();
      if (toolbarSource.slot === null) toolbarSource.element.removeAttribute("slot"); else toolbarSource.element.setAttribute("slot", toolbarSource.slot);
    }
    root.remove();
  };
  if (columns && window?.ResizeObserver) {
    previewObserver = new window.ResizeObserver(scheduleFit); previewObserver.observe(preview);
  }
  try { select(options.initialCaseId ?? options.catalog.presets[0]?.id ?? "", options.initialContext); }
  catch (failure) { dispose(); throw failure; }
  return { root, get snapshot() { return { ...selection }; }, select,
    focus(target) { assertAlive(); workbench?.model.select({ targets: [target], primary: target }); workbench?.refresh(); workbench?.fitGraph(true); },
    dispose };
}

