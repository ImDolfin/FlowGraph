/** Layout modes shared by the gallery and the components it hosts. */
export const GALLERY_LAYOUT = Object.freeze({ overlay: "overlay", columns: "columns" } as const);

/** Host attributes used to apply gallery-specific component styles. */
export const GALLERY_ATTRIBUTES = Object.freeze({
  layout: "data-gallery-layout",
  preview: "data-gallery-preview",
  applicationToolbar: "data-gallery-application-toolbar",
} as const);

/** Selects an embedded workbench in the gallery's column layout. */
export const GALLERY_COLUMNS_SCOPE =
  `:host([${GALLERY_ATTRIBUTES.preview}][${GALLERY_ATTRIBUTES.layout}="${GALLERY_LAYOUT.columns}"])`;

/** Selects the gallery shell in its column layout. */
export const GALLERY_COLUMNS_HOST = `:host([${GALLERY_ATTRIBUTES.layout}="${GALLERY_LAYOUT.columns}"])`;

/** Selects an embedded workbench with an application-supplied gallery toolbar. */
export const GALLERY_APPLICATION_TOOLBAR_SCOPE = `:host([${GALLERY_ATTRIBUTES.preview}]` +
  `[${GALLERY_ATTRIBUTES.layout}="${GALLERY_LAYOUT.columns}"][${GALLERY_ATTRIBUTES.applicationToolbar}])`;
