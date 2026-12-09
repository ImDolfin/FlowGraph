// This is the package entry point for mounting examples and building their metadata drafts.
export type * from "./gallery/types.js";
export { GALLERY_LAYOUT, GALLERY_PARAMETER } from "./gallery/types.js";
export { mountInspectorGallery } from "./gallery/mount-gallery.js";
export {
  createGalleryFieldDraft,
  compileGalleryField,
  getUniqueGalleryFieldName,
  remapGalleryMetadata,
} from "./gallery/model.js";
export { getInspectorGalleryAttributes } from "./gallery/attributes.js";
