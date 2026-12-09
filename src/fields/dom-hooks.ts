import { HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";

/** Default line height relative to the field font size. */
export const FIELD_LINE_HEIGHT = 1.45;

/** Prefix shared by the classes derived from field layout kinds. */
export const FIELD_GROUP_CLASS_PREFIX = "fg-inspector-";

/** Shared class names for field controls rendered in inspectors and custom panels. */
export const FIELD_CLASSES = Object.freeze({
  root: "fg-inspector",
  fields: "fg-inspector-fields",
  field: "fg-inspector-field",
  label: "fg-inspector-label",
  control: "fg-inspector-control",
  actions: "fg-inspector-field-actions",
  error: "fg-inspector-error",
  foldout: `${FIELD_GROUP_CLASS_PREFIX}foldout`,
  box: `${FIELD_GROUP_CLASS_PREFIX}box`,
  horizontal: `${FIELD_GROUP_CLASS_PREFIX}horizontal`,
  tabs: `${FIELD_GROUP_CLASS_PREFIX}tabs`,
  toggle: `${FIELD_GROUP_CLASS_PREFIX}toggle`,
  group: "fg-inspector-group",
  groupTitle: "fg-inspector-group-title",
  tabBar: "fg-inspector-tabbar",
  pages: "fg-inspector-pages",
  tabPage: "fg-inspector-tabpage",
  tabsFixed: "fg-inspector-tabs-fixed",
  tabsPaddingless: "fg-inspector-tabs-paddingless",
  titleLine: "fg-inspector-title-line",
  titleIndent: "fg-inspector-title-indent",
  display: "fg-inspector-display",
  toggleLeft: "fg-inspector-toggle-left",
  authored: "fg-inspector-authored",
  block: "fg-inspector-block",
  blockContent: "fg-inspector-block-content",
  blockPicker: "fg-inspector-block-picker",
  blocks: "fg-inspector-blocks",
  card: "fg-inspector-card",
  choices: "fg-inspector-choices",
  empty: "fg-inspector-empty",
  enumControl: "fg-inspector-enum",
  fieldTitle: "fg-inspector-field-title",
  help: "fg-inspector-help",
  identity: "fg-inspector-identity",
  listRow: "fg-inspector-list-row",
  mapRow: "fg-inspector-map-row",
  message: "fg-inspector-message",
  numeric: "fg-inspector-numeric",
  progress: "fg-inspector-progress",
  progressFill: "fg-inspector-progress-fill",
  progressSegmented: "fg-inspector-progress-segmented",
  raw: "fg-inspector-raw",
  slotHeader: "fg-inspector-slot-header",
  status: "fg-inspector-status",
  stringList: "fg-inspector-string-list",
  stringMap: "fg-inspector-string-map",
  suffix: "fg-inspector-suffix",
  suffixOverlay: "fg-inspector-suffix-overlay",
  view: "fg-field-view",
} as const);

/** Shared data attributes used by field rendering, layout state, and focus restoration. */
export const FIELD_ATTRIBUTES = Object.freeze({
  id: "data-inspector-field",
  group: "data-inspector-group",
  groupDisabled: "data-inspector-group-disabled",
  /** Marks controls that stay disabled even after their field or group becomes editable. */
  intrinsicDisabled: "data-inspector-intrinsic-disabled",
  reset: "data-inspector-reset",
  minimumRows: "data-inspector-minimum-rows",
  maximumRows: "data-inspector-maximum-rows",
  action: "data-inspector-action",
  addBlock: "data-inspector-add-block",
  block: "data-inspector-block",
  childPlaceholder: "data-inspector-child-placeholder",
  control: "data-inspector-control",
  error: "data-inspector-error",
  loading: "data-inspector-loading",
  mapKey: "data-map-key",
  optionIndex: "data-option-index",
  raw: "data-inspector-raw",
  retry: "data-inspector-retry",
  slot: "data-inspector-slot",
  tab: "data-inspector-tab",
  target: "data-inspector-target",
  tone: "data-tone",
  viewPlaceholder: "data-field-view-placeholder",
} as const);

/** Custom CSS properties set from field metadata. */
export const FIELD_STYLE_PROPERTY = Object.freeze({
  color: "--fg-inspector-color",
  progressSegmentSize: "--fg-progress-segment-size",
} as const);

/** Selectors shared by the inspector and custom panel field views. */
export const FIELD_SELECTORS = Object.freeze({
  label: `.${FIELD_CLASSES.label}`,
  foldout: `${HTML_TAG.details}.${FIELD_CLASSES.foldout}`,
  field: `[${FIELD_ATTRIBUTES.id}]`,
  groupDisabled: `[${FIELD_ATTRIBUTES.groupDisabled}]`,
  childPlaceholder: `[${FIELD_ATTRIBUTES.childPlaceholder}]`,
  target: `[${FIELD_ATTRIBUTES.target}]`,
  viewPlaceholder: `[${FIELD_ATTRIBUTES.viewPlaceholder}]`,
  disableControls: `${HTML_TAG.input},${HTML_TAG.button},${HTML_TAG.textarea},${HTML_TAG.select}`,
  disableViewControls: `${HTML_TAG.input},${HTML_TAG.button},${HTML_TAG.select},${HTML_TAG.textarea}`,
  checkbox: `${HTML_TAG.input}[type="${INPUT_TYPE.checkbox}"]`,
  focusableControl: `${HTML_TAG.input},${HTML_TAG.textarea},${HTML_TAG.select},${HTML_TAG.button}`,
} as const);
