/** Classes shared by gallery views and their stylesheet. */
export const GALLERY_CLASS = Object.freeze({
  root: "flowgraph-gallery",
  layout: "fg-gallery",
  cases: "fg-gallery-cases",
  preview: "fg-gallery-preview",
  previewHeader: "fg-gallery-preview-header",
  casesCollapsed: "cases-collapsed",
  collapse: "fg-gallery-collapse",
  details: "fg-gallery-details",
  detailsHeader: "fg-gallery-details-header",
  detailsCollapsed: "details-collapsed",
  title: "fg-gallery-title",
  contexts: "fg-gallery-contexts",
  metadataActive: "is-metadata",
  metadataEditor: "gallery-metadata-editor",
  error: "fg-gallery-error",
  metadataValue: "gallery-metadata-value",
  metadataValueLabel: "gallery-metadata-value__label",
  metadataListRow: "gallery-metadata-list-row",
  secondaryButton: "secondary",
} as const);

// Keep these hooks stable across rebuilds so controls can be found by their logical identity.
/** Data attributes used to locate gallery view and metadata controls. */
export const GALLERY_CONTROL_ATTRIBUTES = Object.freeze({
  metadata: "data-gallery-metadata",
  metadataName: "data-metadata-name",
  data: "data-gallery-data",
  schema: "data-gallery-schema",
  tab: "data-gallery-tab",
  view: "data-gallery-view",
  case: "data-gallery-case",
  control: "data-gallery-control",
} as const);
