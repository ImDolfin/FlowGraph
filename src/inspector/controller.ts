import { InspectorEdits } from "./edits.js";
import { InspectorFields } from "./fields.js";
import { InspectorBlocks } from "./blocks.js";
import { InspectorFocus } from "./focus.js";
import { resolveTarget } from "./target.js";
import type { InspectorCallbacks } from "./callbacks.js";
export { INSPECTOR_MODE } from "./types.js";
export type { InspectorControllerOptions } from "./types.js";
import { ARIA_ATTRIBUTE, ARIA_LIVE, ARIA_ROLE, HTML_TAG, TAB_INDEX } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES, FIELD_SELECTORS } from "../fields/dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { ELEMENT_KIND } from "../contracts/document.js";
import { type RequestContext } from "../contracts/providers.js";
import { equalJson } from "../bindings/json-path.js";
import { type BindingContext } from "../bindings/evaluate.js";
import { type DocumentModel } from "../editing/document-model.js";
import { type DocumentSnapshot } from "../editing/types.js";
import { EditorServices } from "../services/editor-services.js";
import { RequestScope } from "../services/request-scope.js";
import { JSON_PREVIEW_INDENT } from "../ui/dom.js";
import { resizeMultilineControls } from "../fields/controls.js";
import { FieldViewPool } from "../fields/field-view.js";
import { appendInspectorLayout } from "../fields/layout.js";
import { displayValue, hasMetadata, readInspectorPath } from "../fields/metadata.js";
import { InspectorOptions } from "../fields/options.js";
import { appendFieldMessages } from "../fields/field-frame.js";
import {
  INSPECTOR_MODE,
  TARGET_ID_SEPARATOR,
  type ResolvedTarget,
  type InspectorRenderState,
  type InspectorControllerOptions,
} from "./types.js";
import { InspectorDom } from "./dom.js";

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
  private readonly dom: InspectorDom;
  private readonly edits: InspectorEdits;
  private readonly fields: InspectorFields;
  private readonly blocks: InspectorBlocks;
  private readonly focus: InspectorFocus;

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
    this.dom = new InspectorDom(this.document);
    const callbacks: InspectorCallbacks = {
      current: (snapshot, generation) => this.current(snapshot, generation),
      rendering: (generation) => !this.disposed && generation === this.generation,
      refresh: () => this.refresh(),
      changed: () => this.changed(),
      message: (text, error) => this.message(text, error),
    };
    this.edits = new InspectorEdits(body, model, options, this.services, this.requests, callbacks, this.dom);
    this.fields = new InspectorFields(body, options, this.loader, this.fieldViews, this.edits, callbacks, this.dom);
    this.blocks = new InspectorBlocks(
      body,
      model,
      options,
      callbacks,
      (content, id) =>
        new InspectorController(content, model, {
          ...options,
          target: INSPECTOR_MODE.selection,
          fields: undefined,
          elementTarget: { kind: ELEMENT_KIND.block, id },
          onChange: () => this.changed(),
        }),
      this.dom,
    );
    this.focus = new InspectorFocus(body, this.document);
    this.subscribeToModel();
    this.refresh();
  }

  private subscribeToModel(): void {
    this.model.subscribe(() => {
      if (this.refreshQueued) {
        return;
      }

      // Coalesce model changes and let any synchronous render reach the newest snapshot first.
      this.refreshQueued = true;
      queueMicrotask(() => {
        this.refreshQueued = false;
        if (!this.disposed && this.renderedSnapshot !== this.model.snapshot) {
          this.refresh();
        }
      });
    }, this.lifetime.signal);
  }

  /** Reconciles the current target and retires all callbacks from earlier renders. */
  refresh(): void {
    if (this.disposed) {
      return;
    }

    const generation = ++this.generation;
    // Retire provider work before rebuilding the target and its retained controls.
    this.requests.retire();
    const { snapshot, resolved } = this.resolveRender();
    const focused = this.focus.capture();
    const scroll = this.body.scrollTop;
    this.blocks.begin();
    // Capture the current disclosure state before the old elements are removed.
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
    const elements = this.fields.renderFields(state);
    const fields = this.createFieldLayout(state, elements);
    this.appendFieldCard(state, fields, elements);
    this.appendTargetDetails(state);

    // Move nested inspectors into their new parents before retiring the old cards.
    this.blocks.reconcileChildren();
    this.fieldViews.commit(this.body, previousChildren);
    resizeMultilineControls(this.body);
    this.body.scrollTop = scroll;
    this.focus.restore(focused);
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
    const fields = this.dom.element(HTML_TAG.div, FIELD_CLASSES.fields);
    appendInspectorLayout(fields, {
      fields: resolved.fields,
      context,
      elements,
      tabs: this.tabs,
      foldouts: this.foldouts,
      metadataHints: this.options.metadataHints,
      commit: (field, value) => this.edits.commit(field, value, resolved, snapshot, generation, true),
    });

    return fields;
  }

  private appendFieldCard(state: InspectorRenderState, fields: HTMLElement, elements: ReadonlyMap<string, HTMLElement>): void {
    const { snapshot, resolved } = state;
    const card = this.dom.element(HTML_TAG.section, FIELD_CLASSES.card);
    if (resolved.target.kind !== ELEMENT_KIND.document) {
      const summary = this.dom.element(HTML_TAG.div, FIELD_CLASSES.identity);
      const type = this.dom.element(HTML_TAG.div);
      type.textContent = `Type: ${resolved.definition?.label ?? (resolved.entity as { type?: string }).type ?? ""}`;
      const identity =
        resolved.target.kind === ELEMENT_KIND.node
          ? snapshot.schema.nodes.find((node) => node.type === (resolved.entity as { type?: string }).type)?.appearance?.identity
          : undefined;
      const id = this.dom.element(HTML_TAG.div);
      id.textContent = `Id: ${identity ? displayValue(readInspectorPath(resolved.entity, identity).value) : resolved.target.id}`;
      summary.append(type, id);
      card.append(summary);

      if (identity) {
        // The summary already shows this value. Keep editable or broken fields visible for interaction and feedback.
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
    this.blocks.appendBlockSlots(resolved, snapshot);

    for (const action of resolved.definition?.actions ?? []) {
      if (!action.fieldId) {
        this.body.append(this.edits.actionButton(action, state, true));
      }
    }

    if (!resolved.fields.length) {
      const empty = this.dom.element(HTML_TAG.p);
      empty.textContent = "No editable fields.";
      this.body.append(empty);
    }

    if (resolved.fields.some((field) => readInspectorPath(resolved.entity, field.binding).error)) {
      const raw = this.dom.element(HTML_TAG.details, FIELD_CLASSES.authored);
      const summary = this.dom.element(HTML_TAG.summary);
      summary.textContent = "Authored data";
      const json = this.dom.element(HTML_TAG.pre, FIELD_CLASSES.raw);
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

    // Option requests are scoped to the inspected entity as well as the graph selection.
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
    const targetAttribute =
      resolved.target.kind === ELEMENT_KIND.document
        ? ELEMENT_KIND.document
        : `${resolved.target.kind}${TARGET_ID_SEPARATOR}${resolved.target.id}`;
    this.body.setAttribute(FIELD_ATTRIBUTES.target, targetAttribute);
    const heading = this.dom.element(HTML_TAG.h3);
    heading.textContent = resolved.label;
    this.body.append(heading);
    const status = this.dom.element(HTML_TAG.div, FIELD_CLASSES.status);
    status.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.status);
    status.setAttribute(ARIA_ATTRIBUTE.live, ARIA_LIVE.polite);
    status.hidden = true;
    this.status = status;
    this.body.append(status);
    appendFieldMessages(this.body, resolved.definition?.metadata, METADATA_NAMES.TypeInfoBox);
  }

  private appendUnknown(resolved: ResolvedTarget, previousChildren: readonly ChildNode[]): void {
    const text = this.dom.element(HTML_TAG.p);
    text.textContent = "Definition unavailable. Authored data is preserved.";
    const raw = this.dom.element(HTML_TAG.pre, FIELD_CLASSES.raw);
    raw.setAttribute(FIELD_ATTRIBUTES.raw, "");
    raw.textContent = JSON.stringify(resolved.entity, null, JSON_PREVIEW_INDENT);
    raw.tabIndex = TAB_INDEX.inOrder;
    this.body.append(text, raw);
    this.blocks.reconcileChildren();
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
    this.blocks.dispose();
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

  private current(snapshot: DocumentSnapshot, generation: number): boolean {
    if (this.disposed || generation !== this.generation) {
      return false;
    }

    // The model can advance while its queued refresh is still pending.
    const current = this.model.snapshot;
    return current.changeId === snapshot.changeId && equalJson(current.selection, snapshot.selection);
  }

  private changed(): void {
    const generation = this.generation;
    const root = this.body.getRootNode(),
      active = root instanceof this.document.defaultView!.ShadowRoot ? root.activeElement : this.document.activeElement;
    const ownedFocus = Boolean(active && this.body.contains(active));

    this.options.onChange();
    // The host can render synchronously from onChange. Refresh only if that did not already happen.
    if (!this.disposed && generation === this.generation) {
      this.refresh();
    }

    const next = root instanceof this.document.defaultView!.ShadowRoot ? root.activeElement : this.document.activeElement;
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
}
