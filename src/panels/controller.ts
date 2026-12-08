import type { BindingContext } from "../bindings/evaluate.js";
import { equalJson } from "../bindings/json-path.js";
import type { FieldSchema, OptionItem } from "../contracts/fields.js";
import type { JsonObject, JsonValue } from "../contracts/json.js";
import type { CustomPanelSchema, PanelAction, PanelLayoutItem, PanelList } from "../contracts/panels.js";
import type { ActionProvider, DataOptionsProvider, OperationProvider, RequestContext } from "../contracts/providers.js";
import { cloneJson } from "../contracts/serialization.js";
import type { DocumentModel } from "../editing/document-model.js";
import { EditorServices } from "../services/editor-services.js";
import { resizeMultilineControls } from "../fields/controls.js";
import { FieldViewPool } from "../fields/field-view.js";
import type { MetadataHintRegistry } from "../fields/metadata-registry.js";
import { appendControlSuffix, appendFieldHelp, appendFieldMessages, decorateField } from "../fields/field-frame.js";
import { appendInspectorLayout } from "../fields/layout.js";
import {
  displayValue,
  hasMetadata,
  isFieldVisible,
  readInspectorPath,
  resolveInspectorBinding,
} from "../fields/metadata.js";
import { InspectorOptions } from "../fields/options.js";
import { CustomPanelRuntime } from "./runtime.js";
import type { CustomPanelSnapshot, PanelOperationStatus, PanelRow } from "./types.js";

/** Focused capabilities used to generate one schema-declared panel. */
export interface CustomPanelControllerOptions {
  readonly services?: EditorServices;
  readonly metadataHints?: MetadataHintRegistry;
  readonly dataOptions?: DataOptionsProvider;
  readonly operations?: OperationProvider;
  readonly actions?: ActionProvider;
  readonly onChange: () => void;
}

interface FocusSnapshot {
  readonly layoutGroup?: string;
  readonly field?: string;
  readonly action?: string;
  readonly list?: string;
  readonly row?: string;
  readonly index: number;
  readonly start: number | null;
  readonly end: number | null;
}

/** Generates panel controls and delegates transient state and operation policy to its runtime. */
export class CustomPanelController {
  private readonly document: Document;
  private readonly runtime: CustomPanelRuntime;
  private readonly loader: InspectorOptions;
  private readonly tabs = new Map<string, string>();
  private readonly foldouts = new Map<string, boolean>();
  private readonly layoutGroups = new Map<string, boolean>();
  private readonly fieldViews = new FieldViewPool();
  private definition: CustomPanelSchema;
  private visible = false;
  private disposed = false;
  private generation = 0;
  private optionsKey = "";
  private optionsSchema: ReturnType<CustomPanelController["modelSchema"]> | undefined;
  private readonly lifetime = new AbortController();
  private refreshQueued = false;
  private ready = false;

  /** Mounts generated content without installing transient panel data into the authored graph. */
  constructor(
    private readonly body: HTMLElement,
    private readonly model: DocumentModel,
    definition: CustomPanelSchema,
    private readonly options: CustomPanelControllerOptions,
  ) {
    this.document = body.ownerDocument;
    this.definition = cloneJson(definition);
    const services = options.services ?? new EditorServices(options);
    this.loader = new InspectorOptions(services);
    this.runtime = new CustomPanelRuntime(
      model,
      definition,
      { services, metadataHints: options.metadataHints },
      {
        onChange: () => {
          if (this.ready) {
            this.render();
          }
        },
        onDocumentChange: () => {
          if (!this.disposed) {
            this.options.onChange();
          }
        },
      },
    );
    this.ready = true;
    this.subscribeToModel();
    this.body.classList.add("fg-inspector", "fg-custom-panel");
    this.body.dataset.customPanel = definition.id;
    this.render();
  }

  private subscribeToModel(): void {
    this.model.subscribe(() => {
      if (this.refreshQueued) {
        return;
      }

      this.refreshQueued = true;
      queueMicrotask(() => {
        this.refreshQueued = false;
        if (this.disposed) {
          return;
        }

        const definition = this.model.schema.panels.find((panel) => panel.id === this.definition.id);
        if (definition?.kind === "custom") {
          this.sync(definition, this.visible);
        }
      });
    }, this.lifetime.signal);
  }

  /** Returns detached local values, list selection, operation feedback and observations. */
  get snapshot(): CustomPanelSnapshot {
    return this.runtime.snapshot;
  }

  /** Applies schema/context and actual visibility transitions without replaying reads on layout. */
  sync(definition: CustomPanelSchema, visible: boolean): void {
    if (this.disposed) {
      return;
    }

    if (!visible && this.visible) {
      this.loader.retire();
      ++this.generation;
    }

    this.visible = visible;
    this.definition = cloneJson(definition);
    this.body.dataset.customPanel = definition.id;
    this.runtime.sync(definition, visible);
  }

  /** Replaces this panel's detached observation snapshot without authoring or invoking commands. */
  setObservation(observation: JsonObject): void {
    if (!this.disposed) {
      this.runtime.setObservation(observation);
    }
  }

  /** Remeasures shared controls after docking, resizing or revealing a panel. */
  layout(): void {
    if (!this.disposed) {
      resizeMultilineControls(this.body);
    }
  }

  /** Cancels callbacks and releases the generated content; repeated disposal is safe. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    ++this.generation;
    this.lifetime.abort();
    this.runtime.dispose();
    this.loader.dispose();
    this.tabs.clear();
    this.foldouts.clear();
    this.layoutGroups.clear();
    this.fieldViews.dispose();
    this.body.replaceChildren();
    this.body.classList.remove("fg-inspector", "fg-custom-panel");
    delete this.body.dataset.customPanel;
  }

  private render(): void {
    if (this.disposed) {
      return;
    }

    const generation = ++this.generation;
    const snapshot = this.runtime.snapshot,
      context = this.runtime.context,
      model = this.model.snapshot;
    const requestContext: RequestContext = {
      documentId: model.document.id,
      changeId: model.changeId,
      selection: model.selection,
    };
    this.refreshOptionRequests(requestContext, context, model.schema);
    const { focus, scroll, previousChildren } = this.captureLayoutState();
    this.fieldViews.begin();
    appendFieldMessages(this.body, this.definition.metadata, "TypeInfoBox");
    if (snapshot.error) {
      this.appendError(this.body, snapshot.error);
    }

    this.renderPanelContent(snapshot, context, requestContext, generation);
    this.fieldViews.commit(this.body, previousChildren);
    resizeMultilineControls(this.body);
    this.body.scrollTop = scroll;
    this.restoreFocus(focus);
  }

  private refreshOptionRequests(
    requestContext: RequestContext,
    context: BindingContext,
    schema: ReturnType<CustomPanelController["modelSchema"]>,
  ): void {
    const optionsKey = JSON.stringify([
      requestContext,
      this.visible,
      this.definition.fields.map((field) =>
        field.options?.kind === "operation" ? resolveInspectorBinding(field.options.operation.request, context) : null,
      ),
    ]);
    if (optionsKey !== this.optionsKey || schema !== this.optionsSchema) {
      this.loader.retire();
      this.optionsKey = optionsKey;
      this.optionsSchema = schema;
    }
  }

  private captureLayoutState() {
    const focus = this.captureFocus(),
      scroll = this.body.scrollTop;
    for (const details of this.body.querySelectorAll<HTMLDetailsElement>("details.fg-inspector-foldout")) {
      this.foldouts.set(details.dataset.inspectorGroup!, details.open);
    }

    for (const details of this.body.querySelectorAll<HTMLDetailsElement>("details[data-panel-layout-group]")) {
      this.layoutGroups.set(details.dataset.panelLayoutGroup!, details.open);
    }

    const previousChildren = [...this.body.childNodes];

    return { focus, scroll, previousChildren };
  }

  private renderPanelContent(
    snapshot: CustomPanelSnapshot,
    context: BindingContext,
    requestContext: RequestContext,
    generation: number,
  ): void {
    const reads = new Map(
      this.definition.reads.map((read) => [
        read.id,
        this.read(read.id, read.refresh.includes("manual"), this.status(snapshot.reads, read.id)),
      ]),
    );
    const fields = new Map<string, HTMLElement>();
    const actions = new Map<string, HTMLElement>();
    const { actions: explicitActions, reads: explicitReads } = this.explicitLayoutItems();
    for (const [id, read] of reads) {
      if (!explicitReads.has(id)) {
        this.body.append(read);
      }
    }

    for (const action of this.definition.actions) {
      actions.set(action.id, this.actionButton(action, this.status(snapshot.actions, action.id), generation));
    }

    this.renderFields(fields, actions, explicitActions, snapshot, context, requestContext, generation);
    const lists = new Map(this.definition.lists.map((list) => [list.id, this.list(list, snapshot, generation)]));
    this.renderPanelLayout(snapshot, context, generation, fields, lists, actions, reads);
  }

  private explicitLayoutItems() {
    const explicitActions = new Set<string>();
    const explicitReads = new Set<string>();
    const collectActions = (items: readonly PanelLayoutItem[]): void => {
      for (const item of items) {
        if (item.kind === "action") {
          explicitActions.add(item.id);
        } else if (item.kind === "read") {
          explicitReads.add(item.id);
        } else if (item.kind === "group") {
          collectActions(item.items);
        }
      }
    };
    if (this.definition.layout) {
      collectActions(this.definition.layout);
    }

    return { actions: explicitActions, reads: explicitReads };
  }

  private renderFields(
    fields: Map<string, HTMLElement>,
    actions: Map<string, HTMLElement>,
    explicitActions: ReadonlySet<string>,
    snapshot: CustomPanelSnapshot,
    context: BindingContext,
    requestContext: RequestContext,
    generation: number,
  ): void {
    for (const field of this.definition.fields) {
      if (hasMetadata(field, "HideInInspector")) {
        continue;
      }

      const frame = this.field(field, snapshot, context, requestContext, generation);
      for (const action of this.definition.actions) {
        if (action.fieldId === field.id && !explicitActions.has(action.id)) {
          frame.querySelector(".fg-inspector-field-actions")!.append(actions.get(action.id)!);
        }
      }

      fields.set(field.id, frame);
    }
  }

  private renderPanelLayout(
    snapshot: CustomPanelSnapshot,
    context: BindingContext,
    generation: number,
    fields: Map<string, HTMLElement>,
    lists: Map<string, HTMLElement>,
    actions: Map<string, HTMLElement>,
    reads: Map<string, HTMLElement>,
  ): void {
    if (this.definition.layout) {
      this.appendLayout(this.body, this.definition.layout, fields, lists, actions, reads);
    } else {
      const fieldContainer = this.element("div", "fg-inspector-fields");
      appendInspectorLayout(fieldContainer, {
        fields: this.definition.fields,
        context,
        fieldTarget: snapshot.state,
        elements: fields,
        tabs: this.tabs,
        foldouts: this.foldouts,
        metadataHints: this.options.metadataHints,
        commit: (field, value) => this.edit(field.id, value, generation, true),
      });
      this.body.append(fieldContainer, ...lists.values());
      for (const action of this.definition.actions) {
        if (!action.fieldId) {
          this.body.append(actions.get(action.id)!);
        }
      }
    }
  }

  private field(
    field: FieldSchema,
    snapshot: CustomPanelSnapshot,
    context: BindingContext,
    requestContext: RequestContext,
    generation: number,
  ): HTMLElement {
    const frame = this.fieldFrame(field, snapshot, context);
    const binding = readInspectorPath(snapshot.state, field.binding),
      value = binding.value;
    decorateField(frame, field, this.options.metadataHints);
    const label = this.element("div", "fg-inspector-label");
    label.textContent = field.label;
    label.hidden = hasMetadata(field, "HideLabel");
    frame.append(label);
    const content = this.element("div", "fg-inspector-control");
    frame.append(content);
    const { error, showError } = this.createFieldError(field, generation);
    if (binding.error) {
      showError(`Field unavailable: ${binding.error} Panel data is preserved.`);
    }

    const renderControl: (items?: readonly OptionItem[], unavailable?: boolean) => void = (
      items,
      unavailable = false,
    ) => this.renderFieldControl(content, field, value, generation, showError, items, unavailable);
    const cachedItems =
      field.options?.kind === "operation" && !binding.error
        ? this.loader.peek(field.options, this.model.schema, context, requestContext)
        : undefined;
    renderControl(cachedItems, field.options?.kind === "operation" && cachedItems === undefined);
    appendFieldHelp(frame, field);
    const fieldActions = this.fieldActions(field, value, generation, frame);
    frame.append(fieldActions, error);
    if (field.options?.kind === "operation" && !binding.error) {
      this.appendFieldOptions(
        frame,
        field,
        field.options,
        context,
        requestContext,
        generation,
        renderControl,
        showError,
      );
    }

    return frame;
  }

  private fieldFrame(field: FieldSchema, snapshot: CustomPanelSnapshot, context: BindingContext): HTMLElement {
    const frame = this.element("div", "fg-inspector-field");
    frame.dataset.panelField = field.id;
    frame.dataset.inspectorField = field.id;
    frame.hidden = !isFieldVisible(field, this.definition.fields, context, snapshot.state, this.options.metadataHints);

    return frame;
  }

  private createFieldError(field: FieldSchema, generation: number) {
    const error = this.element("div", "fg-inspector-error");
    error.dataset.panelError = field.id;
    error.setAttribute("role", "alert");
    error.hidden = true;
    const showError = (message: string): void => {
      if (this.current(generation)) {
        error.textContent = message;
        error.hidden = !message;
      }
    };

    return { error, showError };
  }

  private renderFieldControl(
    content: HTMLElement,
    field: FieldSchema,
    value: JsonValue | undefined,
    generation: number,
    showError: (message: string) => void,
    items?: readonly OptionItem[],
    unavailable = false,
  ): void {
    if (!this.current(generation)) {
      return;
    }

    const previous = [...content.childNodes];
    content.append(
      this.fieldViews.control(this.document, field.id, {
        field,
        value,
        items,
        enabled: this.runtime.fieldEditable(field.id),
        unavailable,
        commit: (value) => this.edit(field.id, value, generation),
        error: showError,
      }),
    );
    appendControlSuffix(content, field);
    if (content.isConnected) {
      this.fieldViews.commit(content, previous);
    }

    resizeMultilineControls(content);
  }

  private fieldActions(
    field: FieldSchema,
    value: JsonValue | undefined,
    generation: number,
    frame: HTMLElement,
  ): HTMLElement {
    const fieldActions = this.element("div", "fg-inspector-field-actions");
    if (
      field.showReset !== false &&
      field.binding[0] === "values" &&
      (Object.hasOwn(field, "defaultValue") || value !== undefined)
    ) {
      const reset = this.button(`Reset ${field.label}`, () => {
        if (!this.current(generation) || reset.disabled || frame.dataset.inspectorGroupDisabled === "true") {
          return;
        }

        this.runtime.resetField(field.id);
      });
      reset.textContent = "Reset";
      reset.dataset.panelReset = field.id;
      reset.disabled = !this.runtime.fieldEditable(field.id);
      fieldActions.append(reset);
    }

    return fieldActions;
  }

  private appendFieldOptions(
    frame: HTMLElement,
    field: FieldSchema,
    source: Extract<NonNullable<FieldSchema["options"]>, { kind: "operation" }>,
    context: BindingContext,
    requestContext: RequestContext,
    generation: number,
    renderControl: (items?: readonly OptionItem[], unavailable?: boolean) => void,
    showError: (message: string) => void,
  ): void {
    const loading = this.element("small");
    loading.dataset.panelOptions = field.id;
    frame.append(loading);
    const retry = this.button(`Retry ${field.label} options`, () => {
      if (!this.current(generation)) {
        return;
      }

      this.loader.refresh();
      this.render();
    });
    retry.textContent = "Retry";
    retry.dataset.panelOptionRetry = field.id;
    retry.hidden = true;
    frame.append(retry);
    const request = resolveInspectorBinding(source.operation.request, context);
    if (!this.visible) {
      loading.textContent = "Options paused while panel is hidden.";
    } else if (!request.found) {
      loading.textContent = "Waiting for required values.";
    } else {
      loading.textContent = "Loading options...";
      this.loadFieldOptions(source, context, requestContext, generation, loading, retry, renderControl, showError);
    }
  }

  private loadFieldOptions(
    source: Extract<NonNullable<FieldSchema["options"]>, { kind: "operation" }>,
    context: BindingContext,
    requestContext: RequestContext,
    generation: number,
    loading: HTMLElement,
    retry: HTMLButtonElement,
    renderControl: (items?: readonly OptionItem[], unavailable?: boolean) => void,
    showError: (message: string) => void,
  ): void {
    void this.loader.load(source, this.model.snapshot.schema, context, requestContext).then(
      (items) => {
        if (!this.current(generation, requestContext)) {
          return;
        }

        loading.textContent = items.length ? "" : "No options available.";
        loading.hidden = items.length > 0;
        showError("");
        renderControl(items);
      },
      (failure) => {
        if (!this.current(generation, requestContext)) {
          return;
        }

        loading.hidden = true;
        showError(errorMessage(failure));
        retry.hidden = false;
        renderControl([], true);
      },
    );
  }

  private list(list: PanelList, snapshot: CustomPanelSnapshot, generation: number): HTMLElement {
    const section = this.element("section", "fg-panel-list");
    section.dataset.panelList = list.id;
    section.setAttribute("aria-label", list.label);
    const heading = this.element("h3");
    heading.textContent = list.label;
    section.append(heading);
    const rows = this.runtime.listRows(list.id),
      selected = Object.hasOwn(snapshot.state.selection, list.id) ? snapshot.state.selection[list.id]! : [];
    if (!rows.length) {
      const empty = this.element("p", "fg-panel-empty");
      empty.textContent = "No items.";
      section.append(empty);
      return section;
    }

    const table = this.element("table"),
      head = this.element("thead"),
      headings = this.element("tr");
    if (list.selectable !== false) {
      const selectHeading = this.element("th");
      selectHeading.scope = "col";
      selectHeading.textContent = "Select";
      headings.append(selectHeading);
    }

    for (const column of list.columns) {
      const cell = this.element("th");
      cell.scope = "col";
      cell.textContent = column.label;
      headings.append(cell);
    }

    head.append(headings);
    table.append(head);
    const body = this.element("tbody");
    for (const row of rows) {
      body.append(this.listRow(list, row, selected, generation));
    }

    table.append(body);
    const scroller = this.element("div", "fg-panel-table");
    scroller.append(table);
    section.append(scroller);

    return section;
  }

  private listRow(
    list: PanelList,
    row: PanelRow,
    selected: readonly (string | number)[],
    generation: number,
  ): HTMLTableRowElement {
    const tr = this.element("tr");
    tr.dataset.panelRowKey = JSON.stringify(row.key);
    if (list.selectable !== false) {
      const choice = this.element("input");
      choice.type = "checkbox";
      choice.checked = selected.some((key) => key === row.key);
      choice.disabled = !this.visible;
      choice.setAttribute("aria-label", `Select ${typeof row.key}: ${String(row.key)}`);
      choice.addEventListener("change", () => {
        if (!this.current(generation) || choice.disabled) {
          return;
        }

        const keys = Object.hasOwn(this.runtime.snapshot.state.selection, list.id)
          ? this.runtime.snapshot.state.selection[list.id]!
          : [];
        this.runtime.selectRows(list.id, choice.checked ? [...keys, row.key] : keys.filter((key) => key !== row.key));
      });
      const select = this.element("td");
      select.append(choice);
      tr.append(select);
    }

    for (const value of row.values) {
      const cell = this.element("td");
      cell.textContent = displayValue(value);
      tr.append(cell);
    }

    return tr;
  }

  private read(id: string, manual: boolean, status: PanelOperationStatus): HTMLElement {
    const section = this.element("div", "fg-panel-read");
    section.dataset.panelRead = id;
    section.dataset.status = status.status;
    const message = this.element("div");
    message.setAttribute("role", status.status === "error" ? "alert" : "status");
    message.textContent =
      status.message ||
      (
        {
          idle: "Not loaded.",
          waiting: "Waiting for required values.",
          loading: "Loading...",
          empty: "No results.",
          success: "Loaded.",
          error: "Read failed.",
          unavailable: "Read unavailable.",
        } as const
      )[status.status];
    section.append(message);
    if (status.status === "error") {
      const retry = this.button(`Retry ${id}`, () => this.runtime.refreshRead(id));
      retry.textContent = "Retry";
      retry.dataset.panelRetry = id;
      retry.disabled = !this.visible;
      section.append(retry);
    } else if (manual) {
      const refresh = this.button(`Refresh ${id}`, () => this.runtime.refreshRead(id));
      refresh.textContent = "Refresh";
      refresh.dataset.panelRefresh = id;
      refresh.disabled = !this.visible || status.status === "unavailable";
      section.append(refresh);
    }

    return section;
  }

  private actionButton(action: PanelAction, status: PanelOperationStatus, generation: number): HTMLElement {
    const frame = this.element("div", "fg-panel-action");
    const button = this.button(action.label, () => {
      if (this.current(generation) && !button.disabled) {
        void this.runtime.runAction(action.id);
      }
    });
    button.dataset.panelAction = action.id;
    button.disabled = !this.runtime.actionEnabled(action.id);
    button.setAttribute("aria-busy", String(status.status === "loading"));
    if (status.message) {
      button.title = status.message;
    }

    frame.append(button);
    if (status.status !== "idle") {
      const feedback = this.element(
        "small",
        status.status === "error" || status.status === "unavailable" ? "fg-inspector-error" : "",
      );
      feedback.dataset.panelActionStatus = action.id;
      feedback.dataset.status = status.status;
      feedback.setAttribute("role", status.status === "error" ? "alert" : "status");
      feedback.textContent =
        status.message ||
        (
          {
            idle: "",
            waiting: "Waiting for required values.",
            loading: "Running...",
            empty: "No result.",
            success: "Completed.",
            error: "Action failed.",
            unavailable: "Action unavailable.",
          } as const
        )[status.status];
      frame.append(feedback);
    }

    return frame;
  }

  private appendLayout(
    parent: HTMLElement,
    layout: readonly PanelLayoutItem[],
    fields: ReadonlyMap<string, HTMLElement>,
    lists: ReadonlyMap<string, HTMLElement>,
    actions: ReadonlyMap<string, HTMLElement>,
    reads: ReadonlyMap<string, HTMLElement>,
  ): void {
    const seen = new Set<HTMLElement>();
    const append = (parent: HTMLElement, items: readonly PanelLayoutItem[], path: string): void => {
      for (const [index, item] of items.entries()) {
        if (item.kind === "group") {
          const key = `${path}/${index}`;
          const { group, content } = this.layoutGroup(item, key);
          append(content, item.items, key);
          parent.append(group);
          continue;
        }

        const element = (
          item.kind === "field" ? fields : item.kind === "list" ? lists : item.kind === "read" ? reads : actions
        ).get(item.id);
        if (!element) {
          if (
            item.kind === "field" &&
            this.definition.fields.some((field) => field.id === item.id && hasMetadata(field, "HideInInspector"))
          ) {
            continue;
          }

          this.appendError(parent, `Unknown ${item.kind} layout reference: ${item.id}`);
          continue;
        }

        if (seen.has(element)) {
          this.appendError(parent, `Repeated ${item.kind} layout reference: ${item.id}`);
          continue;
        }

        seen.add(element);
        parent.append(element);
      }
    };
    append(parent, layout, "layout");
  }

  private layoutGroup(item: Extract<PanelLayoutItem, { kind: "group" }>, key: string) {
    const group = this.element(item.collapsible ? "details" : "section", "fg-panel-layout-group");
    group.classList.toggle("fg-panel-layout-unboxed", !item.title);
    let content: HTMLElement = group;
    if (item.collapsible) {
      const details = group as HTMLDetailsElement;
      details.dataset.panelLayoutGroup = key;
      details.open = this.layoutGroups.get(key) ?? item.expanded !== false;
      const heading = this.element("summary");
      heading.textContent = item.title || "Details";
      group.append(heading);
      content = this.element("div", "fg-panel-layout-content");
      group.append(content);
    } else if (item.title) {
      const heading = this.element("h3");
      heading.textContent = item.title;
      group.append(heading);
    }

    content.classList.toggle("fg-panel-layout-row", item.orientation === "horizontal");

    return { group, content };
  }

  private edit(id: string, value: JsonValue, generation: number, groupHeader = false): void {
    if (!this.current(generation) || !this.visible) {
      return;
    }

    const wrapper = [...this.body.querySelectorAll<HTMLElement>("[data-panel-field]")].find(
      (field) => field.dataset.panelField === id,
    );
    if (!groupHeader && wrapper?.dataset.inspectorGroupDisabled === "true") {
      return;
    }

    this.runtime.setField(id, value);
  }

  private current(generation: number, context?: RequestContext): boolean {
    if (this.disposed || generation !== this.generation) {
      return false;
    }

    if (!context) {
      return true;
    }

    const current = this.model.snapshot;

    return (
      context.documentId === current.document.id &&
      context.changeId === current.changeId &&
      equalJson(context.selection, current.selection)
    );
  }

  private status(statuses: Readonly<Record<string, PanelOperationStatus>>, id: string): PanelOperationStatus {
    return Object.hasOwn(statuses, id) ? statuses[id]! : { status: "idle" };
  }
  private modelSchema() {
    return this.model.snapshot.schema;
  }
  private appendError(parent: HTMLElement, message: string): void {
    const error = this.element("div", "fg-inspector-error");
    error.dataset.panelError = "";
    error.setAttribute("role", "alert");
    error.textContent = message;
    parent.append(error);
  }
  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] {
    const element = this.document.createElement(tag);
    element.className = className;

    return element;
  }
  private button(label: string, activate: () => void): HTMLButtonElement {
    const button = this.element("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", activate);

    return button;
  }

  private captureFocus(): FocusSnapshot | null {
    const root = this.body.getRootNode(),
      active = root instanceof this.document.defaultView!.ShadowRoot ? root.activeElement : this.document.activeElement;
    if (!active || !this.body.contains(active)) {
      return null;
    }

    const field = active.closest<HTMLElement>("[data-panel-field]"),
      action = active.closest<HTMLElement>("[data-panel-action]"),
      list = active.closest<HTMLElement>("[data-panel-list]"),
      row = active.closest<HTMLElement>("[data-panel-row-key]");
    const layoutGroup = active.tagName === "SUMMARY" ? active.parentElement?.dataset.panelLayoutGroup : undefined;
    const input = active as HTMLInputElement;

    return {
      layoutGroup,
      field: field?.dataset.panelField,
      action: action?.dataset.panelAction,
      list: list?.dataset.panelList,
      row: row?.dataset.panelRowKey,
      index: field ? [...field.querySelectorAll("input,textarea,select,button")].indexOf(active) : 0,
      start: input.selectionStart ?? null,
      end: input.selectionEnd ?? null,
    };
  }

  private restoreFocus(focus: FocusSnapshot | null): void {
    if (!focus) {
      return;
    }

    let target: HTMLElement | undefined;
    if (focus.layoutGroup) {
      target =
        [...this.body.querySelectorAll<HTMLElement>("[data-panel-layout-group]")]
          .find((group) => group.dataset.panelLayoutGroup === focus.layoutGroup)
          ?.querySelector<HTMLElement>("summary") ?? undefined;
    } else if (focus.field) {
      target = [...this.body.querySelectorAll<HTMLElement>("[data-panel-field]")]
        .find((field) => field.dataset.panelField === focus.field)
        ?.querySelectorAll<HTMLElement>("input,textarea,select,button")[focus.index];
    } else if (focus.action) {
      target = [...this.body.querySelectorAll<HTMLElement>("[data-panel-action]")].find(
        (action) => action.dataset.panelAction === focus.action,
      );
    } else if (focus.list && focus.row) {
      const list = [...this.body.querySelectorAll<HTMLElement>("[data-panel-list]")].find(
        (list) => list.dataset.panelList === focus.list,
      );
      target =
        [...(list?.querySelectorAll<HTMLElement>("[data-panel-row-key]") ?? [])]
          .find((row) => row.dataset.panelRowKey === focus.row)
          ?.querySelector<HTMLInputElement>("input") ?? undefined;
    }

    if (!target || (target as HTMLInputElement).disabled || target.closest("[hidden],[inert]")) {
      return;
    }

    target.focus({ preventScroll: true });
    const input = target as HTMLInputElement;
    if (
      focus.start !== null &&
      focus.end !== null &&
      (input.tagName === "TEXTAREA" || ["text", "search", "url", "tel", "password"].includes(input.type))
    ) {
      input.setSelectionRange(focus.start, focus.end);
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
