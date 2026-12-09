import { DOCKING_CSS } from "./docking-styles.js";
import { PANEL_CSS } from "./panel-styles.js";
import { WORKBENCH_THEME_CSS } from "./theme-styles.js";
import { TOOLBAR_CSS } from "./toolbar-styles.js";

export { WORKBENCH_THEME_CSS } from "./theme-styles.js";

// Load docking rules last so compact and gallery layouts can override the standard panel geometry.
/** Instance-owned compact toolbar, canvas and overlay panel presentation. */
export const WORKBENCH_CSS = WORKBENCH_THEME_CSS + TOOLBAR_CSS + PANEL_CSS + DOCKING_CSS;
