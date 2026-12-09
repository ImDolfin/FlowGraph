import { HTML_TAG, HTML_TAG_NAME } from "../ui/runtime-values.js";
import { supportsTextSelection } from "../ui/dom.js";
import { FIELD_SELECTORS } from "../fields/dom-hooks.js";
import { PANEL_ATTRIBUTES } from "./dom-hooks.js";
import { PANEL_LAYOUT_GROUP_SELECTOR, type FocusSnapshot } from "./view-types.js";

/** Captures and restores panel field, action, list, and disclosure focus. */
export class PanelFocus {
  /** Uses the content region and its document realm. */
  constructor(
    private readonly body: HTMLElement,
    private readonly document: Document,
  ) {}

  /** Captures the focused panel control and its text selection. */
  capture(): FocusSnapshot | null {
    // Read the active element inside the shadow root when the editor is mounted in one.
    const root = this.body.getRootNode(),
      active = root instanceof this.document.defaultView!.ShadowRoot ? root.activeElement : this.document.activeElement;
    if (!active || !this.body.contains(active)) {
      return null;
    }

    const field = active.closest<HTMLElement>(`[${PANEL_ATTRIBUTES.field}]`),
      action = active.closest<HTMLElement>(`[${PANEL_ATTRIBUTES.action}]`),
      list = active.closest<HTMLElement>(`[${PANEL_ATTRIBUTES.list}]`),
      row = active.closest<HTMLElement>(`[${PANEL_ATTRIBUTES.rowKey}]`);
    const layoutGroup =
      active.tagName === HTML_TAG_NAME.summary ? active.parentElement?.getAttribute(PANEL_ATTRIBUTES.layoutGroup) : null;
    const input = active as HTMLInputElement;

    return {
      layoutGroup: layoutGroup ?? undefined,
      field: field?.getAttribute(PANEL_ATTRIBUTES.field) ?? undefined,
      action: action?.getAttribute(PANEL_ATTRIBUTES.action) ?? undefined,
      list: list?.getAttribute(PANEL_ATTRIBUTES.list) ?? undefined,
      row: row?.getAttribute(PANEL_ATTRIBUTES.rowKey) ?? undefined,
      index: field ? [...field.querySelectorAll(FIELD_SELECTORS.focusableControl)].indexOf(active) : 0,
      start: input.selectionStart ?? null,
      end: input.selectionEnd ?? null,
    };
  }

  /** Restores an available field, action, list row, or disclosure control. */
  restore(focus: FocusSnapshot | null): void {
    if (!focus) {
      return;
    }

    let target: HTMLElement | undefined;
    if (focus.layoutGroup) {
      target =
        [...this.body.querySelectorAll<HTMLElement>(PANEL_LAYOUT_GROUP_SELECTOR)]
          .find((group) => group.getAttribute(PANEL_ATTRIBUTES.layoutGroup) === focus.layoutGroup)
          ?.querySelector<HTMLElement>(HTML_TAG.summary) ?? undefined;
    } else if (focus.field) {
      target = [...this.body.querySelectorAll<HTMLElement>(`[${PANEL_ATTRIBUTES.field}]`)]
        .find((field) => field.getAttribute(PANEL_ATTRIBUTES.field) === focus.field)
        ?.querySelectorAll<HTMLElement>(FIELD_SELECTORS.focusableControl)[focus.index];
    } else if (focus.action) {
      target = [...this.body.querySelectorAll<HTMLElement>(`[${PANEL_ATTRIBUTES.action}]`)].find(
        (action) => action.getAttribute(PANEL_ATTRIBUTES.action) === focus.action,
      );
    } else if (focus.list && focus.row) {
      const list = [...this.body.querySelectorAll<HTMLElement>(`[${PANEL_ATTRIBUTES.list}]`)].find(
        (list) => list.getAttribute(PANEL_ATTRIBUTES.list) === focus.list,
      );
      target =
        [...(list?.querySelectorAll<HTMLElement>(`[${PANEL_ATTRIBUTES.rowKey}]`) ?? [])]
          .find((row) => row.getAttribute(PANEL_ATTRIBUTES.rowKey) === focus.row)
          ?.querySelector<HTMLInputElement>(HTML_TAG.input) ?? undefined;
    }

    if (!target || (target as HTMLInputElement).disabled || target.closest("[hidden],[inert]")) {
      return;
    }

    target.focus({ preventScroll: true });
    const input = target as HTMLInputElement;
    if (focus.start !== null && focus.end !== null && supportsTextSelection(input)) {
      input.setSelectionRange(focus.start, focus.end);
    }
  }
}
