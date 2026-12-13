import { WORKBENCH_ACTION, WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS, WORKBENCH_CSS_PROPERTY } from "./dom-hooks.js";
import { DEFAULT_GRAPH_GRID_SIZE } from "./preferences.js";

// Toolbar menus use the measured workbench width, which can be much narrower than the browser window.
/** Base workbench and toolbar presentation. */
export const TOOLBAR_CSS = `
:host {
  display: block;
  height: 100%;
  min-height: 320px;
  min-width: 0;
  background-color: var(--fg-editor-background, transparent);
  --fg-text: var(--text);
  --focus: var(--focus-ring);
  ${WORKBENCH_CSS_PROPERTY.gridSize}: ${DEFAULT_GRAPH_GRID_SIZE}px;
  font-size: calc(16px * var(--fg-font-scale, 1));
  font-family: var(--fg-font, "Bahnschrift", "Trebuchet MS", "Aptos", sans-serif);
  letter-spacing: 0.01em;
}
* {
  box-sizing: border-box;
}
[hidden] {
  display: none !important;
}
button,
input,
select,
textarea {
  font: inherit;
  border-radius: var(--radius-sm);
}
summary {
  color: var(--fg-button-foreground, inherit);
}
button {
  color: var(--fg-button-foreground, var(--text));
}
input,
select,
textarea {
  color: var(--fg-input-foreground, var(--text));
}
button,
summary {
  background: var(--panel-secondary-button-bg);
  border: 1px solid var(--panel-card-border);
}
select {
  background: var(--fg-input-background, var(--panel-secondary-button-bg));
  border: 1px solid var(--fg-input-border, var(--panel-card-border));
}
button {
  cursor: pointer;
  padding: 0.2rem 0.45rem;
  box-shadow: none;
}
button:hover,
summary:hover {
  background: var(--panel-secondary-button-hover-bg);
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
button:focus-visible,
select:focus-visible,
input:focus-visible,
textarea:focus-visible,
[tabindex]:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}
.${WORKBENCH_CLASS.frame} {
  position: relative;
  height: 100%;
  color: var(--fg-editor-foreground, inherit);
  min-height: 320px;
  overflow: hidden;
  background:
    linear-gradient(var(--graph-stage-grid) 1px, transparent 1px),
    linear-gradient(90deg, var(--graph-stage-grid) 1px, transparent 1px),
    linear-gradient(180deg, var(--graph-stage-glow), transparent),
    linear-gradient(var(--graph-stage-bg-start), var(--graph-stage-bg-end));
  background-size:
    var(${WORKBENCH_CSS_PROPERTY.gridSize}) var(${WORKBENCH_CSS_PROPERTY.gridSize}),
    var(${WORKBENCH_CSS_PROPERTY.gridSize}) var(${WORKBENCH_CSS_PROPERTY.gridSize}),
    auto,
    auto;
}
.${WORKBENCH_CLASS.toolbar} {
  position: absolute;
  inset: 0 0 auto;
  z-index: 50;
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 32px;
  padding: 0.15rem 0.35rem;
  border: 1px solid var(--panel-shell-border-strong);
  border-radius: 0 0 var(--radius-md) var(--radius-md);
  background: var(--panel-shell-bg);
  box-shadow:
    0 0 0 1px var(--panel-shell-border),
    0 10px 24px #00000014,
    inset 0 1px 0 #ffffff0a;
  font-size: calc(0.8rem * var(--fg-font-scale, 1));
}
.${WORKBENCH_CLASS.toolbar}:has(details[open]) {
  z-index: 1200;
}
.${WORKBENCH_CLASS.toolbar}.${WORKBENCH_CLASS.toolbarCollapsed} {
  right: auto;
}
.${WORKBENCH_CLASS.toolbarGroup},
.${WORKBENCH_CLASS.toolbarStart} {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem;
  min-width: 0;
}
.${WORKBENCH_CLASS.toolbarStart} {
  flex-shrink: 0;
}
.${WORKBENCH_CLASS.toolbarStart}:empty {
  display: none;
}
.${WORKBENCH_CLASS.toolbar} button,
.${WORKBENCH_CLASS.toolbar} summary {
  min-width: 1.95rem;
  height: max(1.55rem, calc(1em + 2px));
  padding: 0 0.5rem;
  line-height: 1;
  white-space: nowrap;
  font-size: calc(0.72rem * var(--fg-font-scale, 1));
}
.${WORKBENCH_CLASS.toolbar} button[${WORKBENCH_ATTRIBUTE.action}="${WORKBENCH_ACTION.togglePanel}"] {
  min-width: 6.9rem;
  font-family: var(--fg-font, Consolas, SFMono-Regular, monospace);
}
.${WORKBENCH_CLASS.toolbar} details {
  position: relative;
}
summary {
  cursor: pointer;
  list-style: none;
  border-radius: var(--radius-sm);
  display: flex;
  align-items: center;
}
summary::-webkit-details-marker {
  display: none;
}
.${WORKBENCH_CLASS.menu} {
  position: absolute;
  top: calc(100% + 5px);
  right: 0;
  z-index: 25;
  width: 256px;
  max-width: calc(var(${WORKBENCH_CSS_PROPERTY.workbenchWidth}, 100vw) - 16px);
  display: grid;
  gap: 0.45rem;
  padding: 0.45rem;
  border: 1px solid var(--panel-shell-border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-strong);
  box-shadow: var(--shadow-md);
}
.${WORKBENCH_CLASS.menu} label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: calc(0.72rem * var(--fg-font-scale, 1));
}
.${WORKBENCH_CLASS.menu} select {
  margin-left: auto;
  max-width: 100px;
}
.${WORKBENCH_CLASS.menu} fieldset {
  display: grid;
  gap: 0.45rem;
  margin: 0;
  padding: 0.4rem;
  min-width: 0;
  border: 1px solid var(--panel-card-border);
  border-radius: var(--radius-sm);
}
.${WORKBENCH_CLASS.menu} legend {
  padding: 0 0.2rem;
  font-size: calc(0.72rem * var(--fg-font-scale, 1));
  color: var(--muted);
}
.${WORKBENCH_CLASS.menu} button {
  width: 100%;
  text-align: left;
  height: auto;
  padding: 0.35rem 0.5rem;
}
.${WORKBENCH_CLASS.menu} input[type="number"] {
  width: 65px;
  min-width: 0;
  background: var(--field-bg);
  border: 1px solid var(--field-border);
  padding: 4px;
}
`;
