import { INSPECTOR_CONTROL_CSS } from "./styles-controls.js";
import { INSPECTOR_CARD_CSS } from "./styles-cards.js";

// Card rules follow the shared controls so panel theme tokens can override their defaults.
/** Root-scoped inspector presentation included by the workbench's shadow style. */
export const INSPECTOR_CSS = INSPECTOR_CONTROL_CSS + INSPECTOR_CARD_CSS;
