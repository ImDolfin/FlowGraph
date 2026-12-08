import type { BlockDocument, ElementTarget } from "../contracts/document.js";
import type { FieldSchema, OptionItem, OptionSource } from "../contracts/fields.js";
import type { JsonValue } from "../contracts/json.js";
import type { PanelAction } from "../contracts/panels.js";
import type {
  ActionProvider,
  ActionResult,
  DataOptionsProvider,
  OperationProvider,
  RequestContext,
} from "../contracts/providers.js";
import type { BlockSlotSchema, ElementSchema } from "../contracts/schema.js";
import { cloneJson } from "../contracts/serialization.js";
import { equalJson } from "../bindings/json-path.js";
import type { BindingContext } from "../bindings/evaluate.js";
import type { DocumentModel } from "../editing/document-model.js";
import { canCreateBlock } from "../editing/permissions.js";
import type { DocumentSnapshot } from "../editing/types.js";
import { getDocumentIndex, rulesFor } from "../core/indexes.js";
import { EditorServices } from "../services/editor-services.js";
import { RequestScope } from "../services/request-scope.js";
import { resizeMultilineControls } from "../fields/controls.js";
import { FieldViewPool } from "../fields/field-view.js";
import type { MetadataHintRegistry } from "../fields/metadata-registry.js";
import { appendInspectorLayout } from "../fields/layout.js";
import {
  displayValue,
  hasMetadata,
  isFieldEnabled,
  isFieldVisible,
  matchesInspectorCondition,
  readInspectorPath,
  resolveInspectorBinding,
} from "../fields/metadata.js";
import { InspectorOptions } from "../fields/options.js";
import { appendControlSuffix, appendFieldHelp, appendFieldMessages, decorateField } from "../fields/field-frame.js";

/** Optional provider capabilities and notification boundary of one mounted inspector. */
export interface InspectorControllerOptions {
  readonly dataOptions?: DataOptionsProvider;
  readonly actions?: ActionProvider;
  readonly operations?: OperationProvider;
  /** Shared resolved runtime capabilities for a workbench mount. */
  readonly services?: EditorServices;
  readonly metadataHints?: MetadataHintRegistry;
  readonly onChange: () => void;
  readonly target?: "document" | "selection";
  /** Optional document-field IDs for focused panels over the same document schema. */
  readonly fields?: readonly string[];
  /** Explicit target used by a nested block editor without changing global selection. */
  readonly elementTarget?: ElementTarget;
  /** Records an explicitly accepted block addition in the owning workbench's recent list. */
  readonly onBlockCreated?: (type: string) => void;
}

interface ResolvedTarget {
  readonly target: ElementTarget;
  readonly entity: unknown;
  readonly fields: readonly FieldSchema[];
  readonly definition?: ElementSchema;
  readonly label: string;
  readonly unknown: boolean;
}

interface InspectorRenderState {
  readonly snapshot: DocumentSnapshot;
  readonly resolved: ResolvedTarget;
  readonly generation: number;
  readonly context: BindingContext;
  readonly requestContext: RequestContext;
}

/** Owns schema-generated inspector controls, transient groups and cancellable provider publications. */
export class InspectorController {
  private readonly document: Document;
  private readonly loader: InspectorOptions;
  private readonly tabs = new Map<string, string>();
  private readonly foldouts = new Map<string, boolean>();
  private readonly fieldViews = new FieldViewPool();
  private readonly requests = new RequestScope<DocumentSnapshot>();
  private readonly lifetime = new AbortController();
  private readonly services: EditorServices;
  private refreshQueued = false;
  private renderedSnapshot: DocumentSnapshot | undefined;
  private generation = 0;
  private disposed = false;
  private contextKey = "";
  private contextSchema: DocumentSnapshot["schema"] | undefined;
  private status: HTMLElement | null = null;
  private readonly children = new Map<
    string,
    { readonly controller: InspectorController; readonly body: HTMLElement }
  >();
  private readonly usedChildren = new Set<string>();

  /** Creates a renderer in an owned content region; providers remain outside serialized authoring data. */
  constructor(
    private readonly body: HTMLElement,
    private readonly model: DocumentModel,
    private readonly options: InspectorControllerOptions,
  ) {
    this.document = body.ownerDocument;
    this.body.tabIndex = -1;
    this.services = options.services ?? new EditorServices(options);
    this.loader = new InspectorOptions(this.services);
    this.model.subscribe(() => {
      if (this.refreshQueued) {
        return;
      }

      this.refreshQueued = true;
      queueMicrotask(() => {
        this.refreshQueued = false;
        if (!this.disposed && this.renderedSnapshot !== this.model.snapshot) {
          this.refresh();
        }
      });
    }, this.lifetime.signal);
    this.refresh();
  }

  /** Reconciles the current target and retires all callbacks from earlier renders. */
  refresh(): void {
    if (this.disposed) {
      return;
    }

    const generation = ++this.generation;
    this.requests.retire();
    const { snapshot, resolved } = this.resolveRender();
    const focused = this.captureFocus();
    const scroll = this.body.scrollTop;
    this.usedChildren.clear();
    for (const details of this.body.querySelectorAll<HTMLDetailsElement>("details.fg-inspector-foldout")) {
      this.foldouts.set(details.dataset.inspectorGroup!, details.open);
    }

    const previousChildren = [...this.body.childNodes];
    this.fieldViews.begin();
    this.appendHeading(resolved);
    if (resolved.unknown) {
      this.appendUnknown(resolved, previousChildren);
      return;
    }

    const state = this.renderState(snapshot, resolved, generation);
    const elements = this.renderFields(state);
    const fields = this.createFieldLayout(state, elements);
    this.appendFieldCard(state, fields, elements);
    this.appendTargetDetails(state);

    this.reconcileChildren();
    this.fieldViews.commit(this.body, previousChildren);
    resizeMultilineControls(this.body);
    this.body.scrollTop = scroll;
    this.restoreFocus(focused);
  }

  private createField(field: FieldSchema, state: InspectorRenderState): HTMLElement | undefined {
    const { snapshot, resolved, context, requestContext } = state;
    if (hasMetadata(field, "HideInInspector")) {
      return undefined;
    }

    const wrapper = this.element("div", "fg-inspector-field");
    wrapper.dataset.inspectorField = field.id;
    wrapper.dataset.inspectorControl = field.control;
    wrapper.hidden = !isFieldVisible(field, resolved.fields, context, context.target, this.options.metadataHints);
    const binding = readInspectorPath(resolved.entity, field.binding),
      value = binding.value;
    const enabled =
      !binding.error && isFieldEnabled(field, resolved.fields, context, context.target, this.options.metadataHints);

    decorateField(wrapper, field, this.options.metadataHints);
    this.appendFieldLabel(wrapper, field);
    const content = this.element("div", "fg-inspector-control");
    wrapper.append(content);
    const error = this.element("div", "fg-inspector-error");
    error.dataset.inspectorError = "";
    error.setAttribute("role", "alert");
    error.hidden = true;
    const showError = (message: string): void => {
      error.textContent = message;
      error.hidden = !message;
    };

    if (binding.error) {
      showError(`Field unavailable: ${binding.error} Authored data is preserved.`);
    }

    const render = this.renderFieldControl(content, field, state, value, enabled, showError);
    const cachedItems =
      field.options?.kind === "operation" && !binding.error
        ? this.loader.peek(field.options, snapshot.schema, context, requestContext)
        : undefined;
    render(cachedItems, field.options?.kind === "operation" && cachedItems === undefined);
    appendFieldHelp(wrapper, field);
    this.appendFieldActions(wrapper, field, state, enabled);
    wrapper.append(error);
    if (field.options?.kind === "operation" && !binding.error) {
      this.loadFieldOptions(wrapper, field, field.options, state, render, showError);
    }

    return wrapper;
  }

  private appendFieldLabel(wrapper: HTMLElement, field: FieldSchema): void {
    const label = this.element("div", "fg-inspector-label");
    label.textContent = field.label;
    label.hidden = hasMetadata(field, "HideLabel");
    wrapper.append(label);
  }

  private renderFieldControl(
    content: HTMLElement,
    field: FieldSchema,
    state: InspectorRenderState,
    value: ReturnType<typeof readInspectorPath>["value"],
    enabled: boolean,
    showError: (message: string) => void,
  ): (items?: readonly OptionItem[], unavailable?: boolean) => void {
    const { snapshot, resolved, generation } = state;

    return (items?: readonly OptionItem[], unavailable = false): void => {
      if (this.disposed || generation !== this.generation) {
        return;
      }

      const previous = [...content.childNodes];
      const control = this.fieldViews.control(
        this.document,
        JSON.stringify([this.body.dataset.inspectorTarget, field.id]),
        {
          field,
          value,
          items,
          enabled,
          unavailable,
          commit: (value) => this.commit(field, value, resolved, snapshot, generation),
          error: showError,
        },
      );

      content.append(control);
      appendControlSuffix(content, field);
      if (content.isConnected) {
        this.fieldViews.commit(content, previous);
      }
    };
  }

  private appendFieldActions(
    wrapper: HTMLElement,
    field: FieldSchema,
    state: InspectorRenderState,
    enabled: boolean,
  ): void {
    const { snapshot, resolved, generation } = state;
    const actions = this.element("div", "fg-inspector-field-actions");
    const identity = resolved.target.kind === "document" && field.binding.length === 1 && field.binding[0] === "id";
    if (
      !identity ||
      (Object.hasOwn(field, "defaultValue") &&
        typeof field.defaultValue === "string" &&
        field.defaultValue.trim().length > 0)
    ) {
      const reset = this.button("Reset", () => this.reset(field, resolved, snapshot, generation));
      reset.dataset.inspectorReset = field.id;
      reset.setAttribute("aria-label", `Reset ${field.label}`);
      reset.disabled = !enabled;
      actions.append(reset);
    }

    for (const action of resolved.definition?.actions ?? []) {
      if (action.fieldId === field.id) {
        actions.append(this.actionButton(action, state, enabled));
      }
    }

    if (actions.childElementCount) {
      wrapper.append(actions);
    }
  }

  private loadFieldOptions(
    wrapper: HTMLElement,
    field: FieldSchema,
    source: Extract<OptionSource, { kind: "operation" }>,
    state: InspectorRenderState,
    render: (items?: readonly OptionItem[], unavailable?: boolean) => void,
    showError: (message: string) => void,
  ): void {
    const { snapshot, generation, context, requestContext } = state;
    const loading = this.element("small");
    loading.textContent = "Loading options…";
    loading.dataset.inspectorLoading = field.id;
    wrapper.append(loading);
    const retry = this.createOptionsRetry(field);
    wrapper.append(retry);

    const request = resolveInspectorBinding(source.operation.request, context);
    if (!request.found) {
      loading.textContent = "Waiting for required values.";
      return;
    }

    void this.loader.load(source, snapshot.schema, context, requestContext).then(
      (items) => {
        if (!this.current(snapshot, generation)) {
          return;
        }

        loading.textContent = items.length ? "" : "No options available.";
        loading.hidden = items.length > 0;
        showError("");
        render(items);
      },
      (failure) => {
        if (!this.current(snapshot, generation)) {
          return;
        }

        loading.hidden = true;
        showError(errorMessage(failure));
        retry.hidden = false;
        render([], true);
      },
    );
  }

  private createOptionsRetry(field: FieldSchema): HTMLButtonElement {
    const retry = this.button("Retry", () => {
      this.loader.refresh();
      this.refresh();
    });
    retry.dataset.inspectorRetry = field.id;
    retry.setAttribute("aria-label", `Retry ${field.label}`);
    retry.hidden = true;
    return retry;
  }

  private renderFields(state: InspectorRenderState): Map<string, HTMLElement> {
    const elements = new Map<string, HTMLElement>();
    for (const field of state.resolved.fields) {
      const wrapper = this.createField(field, state);
      if (wrapper) {
        elements.set(field.id, wrapper);
      }
    }

    return elements;
  }

  private renderState(snapshot: DocumentSnapshot, resolved: ResolvedTarget, generation: number): InspectorRenderState {
    const context: BindingContext = {
      document: snapshot.document,
      target: resolved.entity,
      selection: snapshot.selection,
    };

    const requestContext: RequestContext = {
      documentId: snapshot.document.id,
      changeId: snapshot.changeId,
      selection: snapshot.selection,
    };

    return { snapshot, resolved, generation, context, requestContext };
  }

  private createFieldLayout(state: InspectorRenderState, elements: ReadonlyMap<string, HTMLElement>): HTMLElement {
    const { snapshot, resolved, generation, context } = state;
    const fields = this.element("div", "fg-inspector-fields");
    appendInspectorLayout(fields, {
      fields: resolved.fields,
      context,
      elements,
      tabs: this.tabs,
      foldouts: this.foldouts,
      metadataHints: this.options.metadataHints,
      commit: (field, value) => this.commit(field, value, resolved, snapshot, generation, true),
    });

    return fields;
  }

  private appendFieldCard(
    state: InspectorRenderState,
    fields: HTMLElement,
    elements: ReadonlyMap<string, HTMLElement>,
  ): void {
    const { snapshot, resolved } = state;
    const card = this.element("section", "fg-inspector-card");
    if (resolved.target.kind !== "document") {
      const summary = this.element("div", "fg-inspector-identity");
      const type = this.element("div");
      type.textContent = `Type: ${resolved.definition?.label ?? (resolved.entity as { type?: string }).type ?? ""}`;
      const identity =
        resolved.target.kind === "node"
          ? snapshot.schema.nodes.find((node) => node.type === (resolved.entity as { type?: string }).type)?.appearance
              ?.identity
          : undefined;
      const id = this.element("div");
      id.textContent = `Id: ${identity ? displayValue(readInspectorPath(resolved.entity, identity).value) : resolved.target.id}`;
      summary.append(type, id);
      card.append(summary);

      if (identity) {
        for (const field of resolved.fields) {
          if (
            (field.readOnly || hasMetadata(field, "ReadOnly")) &&
            equalJson(field.binding, identity) &&
            !readInspectorPath(resolved.entity, field.binding).error
          ) {
            const element = elements.get(field.id);
            if (element) {
              element.hidden = true;
            }
          }
        }
      }
    }

    card.append(fields);
    this.body.append(card);
  }

  private appendTargetDetails(state: InspectorRenderState): void {
    const { resolved, snapshot } = state;
    this.appendBlockSlots(resolved, snapshot);

    for (const action of resolved.definition?.actions ?? []) {
      if (!action.fieldId) {
        this.body.append(this.actionButton(action, state, true));
      }
    }

    if (!resolved.fields.length) {
      const empty = this.element("p");
      empty.textContent = "No editable fields.";
      this.body.append(empty);
    }

    if (resolved.fields.some((field) => readInspectorPath(resolved.entity, field.binding).error)) {
      const raw = this.element("details", "fg-inspector-authored");
      const summary = this.element("summary");
      summary.textContent = "Authored data";
      const json = this.element("pre", "fg-inspector-raw");
      json.dataset.inspectorRaw = "";
      json.textContent = JSON.stringify(resolved.entity, null, 2);
      raw.append(summary, json);
      this.body.append(raw);
    }
  }

  private resolveRender(): { snapshot: DocumentSnapshot; resolved: ResolvedTarget } {
    const snapshot = this.model.snapshot,
      source = resolveTarget(snapshot, this.options.target, this.options.elementTarget);
    this.renderedSnapshot = snapshot;

    const resolved =
      this.options.fields && source.target.kind === "document"
        ? { ...source, fields: this.options.fields.flatMap((id) => source.fields.filter((field) => field.id === id)) }
        : source;

    const contextKey = JSON.stringify([snapshot.changeId, snapshot.selection, resolved.target]);
    if (contextKey !== this.contextKey || snapshot.schema !== this.contextSchema) {
      this.loader.retire();
      this.contextKey = contextKey;
      this.contextSchema = snapshot.schema;
    }

    return { snapshot, resolved };
  }

  private appendHeading(resolved: ResolvedTarget): void {
    this.body.classList.add("fg-inspector");
    this.body.dataset.inspectorTarget =
      resolved.target.kind === "document" ? "document" : `${resolved.target.kind}:${resolved.target.id}`;
    const heading = this.element("h3");
    heading.textContent = resolved.label;
    this.body.append(heading);
    const status = this.element("div", "fg-inspector-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.hidden = true;
    this.status = status;
    this.body.append(status);
    appendFieldMessages(this.body, resolved.definition?.metadata, "TypeInfoBox");
  }

  private appendUnknown(resolved: ResolvedTarget, previousChildren: readonly ChildNode[]): void {
    const text = this.element("p");
    text.textContent = "Definition unavailable. Authored data is preserved.";
    const raw = this.element("pre", "fg-inspector-raw");
    raw.dataset.inspectorRaw = "";
    raw.textContent = JSON.stringify(resolved.entity, null, 2);
    raw.tabIndex = 0;
    this.body.append(text, raw);
    this.reconcileChildren();
    this.fieldViews.commit(this.body, previousChildren);
  }

  /** Reconciles model state only when its immutable snapshot changed; layout updates do not rebuild controls. */
  sync(): void {
    if (!this.disposed && this.renderedSnapshot !== this.model.snapshot) {
      this.refresh();
    }
  }

  /** Cancels pending work and releases this inspector's controls and transient state. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    ++this.generation;
    this.loader.dispose();
    this.lifetime.abort();
    for (const child of this.children.values()) {
      child.controller.dispose();
    }

    this.children.clear();
    this.usedChildren.clear();
    this.requests.dispose();
    this.tabs.clear();
    this.foldouts.clear();
    this.fieldViews.dispose();
    this.body.replaceChildren();
    this.body.classList.remove("fg-inspector");
    delete this.body.dataset.inspectorTarget;
  }

  /** Remeasures visible multiline controls after panel visibility, width or docking changes. */
  layout(): void {
    if (!this.disposed) {
      resizeMultilineControls(this.body);
    }
  }

  private appendBlockSlots(target: ResolvedTarget, snapshot: DocumentSnapshot): void {
    if (target.target.kind !== "node" && target.target.kind !== "connection") {
      return;
    }

    const owner: { kind: "node" | "connection"; id: string } = { kind: target.target.kind, id: target.target.id };

    const entity =
      owner.kind === "node"
        ? snapshot.document.nodes.find((node) => node.id === owner.id)
        : snapshot.document.connections.find((edge) => edge.id === owner.id);
    if (!entity) {
      return;
    }

    const slots =
      owner.kind === "node"
        ? (rulesFor(snapshot.schema, snapshot.document, entity as (typeof snapshot.document.nodes)[number])
            ?.blockSlots ?? [])
        : (snapshot.schema.connections.find((definition) => definition.type === entity.type)?.blockSlots ?? []);
    for (const slot of slots) {
      this.appendBlockSlot(owner, slot, entity.blocks[slot.id] ?? [], snapshot);
    }
  }

  private appendBlockSlot(
    owner: { kind: "node" | "connection"; id: string },
    slot: BlockSlotSchema,
    blocks: readonly BlockDocument[],
    snapshot: DocumentSnapshot,
  ): void {
    if (!slot.allowedTypes.length && !blocks.length) {
      return;
    }

    const section = this.element("section", "fg-inspector-blocks");
    section.dataset.inspectorSlot = slot.id;
    this.appendBlockPicker(section, owner, slot, snapshot);

    if (!blocks.length) {
      const empty = this.element("p", "fg-inspector-empty");
      empty.textContent = `No ${slot.label.toLowerCase()} configured.`;
      section.append(empty);
    }

    for (const [index, block] of blocks.entries()) {
      const definition = snapshot.schema.blocks.find((candidate) => candidate.type === block.type);
      this.appendBlock(section, block.id, definition?.label ?? block.type, index, blocks.length);
    }

    this.body.append(section);
  }

  private appendBlockPicker(
    section: HTMLElement,
    owner: { kind: "node" | "connection"; id: string },
    slot: BlockSlotSchema,
    snapshot: DocumentSnapshot,
  ): void {
    const header = this.element("div", "fg-inspector-slot-header"),
      heading = this.element("h4");
    heading.textContent = slot.label;
    const picker = this.element("div", "fg-inspector-block-picker");
    picker.hidden = true;
    const add = this.button(`Add ${slot.label}`, () => {
      picker.hidden = !picker.hidden;
    });
    add.dataset.inspectorAddBlock = slot.id;

    const availableDefinitions = slot.allowedTypes.flatMap((type) => {
      const definition = snapshot.schema.blocks.find((block) => block.type === type);
      if (!definition || !canCreateBlock(snapshot.schema, snapshot.document, owner, slot.id, type)) {
        return [];
      }

      return [definition];
    });
    add.disabled = availableDefinitions.length === 0;
    header.append(heading, add);
    section.append(header, picker);

    for (const definition of availableDefinitions) {
      picker.append(
        this.button(definition.label, () =>
          this.editBlock(
            `Add ${definition.label}`,
            (draft) => {
              draft.createBlock(owner, slot.id, definition.type);
            },
            () => this.options.onBlockCreated?.(definition.type),
          ),
        ),
      );
    }
  }

  private appendBlock(section: HTMLElement, id: string, label: string, index: number, length: number): void {
    const item = this.element("details", "fg-inspector-block");
    item.open = true;
    item.dataset.inspectorBlock = id;
    const summary = this.element("summary");
    const title = this.element("span");
    title.textContent = label;
    summary.append(title);
    for (const [symbol, command, next] of [
      ["↑", "Move up", index - 1],
      ["↓", "Move down", index + 1],
    ] as const) {
      const move = this.blockButton(symbol, `${command} ${label}`, () =>
        this.editBlock(command, (draft) => {
          draft.moveBlock(id, next);
        }),
      );
      move.disabled = next < 0 || next >= length;
      summary.append(move);
    }

    summary.append(
      this.blockButton("×", `Remove ${label}`, () =>
        this.editBlock(`Remove ${label}`, (draft) => {
          draft.remove({ kind: "block", id });
        }),
      ),
    );
    const content = this.element("div", "fg-inspector-block-content");
    item.append(summary, content);
    section.append(item);
    this.attachBlockInspector(id, content);
  }

  private blockButton(symbol: string, label: string, activate: () => void): HTMLButtonElement {
    const button = this.button(symbol, activate);
    button.setAttribute("aria-label", label);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    return button;
  }

  private attachBlockInspector(id: string, content: HTMLElement): void {
    this.usedChildren.add(id);
    const previous = this.children.get(id);
    if (previous) {
      content.dataset.inspectorChildPlaceholder = id;
      previous.controller.refresh();
      return;
    }

    this.children.set(id, {
      body: content,
      controller: new InspectorController(content, this.model, {
        ...this.options,
        target: "selection",
        fields: undefined,
        elementTarget: { kind: "block", id },
        onChange: () => this.changed(),
      }),
    });
  }

  private editBlock(label: string, apply: Parameters<DocumentModel["transact"]>[1], accepted?: () => void): void {
    try {
      const result = this.model.transact(label, apply);
      if (result.kind === "rejected") {
        this.message(result.diagnostics.map((item) => item.message).join("\n") || "Edit rejected.", true);
      } else {
        if (result.kind === "accepted") {
          accepted?.();
        }

        this.changed();
      }
    } catch (failure) {
      this.message(errorMessage(failure), true);
    }
  }

  private reconcileChildren(): void {
    for (const placeholder of this.body.querySelectorAll<HTMLElement>("[data-inspector-child-placeholder]")) {
      const child = this.children.get(placeholder.dataset.inspectorChildPlaceholder!);
      const parent = placeholder.parentElement;
      if (!child || !parent) {
        continue;
      }

      const moveBefore = (parent as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
      if (moveBefore && child.body.isConnected && parent.isConnected) {
        moveBefore.call(parent, child.body, placeholder);
      } else {
        parent.insertBefore(child.body, placeholder);
      }

      placeholder.remove();
    }

    for (const [id, child] of this.children) {
      if (!this.usedChildren.has(id)) {
        child.controller.dispose();
        this.children.delete(id);
      }
    }
  }

  private commit(
    field: FieldSchema,
    value: JsonValue,
    target: ResolvedTarget,
    snapshot: DocumentSnapshot,
    generation: number,
    groupHeader = false,
  ): void {
    if (!this.current(snapshot, generation) || !this.editable(field, target, snapshot, groupHeader)) {
      return;
    }

    if (equalJson(readInspectorPath(target.entity, field.binding).value, value)) {
      return;
    }

    try {
      const outcome = this.model.transact(`Edit ${field.label}`, (draft) => {
        draft.set(target.target, field.binding, value);
        for (const dependent of target.fields) {
          if (dependent.id !== field.id && dependent.dependsOn?.includes(field.id)) {
            draft.resetField(target.target, dependent.id);
          }
        }
      });

      if (outcome.kind === "rejected") {
        this.message(outcome.diagnostics.map((item) => item.message).join("\n") || "Edit rejected.", true);
        return;
      }

      this.changed();
    } catch (failure) {
      this.message(errorMessage(failure), true);
    }
  }

  private reset(field: FieldSchema, target: ResolvedTarget, snapshot: DocumentSnapshot, generation: number): void {
    if (!this.current(snapshot, generation) || !this.editable(field, target, snapshot)) {
      return;
    }

    try {
      const outcome = this.model.transact(`Reset ${field.label}`, (draft) => {
        draft.resetField(target.target, field.id);
        for (const dependent of target.fields) {
          if (dependent.id !== field.id && dependent.dependsOn?.includes(field.id)) {
            draft.resetField(target.target, dependent.id);
          }
        }
      });

      if (outcome.kind === "rejected") {
        this.message(outcome.diagnostics.map((item) => item.message).join("\n") || "Reset rejected.", true);
      } else {
        this.changed();
      }
    } catch (failure) {
      this.message(errorMessage(failure), true);
    }
  }

  private editable(
    field: FieldSchema,
    target: ResolvedTarget,
    snapshot: DocumentSnapshot,
    groupHeader = false,
  ): boolean {
    const context: BindingContext = {
      document: snapshot.document,
      target: target.entity,
      selection: snapshot.selection,
    };

    const wrapper = [...this.body.querySelectorAll<HTMLElement>("[data-inspector-field]")].find(
      (element) => element.dataset.inspectorField === field.id,
    );

    return (
      !readInspectorPath(target.entity, field.binding).error &&
      (groupHeader || wrapper?.dataset.inspectorGroupDisabled !== "true") &&
      isFieldVisible(field, target.fields, context, context.target, this.options.metadataHints) &&
      isFieldEnabled(field, target.fields, context, context.target, this.options.metadataHints) &&
      !hasMetadata(field, "DisplayAsString")
    );
  }

  private actionButton(action: PanelAction, state: InspectorRenderState, fieldEnabled: boolean): HTMLButtonElement {
    const { context, snapshot, generation } = state;
    const request = resolveInspectorBinding(action.operation.request, context);
    const declared = snapshot.schema.operations.some((operation) => operation.id === action.operation.operationId);
    const enabled =
      fieldEnabled &&
      declared &&
      request.found &&
      matchesInspectorCondition(action.enabledWhen, context) &&
      this.services.canRunAction;
    const button = this.button(action.label, () => {
      if (!enabled || !this.current(snapshot, generation)) {
        return;
      }

      this.runAction(button, action, request.value!, state, enabled);
    });
    button.dataset.inspectorAction = action.id;
    button.disabled = !enabled;
    if (!declared) {
      button.title = "Operation unavailable in this schema.";
    } else if (!request.found) {
      button.title = "Waiting for required values.";
    } else if (!this.services.canRunAction) {
      button.title = "No action provider available.";
    }

    return button;
  }

  private runAction(
    button: HTMLButtonElement,
    action: PanelAction,
    request: JsonValue,
    state: InspectorRenderState,
    enabled: boolean,
  ): void {
    const { snapshot, generation } = state;
    const pending = this.requests.capture(snapshot, (captured) => this.current(captured, generation));
    button.disabled = true;
    button.setAttribute("aria-busy", "true");

    const call = cloneJson({
      operationId: action.operation.operationId,
      request,
      context: { documentId: snapshot.document.id, changeId: snapshot.changeId, selection: snapshot.selection },
    });
    const run = async (): Promise<void> => {
      try {
        const result = await this.services.runAction(call, snapshot.document, pending.signal);
        if (pending.current()) {
          this.publishActionResult(action, result);
        }
      } catch (failure) {
        if (pending.current()) {
          this.message(errorMessage(failure), true);
        }
      } finally {
        pending.retire();
        if (this.current(snapshot, generation)) {
          button.disabled = !enabled;
          button.removeAttribute("aria-busy");
        }
      }
    };

    void run();
  }

  private publishActionResult(action: PanelAction, result: ActionResult): void {
    const display = result.value;
    if (result.document) {
      const outcome = this.model.propose(action.label, result.document);
      if (outcome.kind === "rejected") {
        this.message(outcome.diagnostics.map((item) => item.message).join("\n") || "Action edit rejected.", true);
        return;
      }

      this.changed();
    }

    if (result.diagnostics?.length) {
      this.message(
        result.diagnostics.map((item) => item.message).join("\n"),
        result.diagnostics.some((item) => item.severity === "error"),
      );
    } else {
      this.message(displayValue(display), false);
    }
  }

  private current(snapshot: DocumentSnapshot, generation: number): boolean {
    if (this.disposed || generation !== this.generation) {
      return false;
    }

    const current = this.model.snapshot;
    return current.changeId === snapshot.changeId && equalJson(current.selection, snapshot.selection);
  }

  private changed(): void {
    const generation = this.generation;
    const root = this.body.getRootNode(),
      active = root instanceof this.document.defaultView!.ShadowRoot ? root.activeElement : this.document.activeElement;
    const ownedFocus = Boolean(active && this.body.contains(active));

    this.options.onChange();
    if (!this.disposed && generation === this.generation) {
      this.refresh();
    }

    const next =
      root instanceof this.document.defaultView!.ShadowRoot ? root.activeElement : this.document.activeElement;
    if (ownedFocus && this.body.isConnected && (!next || !this.body.contains(next))) {
      this.body.focus({ preventScroll: true });
    }
  }

  private message(text: string, error: boolean): void {
    if (!this.status || this.disposed) {
      return;
    }

    this.status.textContent = text;
    this.status.hidden = !text;
    this.status.classList.toggle("fg-inspector-error", error);
    if (error) {
      this.status.dataset.inspectorError = "";
    } else {
      delete this.status.dataset.inspectorError;
    }
  }

  private captureFocus(): {
    field?: string;
    owner?: string;
    index: number;
    start: number | null;
    end: number | null;
  } | null {
    const active =
      this.body.getRootNode() instanceof this.document.defaultView!.ShadowRoot
        ? (this.body.getRootNode() as ShadowRoot).activeElement
        : this.document.activeElement;
    if (!active || !this.body.contains(active)) {
      return null;
    }

    const field = active.closest<HTMLElement>("[data-inspector-field]");
    if (!field) {
      return null;
    }

    const input = active as HTMLInputElement;
    return {
      field: field.dataset.inspectorField,
      owner: active.closest<HTMLElement>("[data-inspector-target]")?.dataset.inspectorTarget,
      index: [...field.querySelectorAll("input,textarea,select,button")].indexOf(active),
      start: input.selectionStart ?? null,
      end: input.selectionEnd ?? null,
    };
  }

  private restoreFocus(focus: ReturnType<InspectorController["captureFocus"]>): void {
    if (!focus?.field) {
      return;
    }

    const field = [...this.body.querySelectorAll<HTMLElement>("[data-inspector-field]")].find(
      (field) =>
        field.dataset.inspectorField === focus.field &&
        (!focus.owner ||
          field.closest<HTMLElement>("[data-inspector-target]")?.dataset.inspectorTarget === focus.owner),
    );
    const input = field?.querySelectorAll<HTMLInputElement>("input,textarea,select,button")[focus.index];
    if (!input || input.disabled || field?.hidden) {
      return;
    }

    input.focus({ preventScroll: true });
    if (
      focus.start !== null &&
      focus.end !== null &&
      (input.tagName === "TEXTAREA" || ["text", "search", "url", "tel", "password"].includes(input.type))
    ) {
      input.setSelectionRange(focus.start, focus.end);
    }
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] {
    const node = this.document.createElement(tag);
    node.className = className;
    return node;
  }

  private button(label: string, activate: () => void): HTMLButtonElement {
    const button = this.element("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", activate);
    return button;
  }
}

function resolveTarget(
  snapshot: DocumentSnapshot,
  mode: "document" | "selection" | undefined,
  explicit?: ElementTarget,
): ResolvedTarget {
  const document = snapshot.document,
    selection = snapshot.selection;
  const target =
    explicit ??
    (mode === "document"
      ? ({ kind: "document" } as const)
      : (selection.primary ?? selection.targets[0] ?? ({ kind: "document" } as const)));
  if (target.kind === "document") {
    return { target, entity: document, fields: snapshot.schema.fields, label: "Document", unknown: false };
  }

  const index = getDocumentIndex(snapshot.schema, document);
  const entity = index.entity(target);
  if (!entity) {
    return {
      target: { kind: "document" },
      entity: document,
      fields: snapshot.schema.fields,
      label: "Document",
      unknown: false,
    };
  }

  const definition = index.definition(target);
  const label =
    "label" in entity && typeof entity.label === "string" && entity.label
      ? entity.label
      : (definition?.label ?? ("type" in entity ? entity.type : "Document"));

  return { target, entity, fields: definition?.fields ?? [], definition, label, unknown: !definition };
}

function errorMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
