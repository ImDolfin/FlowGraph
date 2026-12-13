import { GRAPH_ACTIONS } from "./graph/commands.js";

/** Action values shared by Workbench buttons, dispatch and styles. */
export const WORKBENCH_ACTION = Object.freeze({
  undo: "undo",
  redo: "redo",
  addNode: GRAPH_ACTIONS.addNode,
  copy: GRAPH_ACTIONS.copy,
  paste: GRAPH_ACTIONS.paste,
  mark: GRAPH_ACTIONS.mark,
  clearRecent: GRAPH_ACTIONS.clearRecent,
  resetLayout: "reset-layout",
  restoreVisibility: "restore-visibility",
  collapseToolbar: "collapse-toolbar",
  hidePanel: "hide-panel",
  togglePanel: "toggle-panel",
  activateTab: "activate-tab",
} as const);

/** Recognized Workbench action values. */
export type WorkbenchAction = (typeof WORKBENCH_ACTION)[keyof typeof WORKBENCH_ACTION];

/** Preference control values shared by the toolbar and its change handler. */
export const PREFERENCE_CONTROL = Object.freeze({
  snapGrid: "snap-grid",
  gridSize: "grid-size",
  connectionStyle: "connection-style",
  reduceMotion: "reduce-motion",
  listRows: "timeline-rows",
  theme: "color-theme",
} as const);

/** Recognized toolbar preference controls. */
export type PreferenceControl = (typeof PREFERENCE_CONTROL)[keyof typeof PREFERENCE_CONTROL];

/** DOM attributes read by Workbench event delegation and docking. */
export const WORKBENCH_ATTRIBUTE = Object.freeze({
  root: "data-flowgraph-workbench",
  dockPreview: "data-dock-preview",
  dockSide: "data-dock-side",
  panelBody: "data-panel-body",
  panelRole: "data-panel-role",
  toolbar: "data-toolbar",
  observationStatus: "data-observation-status",
  tabMembers: "data-members",
  consoleLine: "data-console-line",
  action: "data-action",
  dock: "data-dock",
  panelId: "data-panel-id",
  panelHeader: "data-panel-header",
  panelDragHandle: "data-panel-drag-handle",
  panelTab: "data-panel-tab",
  panelToggle: "data-panel-toggle",
  preference: "data-preference",
  // Pointer delegation and CSS use separate hooks on each resize handle.
  resizeEdge: "data-resize-edge",
  resizeHandleEdge: "data-edge",
} as const);

/** CSS classes shared by the shell, event handlers and stylesheet. */
export const WORKBENCH_CLASS = Object.freeze({
  root: "flowgraph-workbench",
  frame: "frame",
  workspace: "workspace",
  compass: "compass",
  dockPreview: "dock-preview",
  mergePreview: "is-merge-preview",
  dockTarget: "dock-target",
  dockTargetActive: "is-active",
  compact: "is-compact",
  reduceMotion: "reduce-motion",
  toolbarCollapsed: "is-collapsed",
  panel: "panel",
  graphPanel: "graph",
  panelHeader: "panel-header",
  panelBody: "panel-body",
  panelFloating: "is-floating",
  panelForeground: "is-foreground",
  panelDragging: "is-dragging",
  toolbar: "toolbar",
  toolbarGroup: "toolbar-group",
  toolbarStart: "toolbar-start",
  menu: "menu",
  panelResize: "panel-resize",
  panelTabs: "panel-tabs",
} as const);

/** Slot for application-owned toolbar content. */
export const TOOLBAR_START_SLOT = "toolbar-start";

/** Label used by the toolbar control when its contents are visible. */
export const TOOLBAR_COLLAPSE_LABEL = "Collapse toolbar";

/** CSS custom properties set by the mounted workbench for its hosted views. */
export const WORKBENCH_CSS_PROPERTY = Object.freeze({
  gridSize: "--grid-size",
  legacyListRows: "--execution-timeline-rows",
  workbenchWidth: "--workbench-width",
} as const);
