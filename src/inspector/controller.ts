import {
  ARIA_ATTRIBUTE, ARIA_LIVE, ARIA_ROLE, DOM_BOOLEAN, DOM_EVENT, HTML_TAG, INPUT_TYPE, TAB_INDEX,
} from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_SELECTORS } from "../fields/dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { ELEMENT_KIND, DOCUMENT_ID_PATH, type BlockDocument, type ElementTarget } from "../contracts/document.js";
import {
  FIELD_PROPERTY,
  OPTION_SOURCE_KIND,
  type FieldSchema,
  type OptionItem,
  type OptionSource,
} from "../contracts/fields.js";
import type { JsonValue } from "../contracts/json.js";
import type { PanelAction } from "../contracts/panels.js";
import {
  DIAGNOSTIC_SEVERITY,
  type ActionProvider,
  type ActionResult,
  type DataOptionsProvider,
  type OperationProvider,
  type RequestContext,
} from "../contracts/providers.js";
import type { BlockSlotSchema, ElementSchema } from "../contracts/schema.js";
import { cloneJson } from "../contracts/serialization.js";
import { equalJson } from "../bindings/json-path.js";
import type { BindingContext } from "../bindings/evaluate.js";
import type { DocumentModel } from "../editing/document-model.js";
import { canCreateBlock } from "../editing/permissions.js";
import { EDIT_OUTCOME_KIND, type DocumentSnapshot } from "../editing/types.js";
import { getDocumentIndex, rulesFor, type OwnerTarget } from "../core/indexes.js";
import { EditorServices } from "../services/editor-services.js";
import { RequestScope } from "../services/request-scope.js";
import { supportsTextSelection, JSON_PREVIEW_INDENT } from "../ui/dom.js";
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

/** Determines whether an inspector follows selection or shows document fields. */
export const INSPECTOR_MODE = Object.freeze({ document: "document", selection: "selection" } as const);

const WAITING_FOR_VALUES = "Waiting for required values.";
const EDIT_REJECTED = "Edit rejected.";
const TARGET_ID_SEPARATOR = ":";

/** Optional provider capabilities and notification boundary of one mounted inspector. */
export interface InspectorControllerOptions {
  readonly dataOptions?: DataOptionsProvider;
  readonly actions?: ActionProvider;
  readonly operations?: OperationProvider;
  /** Shared resolved runtime capabilities for a workbench mount. */
  readonly services?: EditorServices;
  readonly metadataHints?: MetadataHintRegistry;
  readonly onChange: () => void;
  readonly target?: (typeof INSPECTOR_MODE)[keyof typeof INSPECTOR_MODE];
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
    this.body.tabIndex = TAB_INDEX.programmaticOnly;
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
    for (const details of this.body.querySelectorAll<HTMLDetailsElement>(FIELD_SELECTORS.foldout)) {
      this.foldouts.set(details.getAttribute(FIELD_ATTRIBUTES.group)!, details.open);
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
    if (hasMetadata(field, METADATA_NAMES.HideInInspector)) {
      return undefined;
    }

    const wrapper = this.element(HTML_TAG.div, FIELD_CLASSES.field);
    wrapper.setAttribute(FIELD_ATTRIBUTES.id, field.id);
    wrapper.setAttribute(FIELD_ATTRIBUTES.control, field.control);
    wrapper.hidden = !isFieldVisible(field, resolved.fields, context, context.target, this.options.metadataHints);
    const binding = readInspectorPath(resolved.entity, field.binding),
      value = binding.value;
    const enabled =
      !binding.error && isFieldEnabled(field, resolved.fields, context, context.target, this.options.metadataHints);

    decorateField(wrapper, field, this.options.metadataHints);
    this.appendFieldLabel(wrapper, field);
    const content = this.element(HTML_TAG.div, FIELD_CLASSES.control);
    wrapper.append(content);
    const error = this.element(HTML_TAG.div, FIELD_CLASSES.error);
    error.setAttribute(FIELD_ATTRIBUTES.error, "");
    error.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.alert);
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
      field.options?.kind === OPTION_SOURCE_KIND.operation && !binding.error
        ? this.loader.peek(field.options, snapshot.schema, context, requestContext)
        : undefined;
    render(cachedItems, field.options?.kind === OPTION_SOURCE_KIND.operation && cachedItems === undefined);
    appendFieldHelp(wrapper, field);
    this.appendFieldActions(wrapper, field, state, enabled);
    wrapper.append(error);
    if (field.options?.kind === OPTION_SOURCE_KIND.operation && !binding.error) {
      this.loadFieldOptions(wrapper, field, field.options, state, render, showError);
    }

    return wrapper;
  }

  private appendFieldLabel(wrapper: HTMLElement, field: FieldSchema): void {
    const label = this.element(HTML_TAG.div, FIELD_CLASSES.label);
    label.textContent = field.label;
    label.hidden = hasMetadata(field, METADATA_NAMES.HideLabel);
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
        JSON.stringify([this.body.getAttribute(FIELD_ATTRIBUTES.target) ?? undefined, field.id]),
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
    const actions = this.element(HTML_TAG.div, FIELD_CLASSES.actions);
    const identity = resolved.target.kind === ELEMENT_KIND.document && equalJson(field.binding, DOCUMENT_ID_PATH);
    if (
      !identity ||
      (Object.hasOwn(field, FIELD_PROPERTY.defaultValue) &&
        typeof field.defaultValue === "string" &&
        field.defaultValue.trim().length > 0)
    ) {
      const reset = this.button("Reset", () => this.reset(field, resolved, snapshot, generation));
      reset.setAttribute(FIELD_ATTRIBUTES.reset, field.id);
      reset.setAttribute(ARIA_ATTRIBUTE.label, `Reset ${field.label}`);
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
    source: Extract<OptionSource, { kind: typeof OPTION_SOURCE_KIND.operation }>,
    state: InspectorRenderState,
    render: (items?: readonly OptionItem[], unavailable?: boolean) => void,
    showError: (message: string) => void,
  ): void {
    const { snapshot, generation, context, requestContext } = state;
    const loading = this.element(HTML_TAG.small);
    loading.textContent = "Loading options…";
    loading.setAttribute(FIELD_ATTRIBUTES.loading, field.id);
    wrapper.append(loading);
    const retry = this.createOptionsRetry(field);
    wrapper.append(retry);

    const request = resolveInspectorBinding(source.operation.request, context);
    if (!request.found) {
      loading.textContent = WAITING_FOR_VALUES;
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
    retry.setAttribute(FIELD_ATTRIBUTES.retry, field.id);
    retry.setAttribute(ARIA_ATTRIBUTE.label, `Retry ${field.label}`);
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
    const fields = this.element(HTML_TAG.div, FIELD_CLASSES.fields);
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
    const card = this.element(HTML_TAG.section, FIELD_CLASSES.card);
    if (resolved.target.kind !== ELEMENT_KIND.document) {
      const summary = this.element(HTML_TAG.div, FIELD_CLASSES.identity);
      const type = this.element(HTML_TAG.div);
      type.textContent = `Type: ${resolved.definition?.label ?? (resolved.entity as { type?: string }).type ?? ""}`;
      const identity =
        resolved.target.kind === ELEMENT_KIND.node
          ? snapshot.schema.nodes.find((node) => node.type === (resolved.entity as { type?: string }).type)?.appearance
              ?.identity
          : undefined;
      const id = this.element(HTML_TAG.div);
      id.textContent = `Id: ${identity ? displayValue(readInspectorPath(resolved.entity, identity).value) : resolved.target.id}`;
      summary.append(type, id);
      card.append(summary);

      if (identity) {
        for (const field of resolved.fields) {
          if (
            (field.readOnly || hasMetadata(field, METADATA_NAMES.ReadOnly)) &&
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
      const empty = this.element(HTML_TAG.p);
      empty.textContent = "No editable fields.";
      this.body.append(empty);
    }

    if (resolved.fields.some((field) => readInspectorPath(resolved.entity, field.binding).error)) {
      const raw = this.element(HTML_TAG.details, FIELD_CLASSES.authored);
      const summary = this.element(HTML_TAG.summary);
      summary.textContent = "Authored data";
      const json = this.element(HTML_TAG.pre, FIELD_CLASSES.raw);
      json.setAttribute(FIELD_ATTRIBUTES.raw, "");
      json.textContent = JSON.stringify(resolved.entity, null, JSON_PREVIEW_INDENT);
      raw.append(summary, json);
      this.body.append(raw);
    }
  }

  private resolveRender(): { snapshot: DocumentSnapshot; resolved: ResolvedTarget } {
    const snapshot = this.model.snapshot,
      source = resolveTarget(snapshot, this.options.target, this.options.elementTarget);
    this.renderedSnapshot = snapshot;

    const resolved =
      this.options.fields && source.target.kind === ELEMENT_KIND.document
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
    this.body.classList.add(FIELD_CLASSES.root);
    const targetAttribute = resolved.target.kind === ELEMENT_KIND.document
      ? ELEMENT_KIND.document
      : `${resolved.target.kind}${TARGET_ID_SEPARATOR}${resolved.target.id}`;
    this.body.setAttribute(FIELD_ATTRIBUTES.target, targetAttribute);
    const heading = this.element(HTML_TAG.h3);
    heading.textContent = resolved.label;
    this.body.append(heading);
    const status = this.element(HTML_TAG.div, FIELD_CLASSES.status);
    status.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.status);
    status.setAttribute(ARIA_ATTRIBUTE.live, ARIA_LIVE.polite);
    status.hidden = true;
    this.status = status;
    this.body.append(status);
    appendFieldMessages(this.body, resolved.definition?.metadata, METADATA_NAMES.TypeInfoBox);
  }

  private appendUnknown(resolved: ResolvedTarget, previousChildren: readonly ChildNode[]): void {
    const text = this.element(HTML_TAG.p);
    text.textContent = "Definition unavailable. Authored data is preserved.";
    const raw = this.element(HTML_TAG.pre, FIELD_CLASSES.raw);
    raw.setAttribute(FIELD_ATTRIBUTES.raw, "");
    raw.textContent = JSON.stringify(resolved.entity, null, JSON_PREVIEW_INDENT);
    raw.tabIndex = TAB_INDEX.inOrder;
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
    this.body.classList.remove(FIELD_CLASSES.root);
    this.body.removeAttribute(FIELD_ATTRIBUTES.target);
  }

  /** Remeasures visible multiline controls after panel visibility, width or docking changes. */
  layout(): void {
    if (!this.disposed) {
      resizeMultilineControls(this.body);
    }
  }

  private appendBlockSlots(target: ResolvedTarget, snapshot: DocumentSnapshot): void {
    if (target.target.kind !== ELEMENT_KIND.node && target.target.kind !== ELEMENT_KIND.connection) {
      return;
    }

    const owner: OwnerTarget = { kind: target.target.kind, id: target.target.id };

    const entity =
      owner.kind === ELEMENT_KIND.node
        ? snapshot.document.nodes.find((node) => node.id === owner.id)
        : snapshot.document.connections.find((edge) => edge.id === owner.id);
    if (!entity) {
      return;
    }

    const slots =
      owner.kind === ELEMENT_KIND.node
        ? (rulesFor(snapshot.schema, snapshot.document, entity as (typeof snapshot.document.nodes)[number])
            ?.blockSlots ?? [])
        : (snapshot.schema.connections.find((definition) => definition.type === entity.type)?.blockSlots ?? []);
    for (const slot of slots) {
      this.appendBlockSlot(owner, slot, entity.blocks[slot.id] ?? [], snapshot);
    }
  }

  private appendBlockSlot(
    owner: OwnerTarget,
    slot: BlockSlotSchema,
    blocks: readonly BlockDocument[],
    snapshot: DocumentSnapshot,
  ): void {
    if (!slot.allowedTypes.length && !blocks.length) {
      return;
    }

    const section = this.element(HTML_TAG.section, FIELD_CLASSES.blocks);
    section.setAttribute(FIELD_ATTRIBUTES.slot, slot.id);
    this.appendBlockPicker(section, owner, slot, snapshot);

    if (!blocks.length) {
      const empty = this.element(HTML_TAG.p, FIELD_CLASSES.empty);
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
    owner: OwnerTarget,
    slot: BlockSlotSchema,
    snapshot: DocumentSnapshot,
  ): void {
    const header = this.element(HTML_TAG.div, FIELD_CLASSES.slotHeader),
      heading = this.element(HTML_TAG.h4);
    heading.textContent = slot.label;
    const picker = this.element(HTML_TAG.div, FIELD_CLASSES.blockPicker);
    picker.hidden = true;
    const add = this.button(`Add ${slot.label}`, () => {
      picker.hidden = !picker.hidden;
    });
    add.setAttribute(FIELD_ATTRIBUTES.addBlock, slot.id);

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
    const item = this.element(HTML_TAG.details, FIELD_CLASSES.block);
    item.open = true;
    item.setAttribute(FIELD_ATTRIBUTES.block, id);
    const summary = this.element(HTML_TAG.summary);
    const title = this.element(HTML_TAG.span);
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
          draft.remove({ kind: ELEMENT_KIND.block, id });
        }),
      ),
    );
    const content = this.element(HTML_TAG.div, FIELD_CLASSES.blockContent);
    item.append(summary, content);
    section.append(item);
    this.attachBlockInspector(id, content);
  }

  private blockButton(symbol: string, label: string, activate: () => void): HTMLButtonElement {
    const button = this.button(symbol, activate);
    button.setAttribute(ARIA_ATTRIBUTE.label, label);
    button.addEventListener(DOM_EVENT.click, (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    return button;
  }

  private attachBlockInspector(id: string, content: HTMLElement): void {
    this.usedChildren.add(id);
    const previous = this.children.get(id);
    if (previous) {
      content.setAttribute(FIELD_ATTRIBUTES.childPlaceholder, id);
      previous.controller.refresh();
      return;
    }

    this.children.set(id, {
      body: content,
      controller: new InspectorController(content, this.model, {
        ...this.options,
        target: INSPECTOR_MODE.selection,
        fields: undefined,
        elementTarget: { kind: ELEMENT_KIND.block, id },
        onChange: () => this.changed(),
      }),
    });
  }

  private editBlock(label: string, apply: Parameters<DocumentModel["transact"]>[1], accepted?: () => void): void {
    try {
      const result = this.model.transact(label, apply);
      if (result.kind === EDIT_OUTCOME_KIND.rejected) {
        this.message(result.diagnostics.map((item) => item.message).join("\n") || EDIT_REJECTED, true);
      } else {
        if (result.kind === EDIT_OUTCOME_KIND.accepted) {
          accepted?.();
        }

        this.changed();
      }
    } catch (failure) {
      this.message(errorMessage(failure), true);
    }
  }

  private reconcileChildren(): void {
    for (const placeholder of this.body.querySelectorAll<HTMLElement>(FIELD_SELECTORS.childPlaceholder)) {
      const child = this.children.get(placeholder.getAttribute(FIELD_ATTRIBUTES.childPlaceholder)!);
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

      if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
        this.message(outcome.diagnostics.map((item) => item.message).join("\n") || EDIT_REJECTED, true);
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

      if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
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

    const wrapper = [...this.body.querySelectorAll<HTMLElement>(FIELD_SELECTORS.field)].find(
      (element) => element.getAttribute(FIELD_ATTRIBUTES.id) === field.id,
    );

    return (
      !readInspectorPath(target.entity, field.binding).error &&
      (groupHeader || wrapper?.getAttribute(FIELD_ATTRIBUTES.groupDisabled) !== DOM_BOOLEAN.true) &&
      isFieldVisible(field, target.fields, context, context.target, this.options.metadataHints) &&
      isFieldEnabled(field, target.fields, context, context.target, this.options.metadataHints) &&
      !hasMetadata(field, METADATA_NAMES.DisplayAsString)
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
    button.setAttribute(FIELD_ATTRIBUTES.action, action.id);
    button.disabled = !enabled;
    if (!declared) {
      button.title = "Operation unavailable in this schema.";
    } else if (!request.found) {
      button.title = WAITING_FOR_VALUES;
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
    button.setAttribute(ARIA_ATTRIBUTE.busy, DOM_BOOLEAN.true);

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
          button.removeAttribute(ARIA_ATTRIBUTE.busy);
        }
      }
    };

    void run();
  }

  private publishActionResult(action: PanelAction, result: ActionResult): void {
    const display = result.value;
    if (result.document) {
      const outcome = this.model.propose(action.label, result.document);
      if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
        this.message(outcome.diagnostics.map((item) => item.message).join("\n") || "Action edit rejected.", true);
        return;
      }

      this.changed();
    }

    if (result.diagnostics?.length) {
      this.message(
        result.diagnostics.map((item) => item.message).join("\n"),
        result.diagnostics.some((item) => item.severity === DIAGNOSTIC_SEVERITY.error),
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
    this.status.classList.toggle(FIELD_CLASSES.error, error);
    if (error) {
      this.status.setAttribute(FIELD_ATTRIBUTES.error, "");
    } else {
      this.status.removeAttribute(FIELD_ATTRIBUTES.error);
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

    const field = active.closest<HTMLElement>(FIELD_SELECTORS.field);
    if (!field) {
      return null;
    }

    const input = active as HTMLInputElement;
    return {
      field: field.getAttribute(FIELD_ATTRIBUTES.id) ?? undefined,
      owner: active.closest<HTMLElement>(FIELD_SELECTORS.target)?.getAttribute(FIELD_ATTRIBUTES.target) ?? undefined,
      index: [...field.querySelectorAll(FIELD_SELECTORS.focusableControl)].indexOf(active),
      start: input.selectionStart ?? null,
      end: input.selectionEnd ?? null,
    };
  }

  private restoreFocus(focus: ReturnType<InspectorController["captureFocus"]>): void {
    if (!focus?.field) {
      return;
    }

    const field = [...this.body.querySelectorAll<HTMLElement>(FIELD_SELECTORS.field)].find(
      (field) =>
        field.getAttribute(FIELD_ATTRIBUTES.id) === focus.field &&
        (!focus.owner ||
          field.closest<HTMLElement>(FIELD_SELECTORS.target)?.getAttribute(FIELD_ATTRIBUTES.target) === focus.owner),
    );
    const input = field?.querySelectorAll<HTMLInputElement>(FIELD_SELECTORS.focusableControl)[focus.index];
    if (!input || input.disabled || field?.hidden) {
      return;
    }

    input.focus({ preventScroll: true });
    if (
      focus.start !== null &&
      focus.end !== null &&
      supportsTextSelection(input)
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
    const button = this.element(HTML_TAG.button);
    button.type = INPUT_TYPE.button;
    button.textContent = label;
    button.addEventListener(DOM_EVENT.click, activate);
    return button;
  }
}

function resolveTarget(
  snapshot: DocumentSnapshot,
  mode: InspectorControllerOptions["target"],
  explicit?: ElementTarget,
): ResolvedTarget {
  const document = snapshot.document,
    selection = snapshot.selection;
  const target =
    explicit ??
    (mode === INSPECTOR_MODE.document
      ? ({ kind: ELEMENT_KIND.document } as const)
      : (selection.primary ?? selection.targets[0] ?? ({ kind: ELEMENT_KIND.document } as const)));
  if (target.kind === ELEMENT_KIND.document) {
    return { target, entity: document, fields: snapshot.schema.fields, label: "Document", unknown: false };
  }

  const index = getDocumentIndex(snapshot.schema, document);
  const entity = index.entity(target);
  if (!entity) {
    return {
      target: { kind: ELEMENT_KIND.document },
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
