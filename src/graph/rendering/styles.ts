import { GRAPH_SURFACE_CSS } from "./surface-styles.js";
import { GRAPH_NODES_CSS } from "./nodes-styles.js";
import { GRAPH_BLOCKS_CSS } from "./blocks-styles.js";
import { GRAPH_CONNECTIONS_CSS } from "./connections-styles.js";

// Each scene mounts these rules in one style element and removes them together.
/** Scoped compact graph cards, routes and gesture surfaces. */
export const GRAPH_CSS = GRAPH_SURFACE_CSS + GRAPH_NODES_CSS + GRAPH_BLOCKS_CSS + GRAPH_CONNECTIONS_CSS;
