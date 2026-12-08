import type { PanelSchema } from "../contracts/panels.js";
import { element } from "../ui/dom.js";
import { DOCK_SIDES } from "./layout/types.js";

export interface PanelElements {
  readonly definition: PanelSchema;
  readonly element: HTMLElement;
  readonly header: HTMLElement;
  readonly body: HTMLElement;
}

/** Creates panel chrome without constructing its content view. */
export function createPanelShell(document: Document, definition: PanelSchema, titleId: string): PanelElements {
  const section = element(document, "section", "panel");
  section.dataset.panelId = definition.id;
  section.setAttribute("role", "region");
  section.setAttribute("aria-labelledby", titleId);

  const header = element(document, "header", "panel-header");
  header.setAttribute("data-panel-header", "");
  const title = element(document, "h2");
  title.id = titleId;
  const close = element(document, "button");
  close.type = "button";
  close.textContent = "×";
  close.dataset.action = "hide-panel";
  close.setAttribute("aria-label", `Hide ${definition.title}`);
  header.append(title, close);
  const body = element(document, "div", "panel-body");
  body.setAttribute("data-panel-body", "");
  section.append(header, body);

  for (const edge of [...DOCK_SIDES, "corner"] as const) {
    const handle = element(document, "div", "panel-resize");
    handle.dataset.edge = edge;
    handle.dataset.resizeEdge = edge;
    section.append(handle);
  }

  return { definition, element: section, header, body };
}
