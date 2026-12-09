import { PanelFields } from "./view-fields.js";
import { PanelContent } from "./view-content.js";
import { PanelLayout } from "./view-layout.js";
import { PanelFocus } from "./view-focus.js";
import { HTML_TAG, ARIA_ATTRIBUTE, ARIA_ROLE } from "../ui/runtime-values.js";
import { FIELD_CLASSES } from "../fields/dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { type BindingContext } from "../bindings/evaluate.js";
import { PANEL_READ_TRIGGER, type CustomPanelSchema } from "../contracts/panels.js";
import { type RequestContext } from "../contracts/providers.js";
import { type DocumentModel } from "../editing/document-model.js";
import { resizeMultilineControls } from "../fields/controls.js";
import { FieldViewPool } from "../fields/field-view.js";
import { appendFieldMessages } from "../fields/field-frame.js";
import { hasMetadata } from "../fields/metadata.js";
import { InspectorOptions } from "../fields/options.js";
import { PANEL_ATTRIBUTES } from "./dom-hooks.js";
import { CustomPanelRuntime } from "./runtime.js";
import { PANEL_OPERATION_STATUS, type CustomPanelSnapshot, type PanelOperationStatus } from "./types.js";
import { type CustomPanelControllerOptions } from "./view-types.js";
import { PanelDom } from "./view-dom.js";
import { type PanelRenderCallbacks } from "./view-callbacks.js";

/** Composes retained panel fields, lists, and explicit schema layout. */
export class PanelView {
  private readonly fields: PanelFields;
  private readonly content: PanelContent;
  private readonly layout: PanelLayout;
  private readonly focus: PanelFocus;

  /** Constructs the panel view components before the first runtime publication. */
  constructor(
    private readonly body: HTMLElement,
    model: DocumentModel,
    options: CustomPanelControllerOptions,
    runtime: CustomPanelRuntime,
    loader: InspectorOptions,
    private readonly fieldViews: FieldViewPool,
    private readonly definition: () => CustomPanelSchema,
    visible: () => boolean,
    callbacks: PanelRenderCallbacks,
    private readonly dom: PanelDom,
  ) {
    this.fields = new PanelFields(body, model, options, runtime, loader, fieldViews, definition, visible, callbacks, dom);
    this.content = new PanelContent(runtime, visible, callbacks, dom);
    this.layout = new PanelLayout(body, options, definition, callbacks, dom);
    this.focus = new PanelFocus(body, body.ownerDocument);
  }

  /** Reconciles retained controls while preserving focus and scrolling. */
  render(snapshot: CustomPanelSnapshot, context: BindingContext, requestContext: RequestContext, generation: number): void {
    const focus = this.focus.capture();
    const scroll = this.body.scrollTop;
    this.layout.capture();
    const previousChildren = [...this.body.childNodes];
    // Reconcile retained controls only after the new layout has established their parents.
    this.fieldViews.begin();
    appendFieldMessages(this.body, this.definition().metadata, METADATA_NAMES.TypeInfoBox);
    if (snapshot.error) {
      this.appendError(this.body, snapshot.error);
    }
    this.renderPanelContent(snapshot, context, requestContext, generation);
    this.fieldViews.commit(this.body, previousChildren);
    resizeMultilineControls(this.body);
    this.body.scrollTop = scroll;
    this.focus.restore(focus);
  }

  /** Retires retained controls and their instance-owned layout state. */
  dispose(): void {
    this.layout.dispose();
    this.fieldViews.dispose();
  }

  private renderPanelContent(
    snapshot: CustomPanelSnapshot,
    context: BindingContext,
    requestContext: RequestContext,
    generation: number,
  ): void {
    const reads = new Map(
      this.definition().reads.map((read) => [
        read.id,
        this.content.read(read.id, read.refresh.includes(PANEL_READ_TRIGGER.manual), this.status(snapshot.reads, read.id)),
      ]),
    );
    const fields = new Map<string, HTMLElement>();
    const actions = new Map<string, HTMLElement>();
    const { actions: explicitActions, reads: explicitReads } = this.layout.explicitLayoutItems();
    // Reads omitted from the explicit layout keep their status and any applicable controls.
    for (const [id, read] of reads) {
      if (!explicitReads.has(id)) {
        this.body.append(read);
      }
    }

    for (const action of this.definition().actions) {
      actions.set(action.id, this.content.actionButton(action, this.status(snapshot.actions, action.id), generation));
    }

    this.renderFields(fields, actions, explicitActions, snapshot, context, requestContext, generation);
    const lists = new Map(this.definition().lists.map((list) => [list.id, this.content.list(list, snapshot, generation)]));
    this.layout.renderPanelLayout(snapshot, context, generation, fields, lists, actions, reads);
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
    for (const field of this.definition().fields) {
      if (hasMetadata(field, METADATA_NAMES.HideInInspector)) {
        continue;
      }

      const frame = this.fields.field(field, snapshot, context, requestContext, generation);
      for (const action of this.definition().actions) {
        if (action.fieldId === field.id && !explicitActions.has(action.id)) {
          frame.querySelector(`.${FIELD_CLASSES.actions}`)!.append(actions.get(action.id)!);
        }
      }

      fields.set(field.id, frame);
    }
  }

  private status(statuses: Readonly<Record<string, PanelOperationStatus>>, id: string): PanelOperationStatus {
    return Object.hasOwn(statuses, id) ? statuses[id]! : { status: PANEL_OPERATION_STATUS.idle };
  }

  private appendError(parent: HTMLElement, message: string): void {
    const error = this.dom.element(HTML_TAG.div, FIELD_CLASSES.error);
    error.setAttribute(PANEL_ATTRIBUTES.error, "");
    error.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.alert);
    error.textContent = message;
    parent.append(error);
  }
}
