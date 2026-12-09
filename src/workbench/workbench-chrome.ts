import { element } from "../ui/dom.js";
import { ARIA_ATTRIBUTE, HTML_TAG, TAB_INDEX } from "../ui/runtime-values.js";
import { INSPECTOR_CSS } from "../inspector/styles.js";
import { CUSTOM_PANEL_CSS } from "../panels/styles.js";
import { WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS } from "./dom-hooks.js";
import { DOCK_SIDES } from "./layout/types.js";
import { WORKBENCH_CSS } from "./styles.js";
import { createWorkbenchToolbar } from "./toolbar.js";

/** Creates the detached root, shadow contents and docking chrome in the owning document. */
export function createWorkbenchChrome(document: Document) {
  const root = element(document, HTML_TAG.div, WORKBENCH_CLASS.root);
  root.setAttribute(WORKBENCH_ATTRIBUTE.root, "");
  // The root can receive focus for a pointer gesture without adding a Tab stop.
  root.tabIndex = TAB_INDEX.programmaticOnly;
  root.setAttribute(ARIA_ATTRIBUTE.label, "Graph editor");
  const shadow = root.attachShadow({ mode: "open" });
  const style = element(document, HTML_TAG.style);
  style.textContent = WORKBENCH_CSS + INSPECTOR_CSS + CUSTOM_PANEL_CSS;
  const frame = element(document, HTML_TAG.div, WORKBENCH_CLASS.frame);
  const toolbar = createWorkbenchToolbar(document);
  const workspace = element(document, HTML_TAG.div, WORKBENCH_CLASS.workspace);
  const compass = element(document, HTML_TAG.div, WORKBENCH_CLASS.compass);
  compass.hidden = true;
  populateCompass(document, compass);
  const preview = element(document, HTML_TAG.div, WORKBENCH_CLASS.dockPreview);
  preview.setAttribute(WORKBENCH_ATTRIBUTE.dockPreview, "");
  preview.hidden = true;
  frame.append(toolbar.toolbar, workspace, preview, compass);
  shadow.append(style, frame);
  return { root, shadow, frame, toolbar, workspace, compass, preview };
}

function populateCompass(document: Document, compass: HTMLElement): void {
  const symbols = { top: "↑", left: "←", right: "→", bottom: "↓" };
  for (const dock of DOCK_SIDES) {
    const target = element(document, HTML_TAG.div, WORKBENCH_CLASS.dockTarget);
    target.setAttribute(WORKBENCH_ATTRIBUTE.dock, dock);
    target.setAttribute(WORKBENCH_ATTRIBUTE.dockSide, dock);
    target.textContent = symbols[dock];
    compass.append(target);
  }
}
