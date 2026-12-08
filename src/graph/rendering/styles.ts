import { FEEDBACK_TONE } from "../../contracts/providers.js";
import { PORT_DIRECTION } from "../../contracts/schema.js";
import { GRAPH_NODE_WIDTH } from "../geometry.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES as GRAPH_CLASS, GRAPH_STYLE_PROPERTIES } from "../dom-hooks.js";
import { GRAPH_VISIBLE_BLOCK_LIMIT } from "../presentation.js";

const GRAPH_LAYOUT_CSS = {
  nodePadding: "3.84px",
  compactNodeWidth: "102.4px",
  terminalNodeWidth: "89.6px",
  nodeTitleGap: "3.52px",
  nodeIdentityFontSize: "8.96px",
  nodeBodyGap: "4px",
  nodeBodyTopMargin: "3px",
  nodeContentGap: "2px",
  compactDetailFontSize: "8.64px",
  nodeBadgeGap: "0.64px",
  visuallyHiddenBox: "1px",
  feedbackDotSize: "9.92px",
  portRailGap: "6px",
  portToggleCornerRadius: "3px",
  portRowMinimumHeight: "14px",
  portLabelLevel: "2",
  portLabelPadding: "1px 3px",
  portLabelCornerRadius: "3px",
  blockRowHeight: "13px",
  blockSlotsMaximumHeight: "72px",
  blockLineHeight: "12px",
  blockOverflowIndent: "9.28px",
  blockDetailFontSize: "8px",
  slotHeaderGap: "3px",
  blockRowGap: "2.88px",
  blockLabelFontSize: "9px",
  blockLabelPadding: "0 0 1px",
  blockActionPadding: "0 2px",
  blockActionSize: "12px",
  blockActionCornerRadius: "3px",
  blockActionLineHeight: "10px",
  blockOverflowMargin: "0.48px",
  connectionHitWidth: "28",
  captionOutlineWidth: "4px",
  feedbackOutlineWidth: "3px",
  edgeBlockBodyCornerRadius: "6px",
  edgeBlockBodyMaximumHeight: "190px",
  emptyTextTop: "40%",
  emptyTextSideInset: "15%",
  emptyTextWidth: "70%",
  documentFeedbackInset: "8px",
  documentFeedbackMaximumWidth: "70%",
  documentFeedbackFontSize: "11px",
  viewportLayerSize: "1px",
  nodeTitleFontSize: "11.84px",
  nodeTitleLineHeight: "15.36px",
  inlineMarkerSize: "6.4px",
  nodeBadgeIndent: "2.88px",
  expandedPortLabelLevel: "3",
  selectedConnectionWidth: "4",
  pendingRouteDash: "8 6",
  pendingRingStroke: "2",
  stageGridSize: "28px",
  nodeHorizontalRail: "16px",
} as const;

const PORT_CONTROL_SIZE = "12.48px";
const PORT_LABEL_TOGGLE_SIZE = "15px";
const PORT_LABEL_MAX_WIDTH = "128px";
const PORT_LABEL_GAP = "6px";
const CONNECTION_STROKE_WIDTH = 2.5;
const COLLAPSED_PORT_HOVER_SELECTOR =
  `.${GRAPH_CLASS.node}[${GRAPH_DOM_ATTRIBUTES.portsExpanded}="false"] .${GRAPH_CLASS.portRow}:is(:hover, :focus-within)`;
const BLOCK_LIST_HEIGHT =
  `calc(var(${GRAPH_STYLE_PROPERTIES.visibleBlocks}, ${GRAPH_VISIBLE_BLOCK_LIMIT}) * ` +
  `var(${GRAPH_STYLE_PROPERTIES.blockRowHeight}))`;

/** Scoped compact graph cards, routes and gesture surfaces. */
export const GRAPH_CSS = `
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
.${GRAPH_CLASS.node} {
  box-sizing: border-box;
  position: absolute;
  left: 0;
  top: 0;
  width: ${GRAPH_NODE_WIDTH}px;
  min-height: 0;
  padding: ${GRAPH_LAYOUT_CSS.nodePadding};
  border: 2px solid var(--graph-node-border, rgba(196, 215, 226, 0.42));
  border-radius: var(--radius-md, 8px);
  color: var(--text, #ecf8ff);
  background: var(--graph-node-bg, rgba(17, 19, 40, 0.7));
  box-shadow:
    var(--graph-node-shadow, 0 18px 40px rgba(0, 0, 0, 0.34)),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
  pointer-events: auto;
  transform-origin: top left;
  user-select: none;
  touch-action: none;
  font-size: 16px;
  line-height: normal;
}
.${GRAPH_CLASS.compactNode} {
  width: ${GRAPH_LAYOUT_CSS.compactNodeWidth};
}
.${GRAPH_CLASS.terminalNode} {
  width: ${GRAPH_LAYOUT_CSS.terminalNodeWidth};
}
.${GRAPH_CLASS.coloredNode} {
  border-color: color-mix(in srgb, var(${GRAPH_STYLE_PROPERTIES.nodeAccent}) 62%, white);
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(${GRAPH_STYLE_PROPERTIES.nodeAccent}) 26%, rgba(255, 255, 255, 0.04)),
    color-mix(in srgb, var(${GRAPH_STYLE_PROPERTIES.nodeAccent}) 14%, rgba(9, 12, 18, 0.98))
  );
}
.${GRAPH_CLASS.node}.${GRAPH_CLASS.selected} {
  outline: none;
  border-color: var(--accent, #61f3ff);
  box-shadow:
    0 0 0 1px var(--graph-node-selected-ring, rgba(92, 194, 209, 0.34)),
    var(--graph-node-selected-shadow, 0 22px 46px rgba(0, 0, 0, 0.36));
}
.${GRAPH_CLASS.node}.${GRAPH_CLASS.marked} {
  box-shadow:
    0 0 0 1px var(--graph-node-mark-ring, rgba(255, 210, 95, 0.36)),
    0 0 0 3px var(--graph-node-mark-glow, rgba(255, 210, 95, 0.16)),
    var(--graph-node-selected-shadow, 0 22px 46px rgba(0, 0, 0, 0.36));
}
.${GRAPH_CLASS.node}[${GRAPH_DOM_ATTRIBUTES.unsupported}="true"] {
  border-style: dashed;
}
.${GRAPH_CLASS.node}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.error}"] {
  box-shadow:
    0 0 0 1px var(--graph-node-execution-failed-ring, rgba(255, 138, 114, 0.54)),
    0 0 0 4px var(--graph-node-execution-failed-glow, rgba(255, 138, 114, 0.16));
}
.${GRAPH_CLASS.node}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.warning}"],
.${GRAPH_CLASS.node}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.info}"] {
  box-shadow:
    0 0 0 2px var(--graph-node-execution-ring, rgba(117, 255, 167, 0.48)),
    0 0 0 6px var(--graph-node-execution-glow, rgba(117, 255, 167, 0.18));
}
.${GRAPH_CLASS.nodeHeader} {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3.84px;
  padding: 0;
  border: 0;
  cursor: grab;
  min-width: 0;
}
.${GRAPH_CLASS.nodeTitle} {
  min-width: 0;
  width: 100%;
}
.${GRAPH_CLASS.nodeTitleLine} {
  display: flex;
  align-items: center;
  gap: ${GRAPH_LAYOUT_CSS.nodeTitleGap};
  min-width: 0;
}
.${GRAPH_CLASS.nodeTitle} strong {
  display: block;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 800;
  font-size: ${GRAPH_LAYOUT_CSS.nodeTitleFontSize};
  line-height: ${GRAPH_LAYOUT_CSS.nodeTitleLineHeight};
  letter-spacing: 0.01em;
  text-shadow: 0 1px 0 var(--graph-node-text-shadow, rgba(0, 0, 0, 0.24));
}
.${GRAPH_CLASS.nodeIdentity} {
  display: block;
  color: var(--muted, #9db2d9);
  font-size: ${GRAPH_LAYOUT_CSS.nodeIdentityFontSize};
  line-height: normal;
  overflow-wrap: anywhere;
}
.${GRAPH_CLASS.nodeBody} {
  display: grid;
  grid-template-columns: ${GRAPH_LAYOUT_CSS.nodeHorizontalRail} minmax(0, 1fr) ${GRAPH_LAYOUT_CSS.nodeHorizontalRail};
  column-gap: ${GRAPH_LAYOUT_CSS.nodeBodyGap};
  align-items: center;
  min-height: 0;
  margin-top: ${GRAPH_LAYOUT_CSS.nodeBodyTopMargin};
}
.${GRAPH_CLASS.nodeMain} {
  display: flex;
  grid-column: 2;
  flex-direction: column;
  gap: ${GRAPH_LAYOUT_CSS.nodeContentGap};
  min-height: 0;
  min-width: 0;
  width: 100%;
  align-items: stretch;
}
.${GRAPH_CLASS.nodeSubtitle} {
  margin: 0;
  color: var(--text, #ecf8ff);
  font-size: ${GRAPH_LAYOUT_CSS.nodeIdentityFontSize};
  line-height: 1.1;
  opacity: 0.92;
  overflow-wrap: anywhere;
}
.${GRAPH_CLASS.nodeBadges} {
  display: flex;
  flex-direction: column;
  gap: ${GRAPH_LAYOUT_CSS.nodeBadgeGap};
  margin: 0;
  min-width: 0;
  overflow: hidden;
  font-size: ${GRAPH_LAYOUT_CSS.compactDetailFontSize};
  line-height: 1.35;
  color: var(--muted, #9db2d9);
}
.${GRAPH_CLASS.nodeBadges} > span {
  padding: 1px 0;
  border: 0;
  border-radius: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.${GRAPH_CLASS.nodeBadges} > span::before {
  content: "";
  display: inline-block;
  width: ${GRAPH_LAYOUT_CSS.inlineMarkerSize};
  height: ${GRAPH_LAYOUT_CSS.inlineMarkerSize};
  margin-right: ${GRAPH_LAYOUT_CSS.nodeBadgeIndent};
  border-radius: 50%;
  background: color-mix(in srgb, var(--muted, #9db2d9) 56%, transparent);
}
.${GRAPH_CLASS.nodeFeedback} {
  position: absolute;
  width: ${GRAPH_LAYOUT_CSS.visuallyHiddenBox};
  height: ${GRAPH_LAYOUT_CSS.visuallyHiddenBox};
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.${GRAPH_CLASS.nodeFeedbackDot} {
  display: inline-flex;
  flex: none;
  width: ${GRAPH_LAYOUT_CSS.feedbackDotSize};
  height: ${GRAPH_LAYOUT_CSS.feedbackDotSize};
  border: 1px solid var(--surface-border, rgba(96, 221, 255, 0.18));
  border-radius: 50%;
  background: var(--graph-node-execution-ring, rgba(117, 255, 167, 0.48));
}
.${GRAPH_CLASS.nodeFeedbackDot}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.warning}"] {
  background: var(--block-execution-waiting-ring, rgba(255, 210, 95, 0.52));
}
.${GRAPH_CLASS.nodeFeedbackDot}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.error}"] {
  background: var(--graph-node-execution-failed-ring, rgba(255, 138, 114, 0.54));
}
.${GRAPH_CLASS.nodeFeedbackDot}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.success}"] {
  background: var(--graph-node-execution-completed-ring, rgba(97, 243, 255, 0.34));
}
.${GRAPH_CLASS.inputs},
.${GRAPH_CLASS.outputs} {
  display: flex;
  flex-direction: column;
  gap: ${GRAPH_LAYOUT_CSS.portRailGap};
  min-width: 0;
}
.${GRAPH_CLASS.inputs} {
  grid-column: 1;
  align-items: flex-start;
}
.${GRAPH_CLASS.outputs} {
  grid-column: 3;
  align-items: flex-end;
}
.${GRAPH_CLASS.port} {
  box-sizing: border-box;
  grid-column: 2;
  grid-row: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${PORT_CONTROL_SIZE};
  height: ${PORT_CONTROL_SIZE};
  min-width: ${PORT_CONTROL_SIZE};
  min-height: ${PORT_CONTROL_SIZE};
  padding: 0;
  border: 1px solid var(--graph-port-border, rgba(96, 221, 255, 0.28));
  border-radius: 50%;
  background: var(--graph-port-bg, rgba(13, 18, 38, 0.74));
  color: var(--text, #ecf8ff);
  font: 9.28px/1 var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  box-shadow: none;
  touch-action: none;
  cursor: pointer;
}
.${GRAPH_CLASS.port}.${GRAPH_CLASS.pendingSource} {
  background: var(--accent-soft, rgba(97, 243, 255, 0.14));
  border-color: var(--accent, #61f3ff);
}
.${GRAPH_CLASS.port}[${GRAPH_DOM_ATTRIBUTES.unsupported}="true"] {
  border-style: dashed;
  opacity: 0.65;
}
.${GRAPH_CLASS.portLabelToggle} {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: ${PORT_LABEL_TOGGLE_SIZE};
  height: ${PORT_LABEL_TOGGLE_SIZE};
  min-width: ${PORT_LABEL_TOGGLE_SIZE};
  min-height: ${PORT_LABEL_TOGGLE_SIZE};
  padding: 0;
  border: 1px solid var(--graph-port-border, rgba(96, 221, 255, 0.28));
  border-radius: ${GRAPH_LAYOUT_CSS.portToggleCornerRadius};
  background: var(--graph-port-bg, rgba(13, 18, 38, 0.74));
  color: var(--muted, #9db2d9);
  font: 10px/1 var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  cursor: pointer;
  box-shadow: none;
}
.${GRAPH_CLASS.portLabelToggle}:focus-visible,
.${GRAPH_CLASS.port}:focus-visible {
  outline: 2px solid var(--accent, #61f3ff);
  outline-offset: 2px;
}
.${GRAPH_CLASS.portRow} {
  position: relative;
  display: grid;
  grid-template-columns: 0 ${PORT_CONTROL_SIZE} 0;
  grid-template-rows: auto;
  align-items: center;
  justify-items: center;
  min-width: ${PORT_CONTROL_SIZE};
  min-height: ${GRAPH_LAYOUT_CSS.portRowMinimumHeight};
}
.${GRAPH_CLASS.portLabel} {
  position: relative;
  grid-row: 1;
  align-self: center;
  width: max-content;
  max-width: ${PORT_LABEL_MAX_WIDTH};
  font: 9px/12px var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  color: var(--text, #ecf8ff);
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: auto;
  z-index: ${GRAPH_LAYOUT_CSS.portLabelLevel};
  cursor: default;
}
.${GRAPH_CLASS.portRow}[${GRAPH_DOM_ATTRIBUTES.portDirection}="${PORT_DIRECTION.input}"] .${GRAPH_CLASS.portLabel} {
  grid-column: 1;
  justify-self: end;
  margin-right: ${PORT_LABEL_GAP};
  text-align: right;
}
.${GRAPH_CLASS.portRow}[${GRAPH_DOM_ATTRIBUTES.portDirection}="${PORT_DIRECTION.output}"] .${GRAPH_CLASS.portLabel} {
  grid-column: 3;
  justify-self: start;
  margin-left: ${PORT_LABEL_GAP};
  text-align: left;
}
.${GRAPH_CLASS.portLabelShort},
.${GRAPH_CLASS.portLabelFull} {
  box-sizing: border-box;
  max-width: ${PORT_LABEL_MAX_WIDTH};
  padding: ${GRAPH_LAYOUT_CSS.portLabelPadding};
  border-radius: ${GRAPH_LAYOUT_CSS.portLabelCornerRadius};
  background: var(--graph-port-label-bg, color-mix(in srgb, var(--graph-stage-bg-start, #0b0d1e) 72%, transparent));
}
.${GRAPH_CLASS.portLabelShort} {
  display: block;
}
.${GRAPH_CLASS.portLabelFull} {
  display: none;
}
.${GRAPH_CLASS.node}[${GRAPH_DOM_ATTRIBUTES.portsExpanded}="true"] .${GRAPH_CLASS.portLabelShort} {
  display: none;
}
.${GRAPH_CLASS.node}[${GRAPH_DOM_ATTRIBUTES.portsExpanded}="true"] .${GRAPH_CLASS.portLabelFull} {
  display: block;
}
${COLLAPSED_PORT_HOVER_SELECTOR} .${GRAPH_CLASS.portLabelShort} {
  visibility: hidden;
}
${COLLAPSED_PORT_HOVER_SELECTOR} .${GRAPH_CLASS.portLabelFull} {
  display: block;
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: max-content;
  max-width: ${PORT_LABEL_MAX_WIDTH};
  z-index: ${GRAPH_LAYOUT_CSS.expandedPortLabelLevel};
}
.${GRAPH_CLASS.portRow}[${GRAPH_DOM_ATTRIBUTES.portDirection}="${PORT_DIRECTION.input}"] .${GRAPH_CLASS.portLabelFull} {
  right: 0;
}
.${GRAPH_CLASS.portRow}[${GRAPH_DOM_ATTRIBUTES.portDirection}="${PORT_DIRECTION.output}"] .${GRAPH_CLASS.portLabelFull} {
  left: 0;
}

.${GRAPH_CLASS.blockSlots} {
  ${GRAPH_STYLE_PROPERTIES.blockRowHeight}: ${GRAPH_LAYOUT_CSS.blockRowHeight};
  max-height: ${GRAPH_LAYOUT_CSS.blockSlotsMaximumHeight};
  overflow: auto;
  scrollbar-width: thin;
  min-width: 0;
}
.${GRAPH_CLASS.blockSlot} {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.${GRAPH_CLASS.node} .${GRAPH_CLASS.slotHeader} {
  display: none;
}
.${GRAPH_CLASS.node} .${GRAPH_CLASS.blockSlots} {
  max-height: calc(${GRAPH_VISIBLE_BLOCK_LIMIT} * var(${GRAPH_STYLE_PROPERTIES.blockRowHeight}));
}
.${GRAPH_CLASS.node} .${GRAPH_CLASS.slotList} {
  max-height: none;
  overflow: visible;
}
.${GRAPH_CLASS.node} .${GRAPH_CLASS.blockOverflow} {
  display: none;
}
.${GRAPH_CLASS.nodeBlockOverflow} {
  display: block;
  font-size: ${GRAPH_LAYOUT_CSS.compactDetailFontSize};
  line-height: ${GRAPH_LAYOUT_CSS.blockLineHeight};
  min-height: ${GRAPH_LAYOUT_CSS.blockRowHeight};
  padding-left: ${GRAPH_LAYOUT_CSS.blockOverflowIndent};
  font-weight: 700;
  color: var(--text, #ecf8ff);
}
.${GRAPH_CLASS.node} .${GRAPH_CLASS.blockSlot}[${GRAPH_DOM_ATTRIBUTES.empty}="true"] {
  display: none;
}

.${GRAPH_CLASS.slotHeader} {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${GRAPH_LAYOUT_CSS.slotHeaderGap};
  color: var(--muted, #9db2d9);
  font-size: ${GRAPH_LAYOUT_CSS.blockDetailFontSize};
}
.${GRAPH_CLASS.slotList} {
  max-height: ${BLOCK_LIST_HEIGHT};
  overflow: auto;
  scrollbar-width: thin;
  min-width: 0;
}
.${GRAPH_CLASS.blockRow} {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: ${GRAPH_LAYOUT_CSS.blockRowGap};
  min-height: var(${GRAPH_STYLE_PROPERTIES.blockRowHeight});
  padding: 0;
  border: 0;
  color: var(--muted, #9db2d9);
  font-size: ${GRAPH_LAYOUT_CSS.blockLabelFontSize};
  line-height: ${GRAPH_LAYOUT_CSS.blockLineHeight};
}
.${GRAPH_CLASS.blockRow}::before {
  content: "";
  display: block;
  flex: none;
  width: ${GRAPH_LAYOUT_CSS.inlineMarkerSize};
  height: ${GRAPH_LAYOUT_CSS.inlineMarkerSize};
  border-radius: 50%;
  background: color-mix(in srgb, var(--muted, #9db2d9) 56%, transparent);
}
.${GRAPH_CLASS.blockRow}.${GRAPH_CLASS.selected} {
  background: var(--accent-soft, rgba(97, 243, 255, 0.14));
}
.${GRAPH_CLASS.blockLabel} {
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  width: 0;
  min-height: var(${GRAPH_STYLE_PROPERTIES.blockRowHeight});
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: ${GRAPH_LAYOUT_CSS.blockLabelPadding};
  font: inherit;
  line-height: ${GRAPH_LAYOUT_CSS.blockLineHeight};
  color: inherit;
  background: transparent;
  border: 0;
  box-shadow: none;
  cursor: pointer;
}
.${GRAPH_CLASS.blockRow} > .${GRAPH_CLASS.blockAction} {
  display: none;
}
.${GRAPH_CLASS.edgeBlocks} .${GRAPH_CLASS.blockRow}:hover > .${GRAPH_CLASS.blockAction},
.${GRAPH_CLASS.edgeBlocks} .${GRAPH_CLASS.blockRow}:focus-within > .${GRAPH_CLASS.blockAction} {
  display: block;
}
.${GRAPH_CLASS.blockAction} {
  flex: none;
  padding: ${GRAPH_LAYOUT_CSS.blockActionPadding};
  min-width: ${GRAPH_LAYOUT_CSS.blockActionSize};
  height: ${GRAPH_LAYOUT_CSS.blockActionSize};
  min-height: 0;
  border: 1px solid var(--surface-border, rgba(96, 221, 255, 0.18));
  border-radius: ${GRAPH_LAYOUT_CSS.blockActionCornerRadius};
  line-height: ${GRAPH_LAYOUT_CSS.blockActionLineHeight};
  font-size: ${GRAPH_LAYOUT_CSS.blockDetailFontSize};
  background: var(--control-secondary-bg, rgba(18, 22, 44, 0.44));
  color: var(--text, #ecf8ff);
  box-shadow: none;
}
.${GRAPH_CLASS.blockFeedback} {
  flex-basis: 100%;
  font-size: ${GRAPH_LAYOUT_CSS.blockDetailFontSize};
  overflow-wrap: anywhere;
}
.${GRAPH_CLASS.blockRow}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.error}"]::before {
  background: var(--graph-node-execution-failed-ring, rgba(255, 138, 114, 0.54));
}
.${GRAPH_CLASS.blockRow}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.warning}"]::before {
  background: var(--block-execution-waiting-ring, rgba(255, 210, 95, 0.52));
}
.${GRAPH_CLASS.node} .${GRAPH_CLASS.blockFeedback} {
  display: none;
}
.${GRAPH_CLASS.blockRow}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.info}"]::before {
  background: var(--graph-node-execution-ring, rgba(117, 255, 167, 0.48));
}
.${GRAPH_CLASS.blockRow}[${GRAPH_DOM_ATTRIBUTES.tone}="${FEEDBACK_TONE.success}"]::before {
  background: var(--graph-node-execution-completed-ring, rgba(97, 243, 255, 0.34));
}
.${GRAPH_CLASS.blockOverflow} {
  display: block;
  font-size: ${GRAPH_LAYOUT_CSS.compactDetailFontSize};
  line-height: ${GRAPH_LAYOUT_CSS.blockLineHeight};
  min-height: ${GRAPH_LAYOUT_CSS.blockRowHeight};
  margin-top: ${GRAPH_LAYOUT_CSS.blockOverflowMargin};
  padding-left: ${GRAPH_LAYOUT_CSS.blockOverflowIndent};
  font-weight: 700;
  color: var(--text, #ecf8ff);
}
.${GRAPH_CLASS.connectionPath} {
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
  stroke: var(--accent-strong, #ff4ecd);
  stroke-width: ${GRAPH_LAYOUT_CSS.selectedConnectionWidth};
  filter: drop-shadow(0 0 8px var(--graph-edge-selected-glow, rgba(255, 78, 205, 0.35)));
}
.${GRAPH_CLASS.connection}.${GRAPH_CLASS.selected} .${GRAPH_CLASS.connectionRing} {
  stroke: var(--accent-strong, #ff4ecd);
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
  font: 10px var(--fg-font, "Bahnschrift", sans-serif);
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
  font: 10px var(--fg-font, "Bahnschrift", sans-serif);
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
  font: 11px/1.4 var(--fg-font, "Bahnschrift", sans-serif);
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
  font: 11px var(--fg-font, "Bahnschrift", sans-serif);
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
