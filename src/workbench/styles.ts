import { GALLERY_APPLICATION_TOOLBAR_SCOPE, GALLERY_COLUMNS_SCOPE } from "../ui/gallery-preview.js";
import { DOCK_SIDE, PANEL_ROLE } from "../contracts/panels.js";
import { FEEDBACK_TONE } from "../contracts/providers.js";
import { CORNER_RESIZE_EDGE } from "./layout/types.js";
import { GRAPH_ACTIONS } from "../graph/commands.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES } from "../graph/dom-hooks.js";
import { WORKBENCH_ACTION, WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS, WORKBENCH_CSS_PROPERTY } from "./dom-hooks.js";
import { DEFAULT_GRAPH_GRID_SIZE } from "./preferences.js";
import { DOCK_COMPASS_SIZE, DOCK_TARGET_CENTER_OFFSET, DOCK_TARGET_SIZE } from "./layout/dock-compass.js";

const COMPACT_GRAPH_HEIGHT = 512;
const NAVIGATION_PANEL = `.${WORKBENCH_CLASS.panel}[${WORKBENCH_ATTRIBUTE.panelRole}="${PANEL_ROLE.navigation}"]`;
const NAVIGATION_CONTROLS_SELECTOR = `${NAVIGATION_PANEL} .${GRAPH_DOM_CLASSES.controls}`;
const CONSOLE_PANEL = `.${WORKBENCH_CLASS.panel}[${WORKBENCH_ATTRIBUTE.panelRole}="${PANEL_ROLE.console}"]`;
const CONSOLE_LINE = `${CONSOLE_PANEL} [${WORKBENCH_ATTRIBUTE.consoleLine}]`;
const PANEL_RESIZE_HANDLE = `.${WORKBENCH_CLASS.panelResize}`;
const CORNER_RESIZE_HANDLE = `${PANEL_RESIZE_HANDLE}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${CORNER_RESIZE_EDGE}"]`;

/** Scoped theme shared by the editor and metadata gallery. */
export const WORKBENCH_THEME_CSS = `
:host {
  color-scheme: dark;
  --bg: #070814;
  --bg-soft: #11152a;
  --surface: rgba(15, 18, 36, 0.94);
  --surface-strong: rgba(14, 16, 31, 0.98);
  --surface-alt: rgba(23, 28, 54, 0.92);
  --surface-border: rgba(96, 221, 255, 0.18);
  --surface-border-strong: rgba(255, 78, 205, 0.32);
  --text: #ecf8ff;
  --muted: #9db2d9;
  --accent: #61f3ff;
  --accent-strong: #ff4ecd;
  --accent-soft: rgba(97, 243, 255, 0.14);
  --body-glow-a: rgba(97, 243, 255, 0.16);
  --body-glow-b: rgba(255, 78, 205, 0.12);
  --body-glow-c: rgba(76, 90, 255, 0.16);
  --body-bg-start: #0b0d1c;
  --body-bg-end: #070814;
  --focus-ring: rgba(97, 243, 255, 0.58);
  --control-primary-border: rgba(255, 78, 205, 0.38);
  --control-primary-bg-start: rgba(255, 78, 205, 0.88);
  --control-primary-bg-end: rgba(177, 31, 149, 0.88);
  --control-primary-text: #fff7fd;
  --control-primary-shadow: 0 0 0 1px rgba(255, 78, 205, 0.12), 0 0 20px rgba(255, 78, 205, 0.16);
  --control-primary-hover-bg-start: rgba(255, 111, 216, 0.96);
  --control-primary-hover-bg-end: rgba(202, 44, 169, 0.96);
  --control-primary-hover-shadow: 0 0 0 1px rgba(255, 78, 205, 0.18), 0 0 24px rgba(255, 78, 205, 0.26);
  --control-secondary-bg: rgba(18, 22, 44, 0.44);
  --control-secondary-border: rgba(96, 221, 255, 0.2);
  --control-secondary-hover-bg: rgba(18, 22, 44, 0.68);
  --gallery-case-background: var(--accent-soft);
  --gallery-case-border: var(--control-secondary-border);
  --gallery-case-text: var(--accent);
  --gallery-case-hover-background: var(--control-secondary-hover-bg);
  --gallery-case-active-background: color-mix(in srgb, var(--accent) 24%, transparent);
  --field-border: rgba(96, 221, 255, 0.16);
  --field-bg: rgba(7, 10, 25, 0.64);
  --field-inset-ring: rgba(97, 243, 255, 0.03);
  --code-bg: rgba(5, 8, 20, 0.92);
  --code-border: rgba(96, 221, 255, 0.14);
  --code-text: #d9f9ff;
  --soft-surface-bg: rgba(255, 255, 255, 0.03);
  --soft-surface-border: rgba(96, 221, 255, 0.14);
  --soft-surface-gloss: rgba(97, 243, 255, 0.03);
  --soft-divider: rgba(255, 255, 255, 0.06);
  --graph-stage-border: rgba(96, 221, 255, 0.14);
  --graph-stage-grid: rgba(97, 243, 255, 0.07);
  --graph-stage-glow: rgba(255, 78, 205, 0.06);
  --graph-stage-bg-start: #0b0d1e;
  --graph-stage-bg-end: #090b18;
  --graph-node-bg: rgba(17, 19, 40, 0.7);
  --graph-node-border: rgba(196, 215, 226, 0.42);
  --graph-node-shadow: 0 18px 40px rgba(0, 0, 0, 0.34);
  --graph-node-selected-ring: rgba(92, 194, 209, 0.34);
  --graph-node-selected-shadow: 0 22px 46px rgba(0, 0, 0, 0.36);
  --graph-node-mark-ring: rgba(255, 210, 95, 0.36);
  --graph-node-mark-glow: rgba(255, 210, 95, 0.16);
  --graph-node-drag-ring: rgba(92, 194, 209, 0.28);
  --graph-node-drag-shadow: 0 24px 52px rgba(0, 0, 0, 0.3);
  --graph-node-execution-ring: rgba(117, 255, 167, 0.48);
  --graph-node-execution-glow: rgba(117, 255, 167, 0.18);
  --graph-node-execution-waiting-ring: rgba(255, 210, 95, 0.52);
  --graph-node-execution-waiting-glow: rgba(255, 210, 95, 0.18);
  --graph-node-execution-completed-ring: rgba(97, 243, 255, 0.34);
  --graph-node-execution-completed-glow: rgba(97, 243, 255, 0.12);
  --graph-node-execution-failed-ring: rgba(255, 138, 114, 0.54);
  --graph-node-execution-failed-glow: rgba(255, 138, 114, 0.16);
  --block-execution-running-ring: rgba(117, 255, 167, 0.42);
  --block-execution-running-glow: rgba(117, 255, 167, 0.14);
  --block-execution-waiting-ring: rgba(255, 210, 95, 0.46);
  --block-execution-waiting-glow: rgba(255, 210, 95, 0.16);
  --block-execution-completed-ring: rgba(97, 243, 255, 0.34);
  --block-execution-completed-glow: rgba(97, 243, 255, 0.12);
  --block-execution-failed-ring: rgba(255, 138, 114, 0.48);
  --block-execution-failed-glow: rgba(255, 138, 114, 0.16);
  --graph-node-text-shadow: rgba(0, 0, 0, 0.24);
  --graph-node-start-border: rgba(97, 243, 255, 0.4);
  --graph-node-start-top: rgba(48, 193, 255, 0.34);
  --graph-node-start-bottom: rgba(18, 26, 55, 0.98);
  --graph-node-end-border: rgba(255, 78, 205, 0.4);
  --graph-node-end-top: rgba(197, 35, 164, 0.32);
  --graph-node-end-bottom: rgba(27, 15, 45, 0.99);
  --graph-node-condition-border: rgba(255, 120, 152, 0.45);
  --graph-node-condition-top: rgba(165, 40, 95, 0.42);
  --graph-node-condition-bottom: rgba(37, 17, 40, 0.99);
  --graph-node-step-border: rgba(104, 255, 217, 0.45);
  --graph-node-step-top: rgba(27, 163, 145, 0.38);
  --graph-node-step-bottom: rgba(14, 35, 42, 0.99);
  --graph-chip-bg: rgba(255, 255, 255, 0.04);
  --graph-port-border: rgba(96, 221, 255, 0.28);
  --graph-port-bg: rgba(13, 18, 38, 0.74);
  --graph-edge-stroke: rgba(97, 243, 255, 0.86);
  --graph-edge-selected-glow: rgba(255, 78, 205, 0.35);
  --graph-edge-marker-fill: rgba(14, 20, 28, 0.94);
  --graph-edge-marker-stroke: color-mix(in srgb, var(--graph-edge-stroke) 86%, white);
  --graph-edge-marker-stroke-width: 1.6;
  --graph-edge-marker-active-fill: rgba(21, 31, 40, 0.98);
  --graph-edge-marker-command-fill: rgba(30, 42, 53, 0.98);
  --graph-edge-marker-command-stroke: color-mix(in srgb, var(--graph-edge-stroke) 96%, white);
  --graph-edge-marker-command-stroke-width: 1.95;
  --graph-edge-marker-icon-fill: color-mix(in srgb, var(--graph-edge-stroke) 72%, white);
  --graph-edge-marker-command-icon-fill: color-mix(in srgb, var(--graph-edge-stroke) 88%, white);
  --resize-handle: rgba(255, 255, 255, 0.45);
  --console-error-bg: rgba(239, 133, 115, 0.12);
  --console-error-text: #ffd9d2;
  --panel-shell-bg: rgba(24, 12, 33, 0.32);
  --panel-shell-bg-dense: rgba(28, 13, 39, 0.4);
  --panel-shell-bg-light: rgba(18, 11, 28, 0.27);
  --panel-shell-border: rgba(255, 78, 205, 0.16);
  --panel-shell-border-strong: rgba(255, 78, 205, 0.24);
  --panel-header-border: rgba(255, 78, 205, 0.14);
  --panel-card-bg: rgba(24, 13, 35, 0.3);
  --panel-card-bg-dense: rgba(30, 14, 42, 0.38);
  --panel-card-bg-light: rgba(20, 12, 31, 0.25);
  --panel-card-border: rgba(255, 78, 205, 0.14);
  --panel-secondary-button-bg: rgba(62, 21, 66, 0.58);
  --panel-secondary-button-hover-bg: rgba(94, 30, 90, 0.74);
  --panel-active-bg: rgba(255, 78, 205, 0.18);
  --panel-active-border: rgba(255, 78, 205, 0.42);
  --panel-dock-guide-background: rgba(14, 18, 34, 0.92);
  --panel-dock-guide-border: rgba(97, 243, 255, 0.42);
  --panel-dock-guide-active-background: rgba(97, 243, 255, 0.24);
  --panel-dock-preview-background: rgba(97, 243, 255, 0.12);
  --panel-dock-preview-border: rgba(97, 243, 255, 0.7);
  --ok: #75ffa7;
  --ok-soft: rgba(117, 255, 167, 0.16);
  --warning: #ffd25f;
  --warning-soft: rgba(255, 210, 95, 0.16);
  --danger: #ff8a72;
  --danger-soft: rgba(255, 138, 114, 0.16);
  --shadow-lg: 0 24px 64px rgba(2, 4, 14, 0.52);
  --shadow-md: 0 14px 28px rgba(2, 4, 14, 0.36);
  --space-extra-small: 0.2rem;
  --space-small: 0.35rem;
  --space-medium: 0.45rem;
  --workbench-header-offset: 2.35rem;
  --space-large: 0.6rem;
  --space-extra-large: 0.8rem;
  --control-size-compact: 1.25rem;
  --radius-lg: 12px;
  --radius-md: 8px;
  --radius-sm: 6px;
  font-family: "Bahnschrift", "Trebuchet MS", "Aptos", sans-serif;
}

@media (prefers-color-scheme: light) {
  :host {
    color-scheme: light;
    --bg: #fff6fc;
    --bg-soft: #f6e8f4;
    --surface: rgba(255, 246, 252, 0.95);
    --surface-strong: rgba(255, 240, 250, 0.98);
    --surface-alt: rgba(247, 231, 247, 0.94);
    --surface-border: rgba(194, 72, 146, 0.24);
    --surface-border-strong: rgba(194, 72, 146, 0.42);
    --text: #31172f;
    --muted: #765d78;
    --accent: #0eaccf;
    --accent-strong: #dd2f98;
    --accent-soft: rgba(221, 47, 152, 0.12);
    --body-glow-a: rgba(255, 114, 202, 0.16);
    --body-glow-b: rgba(94, 222, 255, 0.14);
    --body-glow-c: rgba(255, 178, 220, 0.2);
    --body-bg-start: #fff9fd;
    --body-bg-end: #f7edf6;
    --focus-ring: rgba(221, 47, 152, 0.42);
    --control-primary-border: rgba(194, 72, 146, 0.38);
    --control-primary-bg-start: rgba(237, 89, 177, 0.9);
    --control-primary-bg-end: rgba(199, 53, 142, 0.9);
    --control-primary-text: #fffaff;
    --control-primary-shadow: 0 0 0 1px rgba(194, 72, 146, 0.12), 0 10px 18px rgba(194, 72, 146, 0.12);
    --control-primary-hover-bg-start: rgba(244, 112, 190, 0.96);
    --control-primary-hover-bg-end: rgba(214, 67, 154, 0.96);
    --control-primary-hover-shadow: 0 0 0 1px rgba(194, 72, 146, 0.16), 0 12px 20px rgba(194, 72, 146, 0.16);
    --control-secondary-bg: rgba(255, 241, 249, 0.82);
    --control-secondary-border: rgba(194, 72, 146, 0.24);
    --control-secondary-hover-bg: rgba(255, 231, 246, 0.96);
    --gallery-case-background: var(--accent-soft);
    --gallery-case-border: var(--control-secondary-border);
    --gallery-case-text: var(--accent);
    --gallery-case-hover-background: var(--control-secondary-hover-bg);
    --gallery-case-active-background: color-mix(in srgb, var(--accent) 24%, transparent);
    --field-border: rgba(194, 72, 146, 0.22);
    --field-bg: rgba(255, 250, 254, 0.88);
    --field-inset-ring: rgba(221, 47, 152, 0.04);
    --code-bg: rgba(255, 245, 252, 0.95);
    --code-border: rgba(194, 72, 146, 0.18);
    --code-text: #4a1c45;
    --soft-surface-bg: rgba(255, 255, 255, 0.5);
    --soft-surface-border: rgba(194, 72, 146, 0.18);
    --soft-surface-gloss: rgba(221, 47, 152, 0.04);
    --soft-divider: rgba(194, 72, 146, 0.12);
    --graph-stage-border: rgba(194, 72, 146, 0.18);
    --graph-stage-grid: rgba(194, 72, 146, 0.08);
    --graph-stage-glow: rgba(255, 78, 205, 0.08);
    --graph-stage-bg-start: #fffafd;
    --graph-stage-bg-end: #f8eef6;
    --graph-node-bg: rgba(255, 250, 254, 0.92);
    --graph-node-border: rgba(194, 72, 146, 0.28);
    --graph-node-shadow: 0 14px 28px rgba(110, 53, 97, 0.14);
    --graph-node-selected-ring: rgba(221, 47, 152, 0.2);
    --graph-node-selected-shadow: 0 18px 34px rgba(110, 53, 97, 0.16);
    --graph-node-mark-ring: rgba(212, 154, 33, 0.34);
    --graph-node-mark-glow: rgba(212, 154, 33, 0.14);
    --graph-node-drag-ring: rgba(14, 172, 207, 0.22);
    --graph-node-drag-shadow: 0 18px 38px rgba(110, 53, 97, 0.16);
    --graph-node-execution-ring: rgba(26, 155, 94, 0.34);
    --graph-node-execution-glow: rgba(26, 155, 94, 0.12);
    --graph-node-execution-waiting-ring: rgba(212, 154, 33, 0.4);
    --graph-node-execution-waiting-glow: rgba(212, 154, 33, 0.14);
    --graph-node-execution-completed-ring: rgba(14, 172, 207, 0.28);
    --graph-node-execution-completed-glow: rgba(14, 172, 207, 0.1);
    --graph-node-execution-failed-ring: rgba(208, 78, 91, 0.36);
    --graph-node-execution-failed-glow: rgba(208, 78, 91, 0.12);
    --block-execution-running-ring: rgba(26, 155, 94, 0.34);
    --block-execution-running-glow: rgba(26, 155, 94, 0.12);
    --block-execution-waiting-ring: rgba(212, 154, 33, 0.4);
    --block-execution-waiting-glow: rgba(212, 154, 33, 0.14);
    --block-execution-completed-ring: rgba(14, 172, 207, 0.28);
    --block-execution-completed-glow: rgba(14, 172, 207, 0.1);
    --block-execution-failed-ring: rgba(208, 78, 91, 0.36);
    --block-execution-failed-glow: rgba(208, 78, 91, 0.12);
    --graph-node-text-shadow: rgba(255, 255, 255, 0.24);
    --graph-node-start-border: rgba(14, 172, 207, 0.34);
    --graph-node-start-top: rgba(129, 233, 255, 0.78);
    --graph-node-start-bottom: rgba(233, 251, 255, 0.94);
    --graph-node-end-border: rgba(221, 47, 152, 0.34);
    --graph-node-end-top: rgba(255, 171, 229, 0.82);
    --graph-node-end-bottom: rgba(255, 240, 249, 0.95);
    --graph-node-condition-border: rgba(231, 99, 142, 0.34);
    --graph-node-condition-top: rgba(255, 190, 214, 0.82);
    --graph-node-condition-bottom: rgba(255, 241, 246, 0.95);
    --graph-node-step-border: rgba(58, 190, 170, 0.34);
    --graph-node-step-top: rgba(180, 245, 236, 0.8);
    --graph-node-step-bottom: rgba(241, 255, 252, 0.95);
    --graph-chip-bg: rgba(255, 255, 255, 0.72);
    --graph-port-border: rgba(194, 72, 146, 0.26);
    --graph-port-bg: rgba(255, 245, 251, 0.96);
    --graph-edge-stroke: rgba(14, 172, 207, 0.76);
    --graph-edge-selected-glow: rgba(221, 47, 152, 0.22);
    --graph-edge-marker-fill: rgba(255, 251, 254, 0.96);
    --graph-edge-marker-stroke: color-mix(in srgb, var(--graph-edge-stroke) 84%, white);
    --graph-edge-marker-stroke-width: 1.6;
    --graph-edge-marker-active-fill: rgba(248, 241, 247, 0.98);
    --graph-edge-marker-command-fill: rgba(246, 252, 255, 0.98);
    --graph-edge-marker-command-stroke: color-mix(in srgb, var(--graph-edge-stroke) 96%, white);
    --graph-edge-marker-command-stroke-width: 1.95;
    --graph-edge-marker-icon-fill: color-mix(in srgb, var(--graph-edge-stroke) 74%, #143645);
    --graph-edge-marker-command-icon-fill: color-mix(in srgb, var(--graph-edge-stroke) 88%, #143645);
    --resize-handle: rgba(194, 72, 146, 0.42);
    --console-error-bg: rgba(208, 78, 91, 0.1);
    --console-error-text: #8b2334;
    --panel-shell-bg: rgba(255, 244, 251, 0.78);
    --panel-shell-bg-dense: rgba(255, 238, 248, 0.88);
    --panel-shell-bg-light: rgba(255, 248, 252, 0.72);
    --panel-shell-border: rgba(194, 72, 146, 0.24);
    --panel-shell-border-strong: rgba(194, 72, 146, 0.38);
    --panel-header-border: rgba(194, 72, 146, 0.18);
    --panel-card-bg: rgba(255, 245, 251, 0.84);
    --panel-card-bg-dense: rgba(255, 239, 248, 0.92);
    --panel-card-bg-light: rgba(255, 248, 252, 0.78);
    --panel-card-border: rgba(194, 72, 146, 0.18);
    --panel-secondary-button-bg: rgba(255, 238, 247, 0.88);
    --panel-secondary-button-hover-bg: rgba(255, 227, 243, 0.98);
    --panel-active-bg: rgba(221, 47, 152, 0.14);
    --panel-active-border: rgba(194, 72, 146, 0.38);
    --panel-dock-guide-background: rgba(255, 250, 254, 0.94);
    --panel-dock-guide-border: rgba(14, 172, 207, 0.46);
    --panel-dock-guide-active-background: rgba(14, 172, 207, 0.2);
    --panel-dock-preview-background: rgba(14, 172, 207, 0.1);
    --panel-dock-preview-border: rgba(14, 172, 207, 0.64);
    --ok: #1a9b5e;
    --ok-soft: rgba(26, 155, 94, 0.12);
    --warning: #b77b00;
    --warning-soft: rgba(212, 154, 33, 0.14);
    --danger: #d04e5b;
    --danger-soft: rgba(208, 78, 91, 0.12);
    --shadow-lg: 0 22px 50px rgba(110, 53, 97, 0.14);
    --shadow-md: 0 12px 24px rgba(110, 53, 97, 0.12);
  }
}
`;

/** Instance-owned compact toolbar, canvas and overlay panel presentation. */
export const WORKBENCH_CSS =
  WORKBENCH_THEME_CSS +
  `
:host {
  display: block;
  height: 100%;
  min-height: 320px;
  min-width: 0;
  --fg-text: var(--text);
  --focus: var(--focus-ring);
  ${WORKBENCH_CSS_PROPERTY.gridSize}: ${DEFAULT_GRAPH_GRID_SIZE}px;
  font-size: 16px;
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
  color: var(--text);
  border-radius: var(--radius-sm);
}
button,
select,
summary {
  background: var(--panel-secondary-button-bg);
  border: 1px solid var(--panel-card-border);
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
  font-size: 0.8rem;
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
  height: 1.55rem;
  padding: 0 0.5rem;
  line-height: 1;
  white-space: nowrap;
  font-size: 0.72rem;
}
.${WORKBENCH_CLASS.toolbar} button[${WORKBENCH_ATTRIBUTE.action}="${WORKBENCH_ACTION.togglePanel}"] {
  min-width: 6.9rem;
  font-family: Consolas, SFMono-Regular, monospace;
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
  font-size: 0.72rem;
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
  font-size: 0.72rem;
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
.${WORKBENCH_CLASS.workspace} {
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
  font-size: 0.8rem;
}
.${WORKBENCH_CLASS.panel}::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(180deg, #61f3ff0d, #ff4ecd04 46%, transparent);
  pointer-events: none;
}
.${WORKBENCH_CLASS.panel}[${WORKBENCH_ATTRIBUTE.panelRole}="${PANEL_ROLE.inspector}"] {
  background: var(--panel-shell-bg-dense);
}
.${WORKBENCH_CLASS.panel}.${WORKBENCH_CLASS.panelFloating} {
  z-index: 5;
  box-shadow: var(--shadow-md);
}
.${WORKBENCH_CLASS.panel}.${WORKBENCH_CLASS.panelDragging} {
  z-index: 10;
  opacity: 0.92;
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
  font-size: 0.8rem;
  font-weight: 700;
}
.${WORKBENCH_CLASS.panelHeader} > [${WORKBENCH_ATTRIBUTE.action}="${WORKBENCH_ACTION.hidePanel}"] {
  display: none;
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
  font:
    12px/1.4 Consolas,
    SFMono-Regular,
    monospace;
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
  font:
    12px/1.4 Consolas,
    SFMono-Regular,
    monospace;
}
.${WORKBENCH_CLASS.panelTabs} {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem;
  flex: 1;
  min-width: 0;
}
.${WORKBENCH_CLASS.panelTabs} button {
  padding: 0.15rem 0.35rem;
  font-size: 0.68rem;
  min-height: 20px;
  border: 1px solid var(--panel-card-border);
  background: transparent;
}
.${WORKBENCH_CLASS.panelTabs} button[aria-selected="true"] {
  background: var(--panel-active-bg);
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--panel-active-border);
}
.${WORKBENCH_CLASS.panelResize} {
  position: absolute;
  z-index: 11;
  touch-action: none;
}
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${DOCK_SIDE.left}"],
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${DOCK_SIDE.right}"] {
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: ew-resize;
}
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${DOCK_SIDE.top}"],
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${DOCK_SIDE.bottom}"] {
  left: 0;
  right: 0;
  height: 6px;
  cursor: ns-resize;
}
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${DOCK_SIDE.left}"] {
  left: 0;
}
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${DOCK_SIDE.right}"] {
  right: 0;
}
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${DOCK_SIDE.top}"] {
  top: 0;
}
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${DOCK_SIDE.bottom}"] {
  bottom: 0;
}
.${WORKBENCH_CLASS.panelResize}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${CORNER_RESIZE_EDGE}"] {
  right: 0;
  bottom: 0;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
}
.${WORKBENCH_CLASS.graphPanel} > .${WORKBENCH_CLASS.panelResize},
.${WORKBENCH_CLASS.panel}:not(.${WORKBENCH_CLASS.panelFloating}) > ${CORNER_RESIZE_HANDLE} {
  display: none;
}
.${WORKBENCH_CLASS.compass} {
  position: absolute;
  width: ${DOCK_COMPASS_SIZE}px;
  height: ${DOCK_COMPASS_SIZE}px;
  z-index: 15;
  pointer-events: none;
}
.${WORKBENCH_CLASS.dockTarget} {
  position: absolute;
  width: ${DOCK_TARGET_SIZE}px;
  height: ${DOCK_TARGET_SIZE}px;
  display: grid;
  place-items: center;
  background: var(--panel-dock-guide-background);
  border: 1px solid var(--panel-dock-guide-border);
  border-radius: 5px;
  color: var(--text);
}
.${WORKBENCH_CLASS.dockTarget}[${WORKBENCH_ATTRIBUTE.dock}="${DOCK_SIDE.top}"] {
  left: ${DOCK_TARGET_CENTER_OFFSET}px;
  top: 0;
}
.${WORKBENCH_CLASS.dockTarget}[${WORKBENCH_ATTRIBUTE.dock}="${DOCK_SIDE.bottom}"] {
  left: ${DOCK_TARGET_CENTER_OFFSET}px;
  bottom: 0;
}
.${WORKBENCH_CLASS.dockTarget}[${WORKBENCH_ATTRIBUTE.dock}="${DOCK_SIDE.left}"] {
  left: 0;
  top: ${DOCK_TARGET_CENTER_OFFSET}px;
}
.${WORKBENCH_CLASS.dockTarget}[${WORKBENCH_ATTRIBUTE.dock}="${DOCK_SIDE.right}"] {
  right: 0;
  top: ${DOCK_TARGET_CENTER_OFFSET}px;
}
.${WORKBENCH_CLASS.dockTarget}.${WORKBENCH_CLASS.dockTargetActive} {
  background: var(--panel-dock-guide-active-background);
  border-color: var(--accent);
}
.${WORKBENCH_CLASS.dockPreview} {
  position: absolute;
  z-index: 12;
  pointer-events: none;
  background: var(--panel-dock-preview-background);
  border: 2px solid var(--panel-dock-preview-border);
}
.${WORKBENCH_CLASS.compact} {
  overflow: auto;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px;
}
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.toolbar} {
  position: relative;
  flex-wrap: wrap;
  flex: none;
}
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.workspace} {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: none;
  min-height: ${COMPACT_GRAPH_HEIGHT}px;
}
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.graphPanel},
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.panel} {
  position: relative !important;
  inset: auto !important;
  width: 100% !important;
  height: var(--fg-compact-panel-height, 240px) !important;
  min-height: 180px;
  flex: none;
}
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.graphPanel} {
  height: ${COMPACT_GRAPH_HEIGHT}px !important;
  order: -1;
}
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.panelHeader} {
  cursor: default;
}
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.panelResize} {
  display: none;
}
.${WORKBENCH_CLASS.reduceMotion} *,
.${WORKBENCH_CLASS.reduceMotion} *::before,
.${WORKBENCH_CLASS.reduceMotion} *::after {
  scroll-behavior: auto !important;
  transition: none !important;
  animation: none !important;
}

/* A gallery column previews controls directly, with the graph in a compact band. */
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.frame} {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  gap: 0;
  min-height: 0;
  background: var(--surface);
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.toolbar} {
  display: none;
}
${GALLERY_APPLICATION_TOOLBAR_SCOPE} .${WORKBENCH_CLASS.toolbar} {
  position: relative;
  inset: auto;
  display: flex;
  flex: none;
  min-height: 0;
  padding: 8px 12px;
  border: 0;
  border-bottom: 1px solid var(--panel-header-border);
  border-radius: 0;
  box-shadow: none;
  background: var(--surface);
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.toolbar} > .${WORKBENCH_CLASS.toolbarGroup},
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.toolbar} > [${WORKBENCH_ATTRIBUTE.action}="${WORKBENCH_ACTION.collapseToolbar}"] {
  display: none;
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.workspace} {
  position: relative;
  inset: auto;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-width: thin;
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.workspace} > .${WORKBENCH_CLASS.panel} {
  position: relative !important;
  inset: auto !important;
  width: 100% !important;
  height: auto !important;
  min-height: 0;
  flex: none;
  order: 0;
  border: 0;
  border-radius: 0;
  padding: 20px;
  background: var(--surface);
  box-shadow: none;
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.panel}::before {
  display: none;
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.panelHeader} {
  cursor: default;
  margin-bottom: 14px;
  padding-bottom: 10px;
  min-height: 0;
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.panelHeader} h2 {
  font-size: 0.875rem;
  font-weight: 600;
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.panelBody} {
  overflow: visible;
  flex: none;
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.workspace} > .${WORKBENCH_CLASS.graphPanel} {
  position: relative !important;
  inset: auto !important;
  width: 100% !important;
  height: 220px !important;
  min-height: 220px;
  flex: none;
  order: 1;
  border-top: 1px solid var(--panel-header-border);
}
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.graphPanel} > .${WORKBENCH_CLASS.panelBody} {
  height: 100%;
}
${GALLERY_COLUMNS_SCOPE} .${GRAPH_DOM_CLASSES.controls},
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.panelResize} {
  display: none;
}
`;
