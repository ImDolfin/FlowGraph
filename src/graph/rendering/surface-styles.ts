import { GRAPH_DOM_CLASSES as GRAPH_CLASS } from "../dom-hooks.js";
import { GRAPH_LAYOUT_CSS } from "./style-values.js";

// The viewport layers share a transform origin and let the surface clip their overflow.
/** Graph surface stylesheet rules. */
export const GRAPH_SURFACE_CSS = `
.${GRAPH_CLASS.host} {
  position: relative;
  min-width: 0;
  min-height: 0;
  flex: 1;
  overflow: hidden;
}
.${GRAPH_CLASS.surface} {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  touch-action: none;
  user-select: none;
  color: var(--text, #ecf8ff);
  font-family: var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  letter-spacing: 0.01em;
  background:
    linear-gradient(var(--graph-stage-grid, rgba(97, 243, 255, 0.07)) 1px, transparent 1px),
    linear-gradient(90deg, var(--graph-stage-grid, rgba(97, 243, 255, 0.07)) 1px, transparent 1px),
    linear-gradient(180deg, var(--graph-stage-glow, rgba(255, 78, 205, 0.06)), rgba(255, 78, 205, 0)),
    linear-gradient(180deg, var(--graph-stage-bg-start, #0b0d1e), var(--graph-stage-bg-end, #090b18));
  background-size:
    var(--grid-size, ${GRAPH_LAYOUT_CSS.stageGridSize}) var(--grid-size, ${GRAPH_LAYOUT_CSS.stageGridSize}),
    var(--grid-size, ${GRAPH_LAYOUT_CSS.stageGridSize}) var(--grid-size, ${GRAPH_LAYOUT_CSS.stageGridSize}),
    auto,
    auto;
}
.${GRAPH_CLASS.surface} [hidden] {
  display: none !important;
}
.${GRAPH_CLASS.surface}:focus-visible {
  outline: 2px solid var(--focus-ring, rgba(97, 243, 255, 0.58));
  outline-offset: -2px;
}
.${GRAPH_CLASS.viewport},
.${GRAPH_CLASS.nodes},
.${GRAPH_CLASS.connections} {
  position: absolute;
  left: 0;
  top: 0;
  width: ${GRAPH_LAYOUT_CSS.viewportLayerSize};
  height: ${GRAPH_LAYOUT_CSS.viewportLayerSize};
  overflow: visible;
  transform-origin: 0 0;
}
.${GRAPH_CLASS.nodes},
.${GRAPH_CLASS.connections} {
  pointer-events: none;
}
`;
