import { WORKBENCH_THEME_CSS } from "../workbench/styles.js";
import { GALLERY_COLUMN_CSS } from "./column-styles.js";
import { GALLERY_OVERLAY_CSS } from "./overlay-styles.js";

/** Scoped sidebar and floating details presentation for the metadata gallery. */
export const galleryStyles = WORKBENCH_THEME_CSS + GALLERY_OVERLAY_CSS + GALLERY_COLUMN_CSS;
