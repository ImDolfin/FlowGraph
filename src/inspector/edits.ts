import type { InspectorCallbacks } from "./callbacks.js";
import { ARIA_ATTRIBUTE, DOM_BOOLEAN } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES, FIELD_SELECTORS } from "../fields/dom-hooks.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { type FieldSchema } from "../contracts/fields.js";
import { type JsonValue } from "../contracts/json.js";
import { type PanelAction } from "../contracts/panels.js";
import { DIAGNOSTIC_SEVERITY, type ActionResult } from "../contracts/providers.js";
import { cloneJson } from "../contracts/serialization.js";
import { equalJson } from "../bindings/json-path.js";
import { type BindingContext } from "../bindings/evaluate.js";
import { type DocumentModel } from "../editing/document-model.js";
import { EDIT_OUTCOME_KIND, type DocumentSnapshot } from "../editing/types.js";
import { EditorServices } from "../services/editor-services.js";
import { RequestScope } from "../services/request-scope.js";
import {
  displayValue,
  hasMetadata,
  isFieldEnabled,
  isFieldVisible,
  matchesInspectorCondition,
  readInspectorPath,
  resolveInspectorBinding,
} from "../fields/metadata.js";
import {
  WAITING_FOR_VALUES,
  EDIT_REJECTED,
  type ResolvedTarget,
  type InspectorRenderState,
  type InspectorControllerOptions,
} from "./types.js";
import { InspectorDom } from "./dom.js";
import { inspectorErrorMessage as errorMessage } from "./error.js";

/** Applies field and action results through model policy and the active render. */
export class InspectorEdits {
  /** Uses the mount's request scope and captured render callbacks. */
  constructor(
    private readonly body: HTMLElement,
    private readonly model: DocumentModel,
    private readonly options: InspectorControllerOptions,
    private readonly services: EditorServices,
    private readonly requests: RequestScope<DocumentSnapshot>,
    private readonly callbacks: InspectorCallbacks,
    private readonly dom: InspectorDom,
  ) {}

  /** Commits a field and its direct dependent resets as one model edit. */
  commit(
    field: FieldSchema,
    value: JsonValue,
    target: ResolvedTarget,
    snapshot: DocumentSnapshot,
    generation: number,
    groupHeader = false,
  ): void {
    if (!this.callbacks.current(snapshot, generation) || !this.editable(field, target, snapshot, groupHeader)) {
      return;
    }

    if (equalJson(readInspectorPath(target.entity, field.binding).value, value)) {
      return;
    }

    try {
      // Keep the edit and its dependent resets together in one undo step.
      const outcome = this.model.transact(`Edit ${field.label}`, (draft) => {
        draft.set(target.target, field.binding, value);
        for (const dependent of target.fields) {
          if (dependent.id !== field.id && dependent.dependsOn?.includes(field.id)) {
            draft.resetField(target.target, dependent.id);
          }
        }
      });

      if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
        this.callbacks.message(outcome.diagnostics.map((item) => item.message).join("\n") || EDIT_REJECTED, true);
        return;
      }

      this.callbacks.changed();
    } catch (failure) {
      this.callbacks.message(errorMessage(failure), true);
    }
  }

  /** Restores the declared default through the current model transaction. */
  reset(field: FieldSchema, target: ResolvedTarget, snapshot: DocumentSnapshot, generation: number): void {
    if (!this.callbacks.current(snapshot, generation) || !this.editable(field, target, snapshot)) {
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
        this.callbacks.message(outcome.diagnostics.map((item) => item.message).join("\n") || "Reset rejected.", true);
      } else {
        this.callbacks.changed();
      }
    } catch (failure) {
      this.callbacks.message(errorMessage(failure), true);
    }
  }

  private editable(field: FieldSchema, target: ResolvedTarget, snapshot: DocumentSnapshot, groupHeader = false): boolean {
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

  /** Creates an explicit action control for the captured render. */
  actionButton(action: PanelAction, state: InspectorRenderState, fieldEnabled: boolean): HTMLButtonElement {
    const { context, snapshot, generation } = state;
    const request = resolveInspectorBinding(action.operation.request, context);
    const declared = snapshot.schema.operations.some((operation) => operation.id === action.operation.operationId);
    const enabled =
      fieldEnabled &&
      declared &&
      request.found &&
      matchesInspectorCondition(action.enabledWhen, context) &&
      this.services.canRunAction;
    const button = this.dom.button(action.label, () => {
      if (!enabled || !this.callbacks.current(snapshot, generation)) {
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
    const pending = this.requests.capture(snapshot, (captured) => this.callbacks.current(captured, generation));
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
        // Providers may ignore cancellation, so publication also checks the captured render.
        if (pending.current()) {
          this.publishActionResult(action, result);
        }
      } catch (failure) {
        if (pending.current()) {
          this.callbacks.message(errorMessage(failure), true);
        }
      } finally {
        pending.retire();
        if (this.callbacks.current(snapshot, generation)) {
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
        this.callbacks.message(outcome.diagnostics.map((item) => item.message).join("\n") || "Action edit rejected.", true);
        return;
      }

      this.callbacks.changed();
    }

    if (result.diagnostics?.length) {
      this.callbacks.message(
        result.diagnostics.map((item) => item.message).join("\n"),
        result.diagnostics.some((item) => item.severity === DIAGNOSTIC_SEVERITY.error),
      );
    } else {
      this.callbacks.message(displayValue(display), false);
    }
  }
}
