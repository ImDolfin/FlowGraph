import type { EditorDocument, ElementTarget } from "../contracts/document.js";
import type { FieldSchema, OptionItem } from "../contracts/fields.js";
import type { JsonValue } from "../contracts/json.js";
import type { PanelAction } from "../contracts/panels.js";
import type { ActionProvider, DataOptionsProvider, OperationProvider, RequestContext } from "../contracts/providers.js";
import type { ElementSchema } from "../contracts/schema.js";
import { cloneJson } from "../contracts/serialization.js";
import { equalJson } from "../bindings/json-path.js";
import type { BindingContext } from "../bindings/evaluate.js";
import type { DocumentModel } from "../editing/document-model.js";
import type { DocumentSnapshot } from "../editing/types.js";
import { createFieldControl, resizeMultilineControls } from "./controls.js";
import { appendInspectorLayout } from "./layout.js";
import { displayValue, hasMetadata, isFieldEnabled, isFieldVisible, matchesInspectorCondition, readInspectorPath, resolveInspectorBinding } from "./metadata.js";
import { InspectorOptions } from "./options.js";
import { appendControlSuffix, appendFieldHelp, appendFieldMessages, decorateField } from "./field-frame.js";

/** Optional provider capabilities and notification boundary of one mounted inspector. */
export interface InspectorControllerOptions {
  readonly dataOptions?: DataOptionsProvider;
  readonly actions?: ActionProvider;
  readonly operations?: OperationProvider;
  readonly onChange: () => void;
  readonly target?: "document" | "selection";
}

interface ResolvedTarget {
  readonly target: ElementTarget;
  readonly entity: unknown;
  readonly fields: readonly FieldSchema[];
  readonly definition?: ElementSchema;
  readonly label: string;
  readonly unknown: boolean;
}

/** Owns schema-generated inspector controls, transient groups and cancellable provider publications. */
export class InspectorController {
  private readonly document: Document;
  private readonly loader: InspectorOptions;
  private readonly tabs = new Map<string, string>();
  private readonly foldouts = new Map<string, boolean>();
  private readonly requests = new Set<AbortController>();
  private generation = 0;
  private disposed = false;
  private contextKey = "";
  private status: HTMLElement | null = null;

  /** Creates a renderer in an owned content region; providers remain outside serialized authoring data. */
  constructor(private readonly body: HTMLElement, private readonly model: DocumentModel, private readonly options: InspectorControllerOptions) {
    this.document = body.ownerDocument;
    const dataOptions = options.dataOptions ?? (options.operations ? { load: options.operations.invoke.bind(options.operations) } : undefined);
    this.loader = new InspectorOptions(dataOptions);
    this.refresh();
  }

  /** Reconciles the current target and retires all callbacks from earlier renders. */
  refresh(): void {
    if (this.disposed) return;
    const generation = ++this.generation;
    for (const request of this.requests) request.abort(); this.requests.clear();
    const snapshot = this.model.snapshot, resolved = resolveTarget(snapshot, this.options.target);
    const contextKey = JSON.stringify([snapshot.changeId, snapshot.selection, snapshot.schema, resolved.target]);
    if (contextKey !== this.contextKey) { this.loader.retire(); this.contextKey = contextKey; }
    const focused = this.captureFocus();
    const scroll = this.body.scrollTop;
    for (const details of this.body.querySelectorAll<HTMLDetailsElement>("details.fg-inspector-foldout")) this.foldouts.set(details.dataset.inspectorGroup!, details.open);
    this.body.replaceChildren(); this.body.classList.add("fg-inspector");
    this.body.dataset.inspectorTarget = resolved.target.kind === "document" ? "document" : `${resolved.target.kind}:${resolved.target.id}`;
    const heading = this.element("h3"); heading.textContent = resolved.label; this.body.append(heading);
    const status = this.element("div", "fg-inspector-status"); status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite"); status.hidden = true; this.status = status; this.body.append(status);
    if (resolved.definition?.description) { const description = this.element("p"); description.textContent = resolved.definition.description; this.body.append(description); }
    appendFieldMessages(this.body, resolved.definition?.metadata, "TypeInfoBox");
    if (resolved.unknown) {
      const text = this.element("p"); text.textContent = "Definition unavailable. Authored data is preserved.";
      const raw = this.element("pre", "fg-inspector-raw"); raw.dataset.inspectorRaw = ""; raw.textContent = JSON.stringify(resolved.entity, null, 2); raw.tabIndex = 0;
      this.body.append(text, raw); return;
    }
    const context: BindingContext = { document: snapshot.document, target: resolved.entity, selection: snapshot.selection };
    const requestContext: RequestContext = { documentId: snapshot.document.id, changeId: snapshot.changeId, selection: snapshot.selection };
    const elements = new Map<string, HTMLElement>();
    for (const field of resolved.fields) {
      if (hasMetadata(field, "HideInInspector")) continue;
      const wrapper = this.element("div", "fg-inspector-field"); wrapper.dataset.inspectorField = field.id; wrapper.dataset.inspectorControl = field.control;
      wrapper.hidden = !isFieldVisible(field, resolved.fields, context);
      const binding = readInspectorPath(resolved.entity, field.binding), value = binding.value;
      const enabled = !binding.error && isFieldEnabled(field, resolved.fields, context);
      decorateField(wrapper, field);
      const label = this.element("div", "fg-inspector-label"); label.textContent = field.label; label.hidden = hasMetadata(field, "HideLabel"); wrapper.append(label);
      const content = this.element("div", "fg-inspector-control"); wrapper.append(content);
      const error = this.element("div", "fg-inspector-error"); error.dataset.inspectorError = ""; error.setAttribute("role", "alert"); error.hidden = true;
      const showError = (message: string): void => { error.textContent = message; error.hidden = !message; };
      if (binding.error) showError(`Field unavailable: ${binding.error} Authored data is preserved.`);
      const render = (items?: readonly OptionItem[], unavailable = false): void => {
        if (this.disposed || generation !== this.generation) return;
        content.replaceChildren();
        const control = createFieldControl(this.document, { field, value, items, commit: value => this.commit(field, value, resolved, snapshot, generation), error: showError });
        content.append(control);
        appendControlSuffix(content, field);
        for (const input of content.querySelectorAll<HTMLInputElement>("input,button,select,textarea")) input.disabled = !enabled || unavailable || wrapper.dataset.inspectorGroupDisabled === "true" || input.dataset.inspectorIntrinsicDisabled === "true";
        if (field.required) for (const input of content.querySelectorAll<HTMLInputElement>("input,select,textarea")) input.required = true;
      };
      render(undefined, field.options?.kind === "operation");
      appendFieldHelp(wrapper, field);
      const actions = this.element("div", "fg-inspector-field-actions");
      if (Object.hasOwn(field, "defaultValue") || value !== undefined) {
        const reset = this.button("Reset", () => this.reset(field, resolved, snapshot, generation)); reset.dataset.inspectorReset = field.id; reset.setAttribute("aria-label", `Reset ${field.label}`); reset.disabled = !enabled; actions.append(reset);
      }
      for (const action of resolved.definition?.actions ?? []) if (action.fieldId === field.id) actions.append(this.actionButton(action, context, resolved, snapshot, generation, enabled));
      if (actions.childElementCount) wrapper.append(actions);
      wrapper.append(error);
      if (field.options?.kind === "operation" && !binding.error) {
        const source = field.options;
        const loading = this.element("small"); loading.textContent = "Loading options…"; loading.dataset.inspectorLoading = field.id; wrapper.append(loading);
        const retry = this.button("Retry", () => { this.loader.refresh(); this.refresh(); }); retry.dataset.inspectorRetry = field.id; retry.setAttribute("aria-label", `Retry ${field.label}`); retry.hidden = true; wrapper.append(retry);
        const request = resolveInspectorBinding(source.operation.request, context);
        if (!request.found) { loading.textContent = "Waiting for required values."; }
        else void this.loader.load(source, snapshot.schema, context, requestContext).then(items => {
          if (!this.current(snapshot, generation)) return;
          loading.textContent = items.length ? "" : "No options available."; loading.hidden = items.length > 0; showError(""); render(items);
        }, failure => {
          if (!this.current(snapshot, generation)) return;
          loading.hidden = true; showError(errorMessage(failure)); retry.hidden = false; render([], true);
        });
      }
      elements.set(field.id, wrapper);
    }
    const fields = this.element("div", "fg-inspector-fields");
    appendInspectorLayout(fields, { fields: resolved.fields, context, elements, tabs: this.tabs, foldouts: this.foldouts, commit: (field, value) => this.commit(field, value, resolved, snapshot, generation, true) });
    this.body.append(fields);
    for (const action of resolved.definition?.actions ?? []) if (!action.fieldId) this.body.append(this.actionButton(action, context, resolved, snapshot, generation, true));
    if (!resolved.fields.length) { const empty = this.element("p"); empty.textContent = "No editable fields."; this.body.append(empty); }
    const raw = this.element("details", "fg-inspector-authored"); const summary = this.element("summary"); summary.textContent = "Authored data";
    const json = this.element("pre", "fg-inspector-raw"); json.dataset.inspectorRaw = ""; json.textContent = JSON.stringify(resolved.entity, null, 2); raw.append(summary, json); this.body.append(raw);
    resizeMultilineControls(this.body);
    this.body.scrollTop = scroll; this.restoreFocus(focused);
  }

  /** Cancels pending work and releases this inspector's controls and transient state. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; ++this.generation; this.loader.dispose();
    for (const request of this.requests) request.abort(); this.requests.clear();
    this.tabs.clear(); this.foldouts.clear(); this.body.replaceChildren(); this.body.classList.remove("fg-inspector"); delete this.body.dataset.inspectorTarget;
  }

  /** Remeasures visible multiline controls after panel visibility, width or docking changes. */
  layout(): void { if (!this.disposed) resizeMultilineControls(this.body); }

  private commit(field: FieldSchema, value: JsonValue, target: ResolvedTarget, snapshot: DocumentSnapshot, generation: number, groupHeader = false): void {
    if (!this.current(snapshot, generation) || !this.editable(field, target, snapshot, groupHeader)) return;
    if (equalJson(readInspectorPath(target.entity, field.binding).value, value)) return;
    try {
      const outcome = this.model.transact(`Edit ${field.label}`, draft => {
        draft.set(target.target, field.binding, value);
        for (const dependent of target.fields) if (dependent.id !== field.id && dependent.dependsOn?.includes(field.id)) draft.resetField(target.target, dependent.id);
      });
      if (outcome.kind === "rejected") { this.message(outcome.diagnostics.map(item => item.message).join("\n") || "Edit rejected.", true); return; }
      this.changed();
    } catch (failure) { this.message(errorMessage(failure), true); }
  }

  private reset(field: FieldSchema, target: ResolvedTarget, snapshot: DocumentSnapshot, generation: number): void {
    if (!this.current(snapshot, generation) || !this.editable(field, target, snapshot)) return;
    try {
      const outcome = this.model.transact(`Reset ${field.label}`, draft => {
        draft.resetField(target.target, field.id);
        for (const dependent of target.fields) if (dependent.id !== field.id && dependent.dependsOn?.includes(field.id)) draft.resetField(target.target, dependent.id);
      });
      if (outcome.kind === "rejected") this.message(outcome.diagnostics.map(item => item.message).join("\n") || "Reset rejected.", true);
      else this.changed();
    } catch (failure) { this.message(errorMessage(failure), true); }
  }

  private editable(field: FieldSchema, target: ResolvedTarget, snapshot: DocumentSnapshot, groupHeader = false): boolean {
    const context: BindingContext = { document: snapshot.document, target: target.entity, selection: snapshot.selection };
    const wrapper = [...this.body.querySelectorAll<HTMLElement>("[data-inspector-field]")].find(element => element.dataset.inspectorField === field.id);
    return !readInspectorPath(target.entity, field.binding).error && (groupHeader || wrapper?.dataset.inspectorGroupDisabled !== "true") && isFieldVisible(field, target.fields, context) && isFieldEnabled(field, target.fields, context) && !hasMetadata(field, "DisplayAsString");
  }

  private actionButton(action: PanelAction, context: BindingContext, target: ResolvedTarget, snapshot: DocumentSnapshot, generation: number, fieldEnabled: boolean): HTMLButtonElement {
    const request = resolveInspectorBinding(action.operation.request, context);
    const declared = snapshot.schema.operations.some(operation => operation.id === action.operation.operationId);
    const enabled = fieldEnabled && declared && request.found && matchesInspectorCondition(action.enabledWhen, context) && Boolean(this.options.actions || this.options.operations);
    const button = this.button(action.label, () => {
      if (!enabled || !this.current(snapshot, generation)) return;
      const controller = new AbortController(); this.requests.add(controller); button.disabled = true; button.setAttribute("aria-busy", "true");
      const call = cloneJson({ operationId: action.operation.operationId, request: request.value!, context: { documentId: snapshot.document.id, changeId: snapshot.changeId, selection: snapshot.selection } });
      const run = async (): Promise<void> => {
        try {
          let display: JsonValue;
          if (this.options.actions) {
            const result = await this.options.actions.execute({ ...call, document: cloneJson(snapshot.document) }, controller.signal);
            if (!this.current(snapshot, generation) || controller.signal.aborted) return;
            const detached = cloneJson(result);
            display = detached.value;
            if (detached.document) {
              const outcome = this.model.propose(action.label, detached.document);
              if (outcome.kind === "rejected") { this.message(outcome.diagnostics.map(item => item.message).join("\n") || "Action edit rejected.", true); return; }
              this.changed();
            }
            if (detached.diagnostics?.length) this.message(detached.diagnostics.map(item => item.message).join("\n"), detached.diagnostics.some(item => item.severity === "error"));
            else this.message(displayValue(display), false);
          } else {
            display = cloneJson(await this.options.operations!.invoke(call, controller.signal));
            if (!this.current(snapshot, generation) || controller.signal.aborted) return;
            this.message(displayValue(display), false);
          }
        } catch (failure) {
          if (this.current(snapshot, generation) && !controller.signal.aborted) this.message(errorMessage(failure), true);
        } finally {
          this.requests.delete(controller);
          if (this.current(snapshot, generation)) { button.disabled = !enabled; button.removeAttribute("aria-busy"); }
        }
      };
      void run();
    });
    button.dataset.inspectorAction = action.id; button.disabled = !enabled;
    if (!declared) button.title = "Operation unavailable in this schema.";
    else if (!request.found) button.title = "Waiting for required values.";
    else if (!this.options.actions && !this.options.operations) button.title = "No action provider available.";
    return button;
  }

  private current(snapshot: DocumentSnapshot, generation: number): boolean {
    if (this.disposed || generation !== this.generation) return false;
    const current = this.model.snapshot;
    return current.changeId === snapshot.changeId && equalJson(current.selection, snapshot.selection);
  }

  private changed(): void {
    const generation = this.generation;
    this.options.onChange();
    if (!this.disposed && generation === this.generation) this.refresh();
  }

  private message(text: string, error: boolean): void {
    if (!this.status || this.disposed) return;
    this.status.textContent = text; this.status.hidden = !text; this.status.classList.toggle("fg-inspector-error", error);
    if (error) this.status.dataset.inspectorError = ""; else delete this.status.dataset.inspectorError;
  }

  private captureFocus(): { field?: string; index: number; start: number | null; end: number | null } | null {
    const active = this.body.getRootNode() instanceof this.document.defaultView!.ShadowRoot ? (this.body.getRootNode() as ShadowRoot).activeElement : this.document.activeElement;
    if (!active || !this.body.contains(active)) return null;
    const field = active.closest<HTMLElement>("[data-inspector-field]"); if (!field) return null;
    const input = active as HTMLInputElement;
    return { field: field.dataset.inspectorField, index: [...field.querySelectorAll("input,textarea,select,button")].indexOf(active), start: input.selectionStart ?? null, end: input.selectionEnd ?? null };
  }

  private restoreFocus(focus: ReturnType<InspectorController["captureFocus"]>): void {
    if (!focus?.field) return;
    const field = [...this.body.querySelectorAll<HTMLElement>("[data-inspector-field]")].find(field => field.dataset.inspectorField === focus.field);
    const input = field?.querySelectorAll<HTMLInputElement>("input,textarea,select,button")[focus.index];
    if (!input || input.disabled || field?.hidden) return;
    input.focus({ preventScroll: true });
    if (focus.start !== null && focus.end !== null && (input.tagName === "TEXTAREA" || ["text", "search", "url", "tel", "password"].includes(input.type))) input.setSelectionRange(focus.start, focus.end);
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] { const node = this.document.createElement(tag); node.className = className; return node; }
  private button(label: string, activate: () => void): HTMLButtonElement { const button = this.element("button"); button.type = "button"; button.textContent = label; button.addEventListener("click", activate); return button; }
}

function resolveTarget(snapshot: DocumentSnapshot, mode: "document" | "selection" | undefined): ResolvedTarget {
  const document = snapshot.document, selection = snapshot.selection;
  const target = mode === "document" ? { kind: "document" } as const : selection.primary ?? selection.targets[0] ?? { kind: "document" } as const;
  if (target.kind === "document") return { target, entity: document, fields: snapshot.schema.fields, label: "Document", unknown: false };
  const entity = target.kind === "node" ? document.nodes.find(node => node.id === target.id)
    : target.kind === "connection" ? document.connections.find(connection => connection.id === target.id)
    : [...document.nodes, ...document.connections].flatMap(owner => Object.values(owner.blocks).flat()).find(block => block.id === target.id);
  if (!entity) return { target: { kind: "document" }, entity: document, fields: snapshot.schema.fields, label: "Document", unknown: false };
  const catalog = target.kind === "node" ? snapshot.schema.nodes : target.kind === "connection" ? snapshot.schema.connections : snapshot.schema.blocks;
  const definition = catalog.find(item => item.type === entity.type);
  return { target, entity, fields: definition?.fields ?? [], definition, label: definition?.label ?? entity.type, unknown: !definition };
}

function errorMessage(failure: unknown): string { return failure instanceof Error ? failure.message : String(failure); }
