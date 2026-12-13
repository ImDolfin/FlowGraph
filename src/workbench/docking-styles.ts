import { GALLERY_APPLICATION_TOOLBAR_SCOPE, GALLERY_COLUMNS_SCOPE } from "./ui/gallery-preview.js";
import { DOCK_SIDE } from "../contracts/index.js";
import { GRAPH_DOM_CLASSES } from "./graph/dom-hooks.js";
import { WORKBENCH_ACTION, WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS } from "./dom-hooks.js";
import { DOCK_COMPASS_SIZE, DOCK_TARGET_CENTER_OFFSET, DOCK_TARGET_SIZE } from "./layout/dock-compass.js";
import { CORNER_RESIZE_EDGE } from "./layout/types.js";

const COMPACT_GRAPH_HEIGHT = 512;
const PANEL_RESIZE_HANDLE = `.${WORKBENCH_CLASS.panelResize}`;
const CORNER_RESIZE_HANDLE = `${PANEL_RESIZE_HANDLE}[${WORKBENCH_ATTRIBUTE.resizeHandleEdge}="${CORNER_RESIZE_EDGE}"]`;

// Compact layouts override desktop coordinates that the workbench has already written inline.
/** Docking controls and responsive gallery and workbench layout. */
export const DOCKING_CSS = `.${WORKBENCH_CLASS.panelResize} {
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
.${WORKBENCH_CLASS.dockPreview}.${WORKBENCH_CLASS.mergePreview} {
  border-color: var(--accent);
  border-radius: var(--radius-sm);
  background: var(--panel-dock-guide-active-background);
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
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.panelTabs} button {
  cursor: pointer;
}
.${WORKBENCH_CLASS.compact} .${WORKBENCH_CLASS.panelHeader} > [${WORKBENCH_ATTRIBUTE.panelDragHandle}],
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
  font-size: calc(0.875rem * var(--fg-font-scale, 1));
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
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.panelHeader} > [${WORKBENCH_ATTRIBUTE.panelDragHandle}],
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.panelHeader} > [${WORKBENCH_ATTRIBUTE.action}="${WORKBENCH_ACTION.hidePanel}"],
${GALLERY_COLUMNS_SCOPE} .${WORKBENCH_CLASS.panelResize} {
  display: none;
}
`;
