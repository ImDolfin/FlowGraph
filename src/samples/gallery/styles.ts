import { WORKBENCH_THEME_CSS } from "../../workbench/index.js";
import { GALLERY_COLUMN_CSS } from "./column-styles.js";
import { GALLERY_OVERLAY_CSS } from "./overlay-styles.js";

/** Scoped sidebar and floating details presentation for the metadata gallery. */
// Column rules come last because they override the shared overlay rules.
export const galleryStyles = WORKBENCH_THEME_CSS + GALLERY_OVERLAY_CSS + GALLERY_COLUMN_CSS;
