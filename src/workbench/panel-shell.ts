import { ARIA_ATTRIBUTE, ARIA_ROLE, INPUT_TYPE } from "./ui/runtime-values.js";
import type { PanelSchema } from "../contracts/index.js";
import { element } from "./ui/dom.js";
import { CORNER_RESIZE_EDGE, DOCK_SIDES } from "./layout/types.js";
import { WORKBENCH_ACTION, WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS } from "./dom-hooks.js";

export interface PanelElements {
  readonly definition: PanelSchema;
  readonly element: HTMLElement;
  readonly header: HTMLElement;
  readonly body: HTMLElement;
}

/** Creates panel chrome without constructing its content view. */
export function createPanelShell(document: Document, definition: PanelSchema, titleId: string): PanelElements {
  const section = element(document, "section", WORKBENCH_CLASS.panel);
  section.setAttribute(WORKBENCH_ATTRIBUTE.panelId, definition.id);
  section.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.region);
  section.setAttribute(ARIA_ATTRIBUTE.labelledBy, titleId);

  const header = element(document, "header", WORKBENCH_CLASS.panelHeader);
  header.setAttribute(WORKBENCH_ATTRIBUTE.panelHeader, "");
  const title = element(document, "h2");
  title.id = titleId;
  title.textContent = definition.title;
  const grip = element(document, "span");
  grip.textContent = "⠿";
  grip.title = "Drag window";
  grip.setAttribute(ARIA_ATTRIBUTE.hidden, "true");
  grip.setAttribute(WORKBENCH_ATTRIBUTE.panelDragHandle, "");
  const close = element(document, "button");
  close.type = INPUT_TYPE.button;
  close.textContent = "×";
  close.setAttribute(WORKBENCH_ATTRIBUTE.action, WORKBENCH_ACTION.hidePanel);
  close.setAttribute(ARIA_ATTRIBUTE.label, `Hide ${definition.title}`);
  header.append(title, grip, close);
  const body = element(document, "div", WORKBENCH_CLASS.panelBody);
  body.setAttribute(WORKBENCH_ATTRIBUTE.panelBody, "");
  section.append(header, body);

  // Keep all handles in the shell. CSS chooses the usable ones for the layout mode.
  for (const edge of [...DOCK_SIDES, CORNER_RESIZE_EDGE] as const) {
    const handle = element(document, "div", WORKBENCH_CLASS.panelResize);
    handle.setAttribute(WORKBENCH_ATTRIBUTE.resizeHandleEdge, edge);
    handle.setAttribute(WORKBENCH_ATTRIBUTE.resizeEdge, edge);
    section.append(handle);
  }

  return { definition, element: section, header, body };
}
