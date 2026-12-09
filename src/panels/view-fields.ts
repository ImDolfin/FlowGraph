import { HTML_TAG, ARIA_ATTRIBUTE, ARIA_ROLE } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES } from "../fields/dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { type BindingContext } from "../bindings/evaluate.js";
import { FIELD_PROPERTY, OPTION_SOURCE_KIND, type FieldSchema, type OptionItem } from "../contracts/fields.js";
import { type JsonValue } from "../contracts/json.js";
import { PANEL_STATE_FIELD, type CustomPanelSchema } from "../contracts/panels.js";
import { type RequestContext } from "../contracts/providers.js";
import { type DocumentModel } from "../editing/document-model.js";
import { resizeMultilineControls } from "../fields/controls.js";
import { FieldViewPool } from "../fields/field-view.js";
import { appendControlSuffix, appendFieldHelp, decorateField } from "../fields/field-frame.js";
import { hasMetadata, isFieldVisible, readInspectorPath, resolveInspectorBinding } from "../fields/metadata.js";
import { InspectorOptions } from "../fields/options.js";
import { PANEL_ATTRIBUTES } from "./dom-hooks.js";
import { CustomPanelRuntime } from "./runtime.js";
import { type CustomPanelSnapshot } from "./types.js";
import { OPTIONS_WAITING_LABEL, RETRY_LABEL, type CustomPanelControllerOptions } from "./view-types.js";
import { PanelDom } from "./view-dom.js";
import { type PanelRenderCallbacks } from "./view-callbacks.js";
import { panelErrorMessage as errorMessage } from "./view-error.js";

/** Renders local panel fields and generation-scoped option results. */
export class PanelFields {
  private readonly document: Document;

  /** Uses retained controls and the runtime that owns editable panel inputs. */
  constructor(
    body: HTMLElement,
    private readonly model: DocumentModel,
    private readonly options: CustomPanelControllerOptions,
    private readonly runtime: CustomPanelRuntime,
    private readonly loader: InspectorOptions,
    private readonly fieldViews: FieldViewPool,
    private readonly definition: () => CustomPanelSchema,
    private readonly visible: () => boolean,
    private readonly callbacks: PanelRenderCallbacks,
    private readonly dom: PanelDom,
  ) {
    this.document = body.ownerDocument;
  }

  /** Creates one field frame from detached panel state. */
  field(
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
    const label = this.dom.element(HTML_TAG.div, FIELD_CLASSES.label);
    label.textContent = field.label;
    label.hidden = hasMetadata(field, METADATA_NAMES.HideLabel);
    frame.append(label);
    const content = this.dom.element(HTML_TAG.div, FIELD_CLASSES.control);
    frame.append(content);
    const { error, showError } = this.createFieldError(field, generation);
    if (binding.error) {
      showError(`Field unavailable: ${binding.error} Panel data is preserved.`);
    }

    const renderControl: (items?: readonly OptionItem[], unavailable?: boolean) => void = (items, unavailable = false) =>
      this.renderFieldControl(content, field, value, generation, showError, items, unavailable);
    // Reuse accepted options while rebuilding the panel so a ready control stays available.
    const cachedItems =
      field.options?.kind === OPTION_SOURCE_KIND.operation && !binding.error
        ? this.loader.peek(field.options, this.model.schema, context, requestContext)
        : undefined;
    renderControl(cachedItems, field.options?.kind === OPTION_SOURCE_KIND.operation && cachedItems === undefined);
    appendFieldHelp(frame, field);
    const fieldActions = this.fieldActions(field, value, generation, frame);
    frame.append(fieldActions, error);
    if (field.options?.kind === OPTION_SOURCE_KIND.operation && !binding.error) {
      this.appendFieldOptions(frame, field, field.options, context, requestContext, generation, renderControl, showError);
    }

    return frame;
  }

  private fieldFrame(field: FieldSchema, snapshot: CustomPanelSnapshot, context: BindingContext): HTMLElement {
    const frame = this.dom.element(HTML_TAG.div, FIELD_CLASSES.field);
    frame.setAttribute(PANEL_ATTRIBUTES.field, field.id);
    frame.setAttribute(FIELD_ATTRIBUTES.id, field.id);
    frame.hidden = !isFieldVisible(field, this.definition().fields, context, snapshot.state, this.options.metadataHints);

    return frame;
  }

  private createFieldError(field: FieldSchema, generation: number) {
    const error = this.dom.element(HTML_TAG.div, FIELD_CLASSES.error);
    error.setAttribute(PANEL_ATTRIBUTES.error, field.id);
    error.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.alert);
    error.hidden = true;
    const showError = (message: string): void => {
      if (this.callbacks.current(generation)) {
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
    if (!this.callbacks.current(generation)) {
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
        commit: (value) => this.callbacks.edit(field.id, value, generation),
        error: showError,
      }),
    );
    appendControlSuffix(content, field);
    // Options can arrive after this field is mounted. Commit the new control without rebuilding the panel.
    if (content.isConnected) {
      this.fieldViews.commit(content, previous);
    }

    resizeMultilineControls(content);
  }

  private fieldActions(field: FieldSchema, value: JsonValue | undefined, generation: number, frame: HTMLElement): HTMLElement {
    const fieldActions = this.dom.element(HTML_TAG.div, FIELD_CLASSES.actions);
    if (
      field.showReset !== false &&
      field.binding[0] === PANEL_STATE_FIELD.values &&
      (Object.hasOwn(field, FIELD_PROPERTY.defaultValue) || value !== undefined)
    ) {
      const reset = this.dom.button(`Reset ${field.label}`, () => {
        if (
          !this.callbacks.current(generation) ||
          reset.disabled ||
          frame.getAttribute(FIELD_ATTRIBUTES.groupDisabled) === "true"
        ) {
          return;
        }

        this.runtime.resetField(field.id);
      });
      reset.textContent = "Reset";
      reset.setAttribute(PANEL_ATTRIBUTES.reset, field.id);
      reset.disabled = !this.runtime.fieldEditable(field.id);
      fieldActions.append(reset);
    }

    return fieldActions;
  }

  private appendFieldOptions(
    frame: HTMLElement,
    field: FieldSchema,
    source: Extract<NonNullable<FieldSchema["options"]>, { kind: typeof OPTION_SOURCE_KIND.operation }>,
    context: BindingContext,
    requestContext: RequestContext,
    generation: number,
    renderControl: (items?: readonly OptionItem[], unavailable?: boolean) => void,
    showError: (message: string) => void,
  ): void {
    const loading = this.dom.element(HTML_TAG.small);
    loading.setAttribute(PANEL_ATTRIBUTES.options, field.id);
    frame.append(loading);
    const retry = this.dom.button(`Retry ${field.label} options`, () => {
      if (!this.callbacks.current(generation)) {
        return;
      }

      this.loader.refresh();
      this.callbacks.render();
    });
    retry.textContent = RETRY_LABEL;
    retry.setAttribute(PANEL_ATTRIBUTES.optionRetry, field.id);
    retry.hidden = true;
    frame.append(retry);
    const request = resolveInspectorBinding(source.operation.request, context);
    if (!this.visible()) {
      loading.textContent = "Options paused while panel is hidden.";
    } else if (!request.found) {
      loading.textContent = OPTIONS_WAITING_LABEL;
    } else {
      loading.textContent = "Loading options...";
      this.loadFieldOptions(source, context, requestContext, generation, loading, retry, renderControl, showError);
    }
  }

  private loadFieldOptions(
    source: Extract<NonNullable<FieldSchema["options"]>, { kind: typeof OPTION_SOURCE_KIND.operation }>,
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
        if (!this.callbacks.current(generation, requestContext)) {
          return;
        }

        loading.textContent = items.length ? "" : "No options available.";
        loading.hidden = items.length > 0;
        showError("");
        renderControl(items);
      },
      (failure) => {
        if (!this.callbacks.current(generation, requestContext)) {
          return;
        }

        loading.hidden = true;
        showError(errorMessage(failure));
        retry.hidden = false;
        renderControl([], true);
      },
    );
  }
}
