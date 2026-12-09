import type { GalleryAttribute } from "./types.js";
import data from "./attributes.json" with { type: "json" };

/** Returns detached declarations for the metadata compatibility controls. */
export function getInspectorGalleryAttributes(): readonly GalleryAttribute[] {
  // Each caller can edit its copy without affecting later galleries.
  return structuredClone(data) as unknown as readonly GalleryAttribute[];
}
