import { HTML_TAG, ARIA_ATTRIBUTE, ARIA_ROLE, INPUT_TYPE, DOM_EVENT } from "../ui/runtime-values.js";
import { FIELD_CLASSES } from "../fields/dom-hooks.js";
import { type PanelAction, type PanelList } from "../../contracts/index.js";
import { displayValue } from "../fields/metadata.js";
import { PANEL_ATTRIBUTES, PANEL_CLASSES } from "./dom-hooks.js";
import {
  PANEL_OPERATION_STATUS,
  type CustomPanelRuntime,
  type CustomPanelSnapshot,
  type PanelOperationStatus,
  type PanelRow,
} from "../../application/index.js";
import { OPTIONS_WAITING_LABEL, RETRY_LABEL } from "./view-types.js";
import { PanelDom } from "./view-dom.js";
import { type PanelRenderCallbacks } from "./view-callbacks.js";

/** Renders list selection and explicit read or action feedback. */
export class PanelContent {
  /** Uses the runtime for explicit operations and stable row identities. */
  constructor(
    private readonly runtime: CustomPanelRuntime,
    private readonly visible: () => boolean,
    private readonly callbacks: PanelRenderCallbacks,
    private readonly dom: PanelDom,
  ) {}

  /** Renders typed rows and their current local selection. */
  list(list: PanelList, snapshot: CustomPanelSnapshot, generation: number): HTMLElement {
    const section = this.dom.element(HTML_TAG.section, PANEL_CLASSES.list);
    section.setAttribute(PANEL_ATTRIBUTES.list, list.id);
    section.setAttribute(ARIA_ATTRIBUTE.label, list.label);
    const heading = this.dom.element(HTML_TAG.h3);
    heading.textContent = list.label;
    section.append(heading);
    const rows = this.runtime.listRows(list.id),
      selected = Object.hasOwn(snapshot.state.selection, list.id) ? snapshot.state.selection[list.id]! : [];
    if (!rows.length) {
      const empty = this.dom.element(HTML_TAG.p, PANEL_CLASSES.empty);
      empty.textContent = "No items.";
      section.append(empty);
      return section;
    }

    const table = this.dom.element(HTML_TAG.table),
      head = this.dom.element(HTML_TAG.thead),
      headings = this.dom.element(HTML_TAG.tr);
    if (list.selectable !== false) {
      const selectHeading = this.dom.element(HTML_TAG.th);
      selectHeading.scope = "col";
      selectHeading.textContent = "Select";
      headings.append(selectHeading);
    }

    for (const column of list.columns) {
      const cell = this.dom.element(HTML_TAG.th);
      cell.scope = "col";
      cell.textContent = column.label;
      headings.append(cell);
    }

    head.append(headings);
    table.append(head);
    const body = this.dom.element(HTML_TAG.tbody);
    for (const row of rows) {
      body.append(this.listRow(list, row, selected, generation));
    }

    table.append(body);
    const scroller = this.dom.element(HTML_TAG.div, PANEL_CLASSES.table);
    scroller.append(table);
    section.append(scroller);

    return section;
  }

  private listRow(
    list: PanelList,
    row: PanelRow,
    selected: readonly (string | number)[],
    generation: number,
  ): HTMLTableRowElement {
    const tr = this.dom.element(HTML_TAG.tr);
    // Encode the key with its type so numeric and string keys remain distinct during focus restoration.
    tr.setAttribute(PANEL_ATTRIBUTES.rowKey, JSON.stringify(row.key));
    if (list.selectable !== false) {
      const choice = this.dom.element(HTML_TAG.input);
      choice.type = INPUT_TYPE.checkbox;
      choice.checked = selected.some((key) => key === row.key);
      choice.disabled = !this.visible();
      choice.setAttribute(ARIA_ATTRIBUTE.label, `Select ${typeof row.key}: ${String(row.key)}`);
      choice.addEventListener(DOM_EVENT.change, () => {
        if (!this.callbacks.current(generation) || choice.disabled) {
          return;
        }

        // Read the latest selection before changing this row so other selected rows are preserved.
        const keys = Object.hasOwn(this.runtime.snapshot.state.selection, list.id)
          ? this.runtime.snapshot.state.selection[list.id]!
          : [];
        this.runtime.selectRows(list.id, choice.checked ? [...keys, row.key] : keys.filter((key) => key !== row.key));
      });
      const select = this.dom.element(HTML_TAG.td);
      select.append(choice);
      tr.append(select);
    }

    for (const value of row.values) {
      const cell = this.dom.element(HTML_TAG.td);
      cell.textContent = displayValue(value);
      tr.append(cell);
    }

    return tr;
  }

  /** Renders read status and explicit retry or refresh controls. */
  read(id: string, manual: boolean, status: PanelOperationStatus): HTMLElement {
    const section = this.dom.element(HTML_TAG.div, PANEL_CLASSES.read);
    section.setAttribute(PANEL_ATTRIBUTES.read, id);
    section.setAttribute(PANEL_ATTRIBUTES.status, status.status);
    const message = this.dom.element(HTML_TAG.div);
    const role = status.status === PANEL_OPERATION_STATUS.error ? ARIA_ROLE.alert : ARIA_ROLE.status;
    message.setAttribute(ARIA_ATTRIBUTE.role, role);
    message.textContent =
      status.message ||
      (
        {
          [PANEL_OPERATION_STATUS.idle]: "Not loaded.",
          [PANEL_OPERATION_STATUS.waiting]: OPTIONS_WAITING_LABEL,
          [PANEL_OPERATION_STATUS.loading]: "Loading...",
          [PANEL_OPERATION_STATUS.empty]: "No results.",
          [PANEL_OPERATION_STATUS.success]: "Loaded.",
          [PANEL_OPERATION_STATUS.error]: "Read failed.",
          [PANEL_OPERATION_STATUS.unavailable]: "Read unavailable.",
        } as const
      )[status.status];
    section.append(message);
    if (status.status === PANEL_OPERATION_STATUS.error) {
      const retry = this.dom.button(`Retry ${id}`, () => this.runtime.refreshRead(id));
      retry.textContent = RETRY_LABEL;
      retry.setAttribute(PANEL_ATTRIBUTES.retry, id);
      retry.disabled = !this.visible();
      section.append(retry);
    } else if (manual) {
      const refresh = this.dom.button(`Refresh ${id}`, () => this.runtime.refreshRead(id));
      refresh.textContent = "Refresh";
      refresh.setAttribute(PANEL_ATTRIBUTES.refresh, id);
      refresh.disabled = !this.visible() || status.status === PANEL_OPERATION_STATUS.unavailable;
      section.append(refresh);
    }

    return section;
  }

  /** Renders an explicit action and its current operation feedback. */
  actionButton(action: PanelAction, status: PanelOperationStatus, generation: number): HTMLElement {
    const frame = this.dom.element(HTML_TAG.div, PANEL_CLASSES.action);
    const button = this.dom.button(action.label, () => {
      if (this.callbacks.current(generation) && !button.disabled) {
        void this.runtime.runAction(action.id);
      }
    });
    button.setAttribute(PANEL_ATTRIBUTES.action, action.id);
    button.disabled = !this.runtime.actionEnabled(action.id);
    button.setAttribute(ARIA_ATTRIBUTE.busy, String(status.status === PANEL_OPERATION_STATUS.loading));
    if (status.message) {
      button.title = status.message;
    }

    frame.append(button);
    if (status.status !== PANEL_OPERATION_STATUS.idle) {
      const feedback = this.dom.element(
        "small",
        status.status === PANEL_OPERATION_STATUS.error || status.status === PANEL_OPERATION_STATUS.unavailable
          ? FIELD_CLASSES.error
          : "",
      );
      feedback.setAttribute(PANEL_ATTRIBUTES.actionStatus, action.id);
      feedback.setAttribute(PANEL_ATTRIBUTES.status, status.status);
      const role = status.status === PANEL_OPERATION_STATUS.error ? ARIA_ROLE.alert : ARIA_ROLE.status;
      feedback.setAttribute(ARIA_ATTRIBUTE.role, role);
      feedback.textContent =
        status.message ||
        (
          {
            [PANEL_OPERATION_STATUS.idle]: "",
            [PANEL_OPERATION_STATUS.waiting]: OPTIONS_WAITING_LABEL,
            [PANEL_OPERATION_STATUS.loading]: "Running...",
            [PANEL_OPERATION_STATUS.empty]: "No result.",
            [PANEL_OPERATION_STATUS.success]: "Completed.",
            [PANEL_OPERATION_STATUS.error]: "Action failed.",
            [PANEL_OPERATION_STATUS.unavailable]: "Action unavailable.",
          } as const
        )[status.status];
      frame.append(feedback);
    }

    return frame;
  }
}
