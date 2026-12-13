import { PANEL_ROLE, FEEDBACK_TONE } from "../contracts/index.js";
import { GRAPH_ACTIONS } from "./graph/commands.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES } from "./graph/dom-hooks.js";
import { WORKBENCH_ACTION, WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS } from "./dom-hooks.js";

const NAVIGATION_PANEL = `.${WORKBENCH_CLASS.panel}[${WORKBENCH_ATTRIBUTE.panelRole}="${PANEL_ROLE.navigation}"]`;
// Only navigation uses the graph controls in a grid. The graph itself has its own layout.
const NAVIGATION_CONTROLS_SELECTOR = `${NAVIGATION_PANEL} .${GRAPH_DOM_CLASSES.controls}`;
const CONSOLE_PANEL = `.${WORKBENCH_CLASS.panel}[${WORKBENCH_ATTRIBUTE.panelRole}="${PANEL_ROLE.console}"]`;
const CONSOLE_LINE = `${CONSOLE_PANEL} [${WORKBENCH_ATTRIBUTE.consoleLine}]`;

/** Canvas and panel shell presentation. */
export const PANEL_CSS = `.${WORKBENCH_CLASS.workspace} {
  position: absolute;
  inset: 0;
}
.${WORKBENCH_CLASS.panel},
.${WORKBENCH_CLASS.graphPanel} {
  position: absolute;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.${WORKBENCH_CLASS.graphPanel} {
  inset: 0;
  background: transparent;
}
.${WORKBENCH_CLASS.frame} .fg-graph-surface {
  background: transparent;
}
.${WORKBENCH_CLASS.graphPanel} > .${WORKBENCH_CLASS.panelBody} {
  height: 100%;
  padding: 0;
}
.${WORKBENCH_CLASS.panel} {
  display: flex;
  flex-direction: column;
  z-index: 2;
  padding: 0.75rem;
  border: 1px solid var(--panel-shell-border-strong);
  border-radius: var(--radius-lg);
  background: var(--panel-shell-bg);
  box-shadow:
    0 0 0 1px var(--panel-shell-border),
    0 10px 24px #00000014,
    inset 0 1px 0 #ffffff0a;
  font-size: calc(0.8rem * var(--fg-font-scale, 1));
}
.${WORKBENCH_CLASS.panel}::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(
    180deg,
    var(--panel-shell-gloss-start, #61f3ff0d),
    var(--panel-shell-gloss-mid, #ff4ecd04) 46%,
    transparent
  );
  pointer-events: none;
}
.${WORKBENCH_CLASS.panel}[${WORKBENCH_ATTRIBUTE.panelRole}="${PANEL_ROLE.inspector}"] {
  background: var(--panel-shell-bg-dense);
}
.${WORKBENCH_CLASS.panel}.${WORKBENCH_CLASS.panelFloating} {
  z-index: 5;
  box-shadow: var(--shadow-md);
}
.${WORKBENCH_CLASS.panel}.${WORKBENCH_CLASS.panelForeground} {
  z-index: 6;
}
.${WORKBENCH_CLASS.panel}.${WORKBENCH_CLASS.panelDragging} {
  z-index: 10;
  opacity: 0.92;
  pointer-events: none;
}
.${WORKBENCH_CLASS.panelHeader} {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  min-height: 22px;
  margin: 0 0 0.6rem;
  padding: 0 0 0.25rem;
  border-bottom: 1px solid var(--panel-header-border);
  cursor: grab;
  touch-action: none;
  user-select: none;
  flex: none;
}
.${WORKBENCH_CLASS.panelHeader} h2 {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: calc(0.8rem * var(--fg-font-scale, 1));
  font-weight: 700;
}
.${WORKBENCH_CLASS.panelHeader} > [${WORKBENCH_ATTRIBUTE.action}="${WORKBENCH_ACTION.hidePanel}"] {
  flex: none;
  min-width: 24px;
  min-height: 24px;
  padding: 0;
  font-size: calc(0.95rem * var(--fg-font-scale, 1));
}
.${WORKBENCH_CLASS.panelBody} {
  position: relative;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: auto;
  padding: 0;
  scrollbar-width: thin;
  scrollbar-color: var(--surface-border-strong) transparent;
}
.${WORKBENCH_CLASS.panelBody}::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.${WORKBENCH_CLASS.panelBody}::-webkit-scrollbar-thumb {
  background: var(--surface-border-strong);
  border-radius: 6px;
}
${NAVIGATION_CONTROLS_SELECTOR} {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: stretch;
  gap: 0.5rem;
  padding: 0;
}
${NAVIGATION_CONTROLS_SELECTOR} > button,
${NAVIGATION_CONTROLS_SELECTOR} > input,
${NAVIGATION_CONTROLS_SELECTOR} > select {
  width: 100%;
  min-width: 0;
  max-width: none;
  min-height: 2rem;
  margin: 0;
  padding: 0.35rem 0.5rem;
  font: inherit;
  line-height: 1.25;
}
${NAVIGATION_CONTROLS_SELECTOR} > input {
  background: var(--field-bg);
  border: 1px solid var(--field-border);
}
${NAVIGATION_CONTROLS_SELECTOR} > button {
  white-space: normal;
  overflow-wrap: anywhere;
}
${NAVIGATION_CONTROLS_SELECTOR} > select {
  text-overflow: ellipsis;
}
${NAVIGATION_CONTROLS_SELECTOR} > [${GRAPH_DOM_ATTRIBUTES.action}="${GRAPH_ACTIONS.addNode}"],
${NAVIGATION_CONTROLS_SELECTOR} > input[type="search"],
${NAVIGATION_CONTROLS_SELECTOR} > [${GRAPH_DOM_ATTRIBUTES.action}="${GRAPH_ACTIONS.deleteSelection}"] {
  grid-column: 1/-1;
}
${CONSOLE_LINE} {
  display: flex;
  gap: 0.5rem;
  padding: 0.3rem 0.4rem;
  margin-bottom: 0.2rem;
  border-radius: var(--radius-sm);
  background: var(--soft-surface-bg);
  font: calc(12px * var(--fg-font-scale, 1))/1.4 var(--fg-font, Consolas, SFMono-Regular, monospace);
}
${CONSOLE_LINE}[data-tone="${FEEDBACK_TONE.error}"] {
  background: var(--console-error-bg);
  color: var(--console-error-text);
}
.${WORKBENCH_CLASS.panel}[${WORKBENCH_ATTRIBUTE.panelRole}="${PANEL_ROLE.json}"] pre {
  margin: 0;
  padding: 0.75rem;
  overflow: auto;
  white-space: pre-wrap;
  background: var(--code-bg);
  border: 1px solid var(--code-border);
  border-radius: var(--radius-md);
  color: var(--code-text);
  font: calc(12px * var(--fg-font-scale, 1))/1.4 var(--fg-font, Consolas, SFMono-Regular, monospace);
}
.${WORKBENCH_CLASS.panelTabs} {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 0;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: thin;
}
.${WORKBENCH_CLASS.panelHeader}:has(.${WORKBENCH_CLASS.panelTabs}) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
}
.${WORKBENCH_CLASS.panelHeader} > [${WORKBENCH_ATTRIBUTE.panelDragHandle}] {
  display: grid;
  place-items: center;
  grid-column: 2;
  grid-row: 1;
  width: 24px;
  min-height: 28px;
  color: var(--muted);
}
.${WORKBENCH_CLASS.panelHeader}:has(.${WORKBENCH_CLASS.panelTabs}) > button {
  grid-column: 3;
  grid-row: 1;
}
.${WORKBENCH_CLASS.panelHeader} > .${WORKBENCH_CLASS.panelTabs} {
  grid-column: 1;
  grid-row: 1;
}
.${WORKBENCH_CLASS.panelTabs} button {
  flex: 0 0 auto;
  padding: 0.35rem 0.65rem;
  font-size: calc(0.78rem * var(--fg-font-scale, 1));
  min-height: 28px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  cursor: grab;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.${WORKBENCH_CLASS.panelTabs} button[aria-selected="true"] {
  background: var(--panel-active-bg);
  border-bottom-color: var(--accent);
  box-shadow: none;
}
`;
