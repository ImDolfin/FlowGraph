import {
  EDIT_OUTCOME_KIND,
  INSPECTOR_ACTION_AVAILABILITY as AVAILABILITY,
  type EditOutcome,
  type InspectorActionAvailability,
  type InspectorActionResult,
  type InspectorSession,
} from "../../application/index.js";
import { DIAGNOSTIC_SEVERITY, type JsonValue, type PanelAction } from "../../contracts/index.js";
import { equalJson } from "../../model/index.js";
import { ARIA_ATTRIBUTE, DOM_BOOLEAN } from "../ui/runtime-values.js";
import { FIELD_ATTRIBUTES } from "../fields/dom-hooks.js";
import { displayValue } from "../fields/metadata.js";
import type { InspectorCallbacks } from "./callbacks.js";
import { InspectorDom } from "./dom.js";
import { inspectorErrorMessage as errorMessage } from "./error.js";
import { EDIT_REJECTED, WAITING_FOR_VALUES, type InspectorRenderState } from "./types.js";

/** Binds edit and action controls to the shared inspector session. */
export class InspectorEdits {
  private readonly actionButtons = new Map<
    string,
    {
      readonly button: HTMLButtonElement;
      readonly state: InspectorRenderState;
    }
  >();

  /** Uses one session and its owning view callbacks. */
  constructor(
    private readonly session: InspectorSession,
    private readonly callbacks: InspectorCallbacks,
    private readonly dom: InspectorDom,
  ) {}

  /** Releases action controls from the previous render or disposed view. */
  clearActionButtons(): void {
    this.actionButtons.clear();
  }

  /**
   * Commits a field or toggle header.
   * @param id Declared field ID.
   * @param value Proposed authored value.
   * @param state Captured inspector render and document context.
   * @param toggleGroupId Group whose eligible toggle header initiated the edit.
   * @returns True for an accepted or unchanged value, false for a rejected or stale edit.
   */
  commit(id: string, value: JsonValue, state: InspectorRenderState, toggleGroupId?: string): boolean {
    return this.edit(state, EDIT_REJECTED, () => this.session.commit(id, value, state.captured, toggleGroupId));
  }

  /** Restores the selected field using its schema-defined reset rule. */
  reset(id: string, state: InspectorRenderState): void {
    this.edit(state, "Reset rejected.", () => this.session.reset(id, state.captured));
  }

  private edit(state: InspectorRenderState, rejected: string, apply: () => EditOutcome | undefined): boolean {
    if (!this.callbacks.current(state)) {
      return false;
    }

    let handled = false;
    try {
      const outcome = apply();
      if (outcome?.kind === EDIT_OUTCOME_KIND.rejected) {
        this.callbacks.message(outcome.diagnostics.map((item) => item.message).join("\n") || rejected, true);
        return false;
      }

      handled = true;
      if (outcome) {
        this.callbacks.changed();
      }
    } catch (failure) {
      this.callbacks.message(errorMessage(failure), true);
    }

    return handled;
  }

  /** Creates an action control and displays its availability or current result. */
  actionButton(action: PanelAction, state: InspectorRenderState): HTMLButtonElement {
    const availability = this.session.actionAvailability(action.id, state.captured);
    const button = this.dom.button(action.label, () => {
      if (!button.disabled && this.callbacks.current(state)) {
        void this.runAction(button, action.id, state);
      }
    });

    button.setAttribute(FIELD_ATTRIBUTES.action, action.id);
    this.actionButtons.set(action.id, { button, state });
    updateActionButton(button, availability);
    if (availability === AVAILABILITY.undeclared) {
      button.title = "Operation unavailable in this schema.";
    } else if (availability === AVAILABILITY.waiting) {
      button.title = WAITING_FOR_VALUES;
    } else if (availability === AVAILABILITY.noProvider) {
      button.title = "No action provider available.";
    }

    return button;
  }

  private async runAction(button: HTMLButtonElement, id: string, state: InspectorRenderState): Promise<void> {
    updateActionButton(button, AVAILABILITY.pending);
    try {
      const outcome = await this.session.runAction(id, state.captured);
      if (outcome && this.canDisplayAction(state, outcome)) {
        this.publishAction(outcome);
      }
    } catch (failure) {
      if (this.session.isCurrent(state.captured)) {
        this.callbacks.message(errorMessage(failure), true);
      }
    } finally {
      // Same-context redraws replace controls while their requests remain active.
      const mounted = this.actionButtons.get(id);
      if (this.session.isCurrent(state.captured) && mounted && this.callbacks.current(mounted.state)) {
        updateActionButton(mounted.button, this.session.actionAvailability(id, mounted.state.captured));
      }
    }
  }

  private canDisplayAction(state: InspectorRenderState, { edit }: InspectorActionResult): boolean {
    if (edit?.kind !== EDIT_OUTCOME_KIND.accepted) {
      return this.session.isCurrent(state.captured);
    }

    // The applied document can trigger a model render before this promise settles.
    const current = this.session.capture();
    return (
      this.session.isCurrent(current) &&
      current.snapshot.changeId === edit.changeId &&
      equalJson(current.resolved.target, state.resolved.target) &&
      equalJson(current.snapshot.selection, state.snapshot.selection)
    );
  }

  private publishAction({ result, edit }: InspectorActionResult): void {
    if (edit?.kind === EDIT_OUTCOME_KIND.rejected) {
      this.callbacks.message(edit.diagnostics.map((item) => item.message).join("\n") || "Action edit rejected.", true);
      return;
    }

    if (edit) {
      this.callbacks.changed();
    }

    if (result.diagnostics?.length) {
      this.callbacks.message(
        result.diagnostics.map((item) => item.message).join("\n"),
        result.diagnostics.some((item) => item.severity === DIAGNOSTIC_SEVERITY.error),
      );
    } else {
      this.callbacks.message(displayValue(result.value), false);
    }
  }
}

function updateActionButton(button: HTMLButtonElement, availability: InspectorActionAvailability): void {
  button.disabled = availability !== AVAILABILITY.ready;
  if (availability === AVAILABILITY.pending) {
    button.setAttribute(ARIA_ATTRIBUTE.busy, DOM_BOOLEAN.true);
  } else {
    button.removeAttribute(ARIA_ATTRIBUTE.busy);
  }
}
