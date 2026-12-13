import { FEEDBACK_TONE } from "../../../contracts/index.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES as GRAPH_CLASS } from "../dom-hooks.js";
import { GRAPH_LAYOUT_CSS, CONNECTION_STROKE_WIDTH } from "./style-values.js";

// The transparent stroke handles pointer input across a wider area than the painted line.
/** Graph connections stylesheet rules. */
export const GRAPH_CONNECTIONS_CSS = `.${GRAPH_CLASS.connectionPath} {
  fill: none;
  stroke: var(--graph-edge-stroke, rgba(97, 243, 255, 0.86));
  stroke-width: ${CONNECTION_STROKE_WIDTH};
  pointer-events: none;
}
.${GRAPH_CLASS.connectionHit} {
  fill: none;
  stroke: transparent;
  stroke-width: ${GRAPH_LAYOUT_CSS.connectionHitWidth};
  pointer-events: stroke;
}
.${GRAPH_CLASS.connectionMarkerHit} {
  fill: transparent;
  stroke: none;
  pointer-events: all;
  cursor: grab;
}
.${GRAPH_CLASS.connectionRing} {
  fill: var(--graph-edge-marker-fill, rgba(14, 20, 28, 0.94));
  stroke: var(--graph-edge-marker-stroke, #8ceeff);
  stroke-width: var(--graph-edge-marker-stroke-width, 1.6);
  pointer-events: none;
}
.${GRAPH_CLASS.connectionMarkerIcon} {
  fill: var(--graph-edge-marker-command-icon-fill, #d9f9ff);
  stroke: none;
  pointer-events: none;
}
.${GRAPH_CLASS.connection}.${GRAPH_CLASS.selected} .${GRAPH_CLASS.connectionPath} {
  stroke: var(--fg-edge-selected-stroke, var(--accent-strong, #ff4ecd));
  stroke-width: ${GRAPH_LAYOUT_CSS.selectedConnectionWidth};
  filter: drop-shadow(0 0 8px var(--graph-edge-selected-glow, rgba(255, 78, 205, 0.35)));
}
.${GRAPH_CLASS.connection}.${GRAPH_CLASS.selected} .${GRAPH_CLASS.connectionRing} {
  stroke: var(--fg-edge-selected-stroke, var(--accent-strong, #ff4ecd));
  fill: var(--graph-edge-marker-active-fill, rgba(21, 31, 40, 0.98));
}
.${GRAPH_CLASS.connection}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.error}"] .${GRAPH_CLASS.connectionPath} {
  stroke: var(--graph-node-execution-failed-ring, rgba(255, 138, 114, 0.54));
}
.${GRAPH_CLASS.connection}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.warning}"] .${GRAPH_CLASS.connectionPath} {
  stroke: var(--block-execution-waiting-ring, rgba(255, 210, 95, 0.52));
}
.${GRAPH_CLASS.connection}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.info}"] .${GRAPH_CLASS.connectionPath} {
  stroke: var(--graph-node-execution-ring, rgba(117, 255, 167, 0.48));
}
.${GRAPH_CLASS.connectionCaption} {
  visibility: hidden;
  fill: var(--text, #ecf8ff);
  font: calc(10px * var(--fg-font-scale, 1)) var(--fg-font, "Bahnschrift", sans-serif);
  paint-order: stroke;
  stroke: var(--graph-stage-bg-start, #0b0d1e);
  stroke-width: ${GRAPH_LAYOUT_CSS.captionOutlineWidth};
  pointer-events: none;
}
.${GRAPH_CLASS.connection}:hover .${GRAPH_CLASS.connectionCaption},
.${GRAPH_CLASS.connection}.${GRAPH_CLASS.connectionHovered} .${GRAPH_CLASS.connectionCaption},
.${GRAPH_CLASS.connection}.${GRAPH_CLASS.selected} .${GRAPH_CLASS.connectionCaption} {
  visibility: visible;
}
.${GRAPH_CLASS.connectionFeedback} {
  fill: var(--text, #ecf8ff);
  font: calc(10px * var(--fg-font-scale, 1)) var(--fg-font, "Bahnschrift", sans-serif);
  paint-order: stroke;
  stroke: var(--graph-stage-bg-start, #0b0d1e);
  stroke-width: ${GRAPH_LAYOUT_CSS.feedbackOutlineWidth};
}
.${GRAPH_CLASS.edgeBlocks} {
  pointer-events: auto;
}
.${GRAPH_CLASS.edgeBlockBody} {
  color: var(--text, #ecf8ff);
  background: var(--surface, rgba(15, 18, 36, 0.94));
  border: 1px solid var(--surface-border, rgba(96, 221, 255, 0.18));
  border-radius: ${GRAPH_LAYOUT_CSS.edgeBlockBodyCornerRadius};
  font: calc(11px * var(--fg-font-scale, 1))/1.4 var(--fg-font, "Bahnschrift", sans-serif);
  max-height: ${GRAPH_LAYOUT_CSS.edgeBlockBodyMaximumHeight};
  overflow: auto;
}
.${GRAPH_CLASS.pendingConnection} {
  pointer-events: none;
}
.${GRAPH_CLASS.pendingConnection} path {
  fill: none;
  stroke: var(--accent, #61f3ff);
  stroke-width: ${CONNECTION_STROKE_WIDTH};
  stroke-dasharray: ${GRAPH_LAYOUT_CSS.pendingRouteDash};
}
.${GRAPH_CLASS.pendingConnection}[${GRAPH_DOM_ATTRIBUTES.pendingValid}="false"] path {
  stroke: var(--danger, #d04646);
}
.${GRAPH_CLASS.pendingConnection} circle {
  fill: var(--surface, #111);
  stroke: var(--accent, #61f3ff);
  stroke-width: ${GRAPH_LAYOUT_CSS.pendingRingStroke};
}
.${GRAPH_CLASS.pendingConnection}[${GRAPH_DOM_ATTRIBUTES.pendingValid}="false"] circle {
  stroke: var(--danger, #d04646);
}
.${GRAPH_CLASS.pendingConnection} text {
  fill: var(--text, #ecf8ff);
  font: calc(11px * var(--fg-font-scale, 1)) var(--fg-font, "Bahnschrift", sans-serif);
}
.${GRAPH_CLASS.empty} {
  position: absolute;
  top: ${GRAPH_LAYOUT_CSS.emptyTextTop};
  left: ${GRAPH_LAYOUT_CSS.emptyTextSideInset};
  width: ${GRAPH_LAYOUT_CSS.emptyTextWidth};
  color: var(--muted, #9db2d9);
  text-align: center;
  pointer-events: none;
}
.${GRAPH_CLASS.documentFeedback} {
  position: absolute;
  left: ${GRAPH_LAYOUT_CSS.documentFeedbackInset};
  top: ${GRAPH_LAYOUT_CSS.documentFeedbackInset};
  max-width: ${GRAPH_LAYOUT_CSS.documentFeedbackMaximumWidth};
  color: var(--text, #ecf8ff);
  font-size: ${GRAPH_LAYOUT_CSS.documentFeedbackFontSize};
  pointer-events: none;
}
`;
