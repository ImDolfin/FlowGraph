import { FEEDBACK_TONE, PORT_DIRECTION } from "../../../contracts/index.js";
import { GRAPH_NODE_WIDTH } from "../geometry.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES as GRAPH_CLASS, GRAPH_STYLE_PROPERTIES } from "../dom-hooks.js";
import {
  COLLAPSED_PORT_HOVER_SELECTOR,
  GRAPH_LAYOUT_CSS,
  PORT_CONTROL_SIZE,
  PORT_LABEL_GAP,
  PORT_LABEL_MAX_WIDTH,
  PORT_LABEL_TOGGLE_SIZE,
} from "./style-values.js";

// Folded labels expand on hover or focus without shifting the port row.
/** Graph nodes stylesheet rules. */
export const GRAPH_NODES_CSS = `.${GRAPH_CLASS.node} {
  box-sizing: border-box;
  position: absolute;
  left: 0;
  top: 0;
  width: ${GRAPH_NODE_WIDTH}px;
  min-height: 0;
  padding: ${GRAPH_LAYOUT_CSS.nodePadding};
  border: 2px solid var(--graph-node-border, rgba(196, 215, 226, 0.42));
  border-radius: var(--radius-md, 8px);
  color: var(--fg-node-foreground, var(--text, #ecf8ff));
  background: var(--graph-node-bg, rgba(17, 19, 40, 0.7));
  box-shadow:
    var(--graph-node-shadow, 0 18px 40px rgba(0, 0, 0, 0.34)),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
  pointer-events: auto;
  transform-origin: top left;
  user-select: none;
  touch-action: none;
  font-size: calc(16px * var(--fg-font-scale, 1));
  line-height: normal;
}
.${GRAPH_CLASS.compactNode} {
  width: ${GRAPH_LAYOUT_CSS.compactNodeWidth};
}
.${GRAPH_CLASS.terminalNode} {
  width: ${GRAPH_LAYOUT_CSS.terminalNodeWidth};
}
.${GRAPH_CLASS.coloredNode} {
  border-color: color-mix(
    in srgb,
    var(${GRAPH_STYLE_PROPERTIES.nodeAccent}) 62%,
    var(--fg-node-accent-border, white)
  );
  background: linear-gradient(
    180deg,
    color-mix(
      in srgb,
      var(${GRAPH_STYLE_PROPERTIES.nodeAccent}) 26%,
      var(--fg-node-accent-gloss, rgba(255, 255, 255, 0.04))
    ),
    color-mix(in srgb, var(${GRAPH_STYLE_PROPERTIES.nodeAccent}) 14%, var(--fg-node-accent-base, rgba(9, 12, 18, 0.98)))
  );
}
.${GRAPH_CLASS.node}.${GRAPH_CLASS.selected} {
  outline: none;
  border-color: var(--fg-node-selected-border, var(--accent, #61f3ff));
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
  color: var(--fg-node-foreground, var(--text, #ecf8ff));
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
  color: var(--fg-node-foreground, var(--text, #ecf8ff));
  font: calc(9.28px * var(--fg-font-scale, 1))/1 var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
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
  font: calc(10px * var(--fg-font-scale, 1))/1 var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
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
  font: calc(9px * var(--fg-font-scale, 1))/calc(12px * var(--fg-font-scale, 1))
    var(--fg-font, "Bahnschrift", "Trebuchet MS", sans-serif);
  color: var(--fg-node-foreground, var(--text, #ecf8ff));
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

`;
