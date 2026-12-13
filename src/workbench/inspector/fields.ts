import type { InspectorEdits } from "./edits.js";
import type { InspectorCallbacks } from "./callbacks.js";
import { ARIA_ATTRIBUTE, ARIA_ROLE, HTML_TAG } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES } from "../fields/dom-hooks.js";
import {
  METADATA_NAMES,
  OPTION_SOURCE_KIND,
  type FieldSchema,
  type OptionItem,
  type OptionSource,
} from "../../contracts/index.js";
import { FieldViewPool } from "../fields/field-view.js";
import { hasMetadata, resolveInspectorBinding } from "../fields/metadata.js";
import type { InspectorFieldState, InspectorSession } from "../../application/index.js";
import { appendControlSuffix, appendFieldHelp, decorateField } from "../fields/field-frame.js";
import { WAITING_FOR_VALUES, type InspectorRenderState, type InspectorControllerOptions } from "./types.js";
import { InspectorDom } from "./dom.js";
import { inspectorErrorMessage as errorMessage } from "./error.js";

/** Renders schema fields and retires option publications through the owner. */
export class InspectorFields {
  private readonly document: Document;

  /** Uses the mount's retained controls and inspector session. */
  constructor(
    private readonly body: HTMLElement,
    private readonly options: InspectorControllerOptions,
    private readonly session: InspectorSession,
    private readonly fieldViews: FieldViewPool,
    private readonly edits: InspectorEdits,
    private readonly callbacks: InspectorCallbacks,
    private readonly dom: InspectorDom,
  ) {
    this.document = body.ownerDocument;
  }

  private createField(info: InspectorFieldState, state: InspectorRenderState): HTMLElement | undefined {
    const { field, binding, enabled, groupDisabled, visible } = info;
    if (hasMetadata(field, METADATA_NAMES.HideInInspector)) {
      return undefined;
    }

    const wrapper = this.dom.element(HTML_TAG.div, FIELD_CLASSES.field);
    wrapper.setAttribute(FIELD_ATTRIBUTES.id, field.id);
    wrapper.setAttribute(FIELD_ATTRIBUTES.control, field.control);
    wrapper.hidden = !visible;
    decorateField(wrapper, field, this.options.metadataHints);
    this.appendFieldLabel(wrapper, field);
    const content = this.dom.element(HTML_TAG.div, FIELD_CLASSES.control);
    wrapper.append(content);
    const error = this.dom.element(HTML_TAG.div, FIELD_CLASSES.error);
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

    const render = this.renderFieldControl(content, info, state, visible && enabled && !groupDisabled, showError);
    // Reuse cached choices during a redraw to avoid temporarily disabling a ready control.
    const cachedItems =
      field.options?.kind === OPTION_SOURCE_KIND.operation && !binding.error
        ? this.session.peekOptions(field.id, state.captured)
        : undefined;
    render(cachedItems, field.options?.kind === OPTION_SOURCE_KIND.operation && cachedItems === undefined);
    appendFieldHelp(wrapper, field);
    this.appendFieldActions(wrapper, info, state);
    wrapper.append(error);
    if (field.options?.kind === OPTION_SOURCE_KIND.operation && !binding.error) {
      this.loadFieldOptions(wrapper, field, field.options, state, render, showError);
    }

    return wrapper;
  }

  private appendFieldLabel(wrapper: HTMLElement, field: FieldSchema): void {
    const label = this.dom.element(HTML_TAG.div, FIELD_CLASSES.label);
    label.textContent = field.label;
    label.hidden = hasMetadata(field, METADATA_NAMES.HideLabel);
    wrapper.append(label);
  }

  private renderFieldControl(
    content: HTMLElement,
    info: InspectorFieldState,
    state: InspectorRenderState,
    enabled: boolean,
    showError: (message: string) => void,
  ): (items?: readonly OptionItem[], unavailable?: boolean) => void {
    const { generation } = state;
    const { field, binding } = info;

    return (items?: readonly OptionItem[], unavailable = false): void => {
      if (!this.callbacks.rendering(generation)) {
        return;
      }

      const previous = [...content.childNodes];
      // Scope the retained control to the inspected entity because schemas reuse field IDs.
      const control = this.fieldViews.control(
        this.document,
        JSON.stringify([this.body.getAttribute(FIELD_ATTRIBUTES.target) ?? undefined, field.id]),
        {
          field,
          value: binding.value,
          items,
          enabled,
          unavailable,
          rawNumber: true,
          commit: (value) => this.edits.commit(field.id, value, state),
          error: showError,
        },
      );

      content.append(control);
      appendControlSuffix(content, field);
      // An options response can update a mounted field directly. The initial render mounts through the full layout.
      if (content.isConnected) {
        this.fieldViews.commit(content, previous);
      }
    };
  }

  private appendFieldActions(wrapper: HTMLElement, info: InspectorFieldState, state: InspectorRenderState): void {
    const { field, enabled, groupDisabled, resettable } = info;
    const actions = this.dom.element(HTML_TAG.div, FIELD_CLASSES.actions);
    if (resettable) {
      const reset = this.dom.button("Reset", () => this.edits.reset(field.id, state));
      reset.setAttribute(FIELD_ATTRIBUTES.reset, field.id);
      reset.setAttribute(ARIA_ATTRIBUTE.label, `Reset ${field.label}`);
      reset.disabled = !enabled || groupDisabled;
      actions.append(reset);
    }

    for (const action of state.resolved.definition?.actions ?? []) {
      if (action.fieldId === field.id) {
        actions.append(this.edits.actionButton(action, state));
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
    const { context } = state;
    const loading = this.dom.element(HTML_TAG.small);
    loading.textContent = "Loading options…";
    loading.setAttribute(FIELD_ATTRIBUTES.loading, field.id);
    wrapper.append(loading);
    const retry = this.createOptionsRetry(field, state);
    wrapper.append(retry);

    // A missing binding is a waiting state. The next render can start the request once the value exists.
    const request = resolveInspectorBinding(source.operation.request, context);
    if (!request.found) {
      loading.textContent = WAITING_FOR_VALUES;
      return;
    }

    void this.session.loadOptions(field.id, state.captured).then(
      (items) => {
        if (!this.callbacks.current(state)) {
          return;
        }

        loading.textContent = items.length ? "" : "No options available.";
        loading.hidden = items.length > 0;
        showError("");
        render(items);
      },
      (failure) => {
        if (!this.callbacks.current(state)) {
          return;
        }

        loading.hidden = true;
        showError(errorMessage(failure));
        retry.hidden = false;
        render([], true);
      },
    );
  }

  private createOptionsRetry(field: FieldSchema, state: InspectorRenderState): HTMLButtonElement {
    const retry = this.dom.button("Retry", () => {
      if (this.callbacks.current(state)) {
        this.session.refreshOptions();
        this.callbacks.refresh();
      }
    });
    retry.setAttribute(FIELD_ATTRIBUTES.retry, field.id);
    retry.setAttribute(ARIA_ATTRIBUTE.label, `Retry ${field.label}`);
    retry.hidden = true;
    return retry;
  }

  /** Builds visible field frames keyed by schema identity. */
  renderFields(state: InspectorRenderState): Map<string, HTMLElement> {
    const elements = new Map<string, HTMLElement>();
    for (const info of state.fields) {
      const wrapper = this.createField(info, state);
      if (wrapper) {
        elements.set(info.field.id, wrapper);
      }
    }

    return elements;
  }
}
