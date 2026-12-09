import { FIELD_ATTRIBUTES, FIELD_SELECTORS } from "../fields/dom-hooks.js";
import { supportsTextSelection } from "../ui/dom.js";

/** Captures and restores field focus across retained-control reconciliation. */
export class InspectorFocus {
  /** Uses the mounted field region and its document realm. */
  constructor(
    private readonly body: HTMLElement,
    private readonly document: Document,
  ) {}

  /** Captures the focused field and its text selection. */
  capture(): {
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

  /** Restores focus when the captured field remains available. */
  restore(focus: ReturnType<InspectorFocus["capture"]>): void {
    if (!focus?.field) {
      return;
    }

    // Nested block inspectors can reuse the same field ID. Match its owner before restoring focus.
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
    if (focus.start !== null && focus.end !== null && supportsTextSelection(input)) {
      input.setSelectionRange(focus.start, focus.end);
    }
  }
}
