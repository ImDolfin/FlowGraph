/** Attributes shared by panel controls, focus management, and feedback styles. */
export const PANEL_ATTRIBUTES = Object.freeze({
  custom: "data-custom-panel",
  field: "data-panel-field",
  error: "data-panel-error",
  reset: "data-panel-reset",
  options: "data-panel-options",
  optionRetry: "data-panel-option-retry",
  list: "data-panel-list",
  rowKey: "data-panel-row-key",
  read: "data-panel-read",
  retry: "data-panel-retry",
  refresh: "data-panel-refresh",
  action: "data-panel-action",
  actionStatus: "data-panel-action-status",
  status: "data-status",
  layoutGroup: "data-panel-layout-group",
} as const);

/** Classes shared by panel controls and their stylesheet. */
export const PANEL_CLASSES = Object.freeze({
  custom: "fg-custom-panel",
  list: "fg-panel-list",
  empty: "fg-panel-empty",
  table: "fg-panel-table",
  read: "fg-panel-read",
  action: "fg-panel-action",
  layoutGroup: "fg-panel-layout-group",
  layoutUnboxed: "fg-panel-layout-unboxed",
  layoutContent: "fg-panel-layout-content",
  layoutRow: "fg-panel-layout-row",
} as const);

/** Connects the workbench's visible row preference to the panel table's scroll height. */
export const PANEL_CSS_PROPERTY = Object.freeze({ listRows: "--fg-list-rows" } as const);
