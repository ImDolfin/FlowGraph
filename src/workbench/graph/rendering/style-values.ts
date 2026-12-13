import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES as GRAPH_CLASS, GRAPH_STYLE_PROPERTIES } from "../dom-hooks.js";
import { GRAPH_VISIBLE_BLOCK_LIMIT } from "../presentation.js";

/** Shared graph stylesheet value. */
export const GRAPH_LAYOUT_CSS = {
  nodePadding: "3.84px",
  compactNodeWidth: "102.4px",
  terminalNodeWidth: "89.6px",
  nodeTitleGap: "3.52px",
  nodeIdentityFontSize: "calc(8.96px * var(--fg-font-scale, 1))",
  nodeBodyGap: "4px",
  nodeBodyTopMargin: "3px",
  nodeContentGap: "2px",
  compactDetailFontSize: "calc(8.64px * var(--fg-font-scale, 1))",
  nodeBadgeGap: "0.64px",
  visuallyHiddenBox: "1px",
  feedbackDotSize: "9.92px",
  portRailGap: "6px",
  portToggleCornerRadius: "3px",
  portRowMinimumHeight: "14px",
  portLabelLevel: "2",
  portLabelPadding: "1px 3px",
  portLabelCornerRadius: "3px",
  blockRowHeight: "calc(12px * var(--fg-font-scale, 1) + 1px)",
  blockSlotsMaximumHeight: "72px",
  blockLineHeight: "calc(12px * var(--fg-font-scale, 1))",
  blockOverflowIndent: "9.28px",
  blockDetailFontSize: "calc(8px * var(--fg-font-scale, 1))",
  slotHeaderGap: "3px",
  blockRowGap: "2.88px",
  blockLabelFontSize: "calc(9px * var(--fg-font-scale, 1))",
  blockLabelPadding: "0 0 1px",
  blockActionPadding: "0 2px",
  blockActionSize: "12px",
  blockActionCornerRadius: "3px",
  blockActionLineHeight: "calc(10px * var(--fg-font-scale, 1))",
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
  documentFeedbackFontSize: "calc(11px * var(--fg-font-scale, 1))",
  // Give SVG layers a nonzero viewport while allowing world-space content to overflow.
  viewportLayerSize: "1px",
  nodeTitleFontSize: "calc(11.84px * var(--fg-font-scale, 1))",
  nodeTitleLineHeight: "calc(15.36px * var(--fg-font-scale, 1))",
  inlineMarkerSize: "6.4px",
  nodeBadgeIndent: "2.88px",
  expandedPortLabelLevel: "3",
  selectedConnectionWidth: "4",
  pendingRouteDash: "8 6",
  pendingRingStroke: "2",
  stageGridSize: "28px",
  nodeHorizontalRail: "16px",
} as const;

/** Shared graph stylesheet value. */
export const PORT_CONTROL_SIZE = "12.48px";
/** Shared graph stylesheet value. */
export const PORT_LABEL_TOGGLE_SIZE = "15px";
/** Shared graph stylesheet value. */
export const PORT_LABEL_MAX_WIDTH = "128px";
/** Shared graph stylesheet value. */
export const PORT_LABEL_GAP = "6px";
/** Shared graph stylesheet value. */
export const CONNECTION_STROKE_WIDTH = 2.5;
/** Targets hovered or focused ports on a card with folded labels. */
export const COLLAPSED_PORT_HOVER_SELECTOR =
  `.${GRAPH_CLASS.node}[${GRAPH_DOM_ATTRIBUTES.portsExpanded}="false"] ` + `.${GRAPH_CLASS.portRow}:is(:hover, :focus-within)`;
/** Shared graph stylesheet value. */
export const BLOCK_LIST_HEIGHT =
  `calc(var(${GRAPH_STYLE_PROPERTIES.visibleBlocks}, ${GRAPH_VISIBLE_BLOCK_LIMIT}) * ` +
  `var(${GRAPH_STYLE_PROPERTIES.blockRowHeight}))`;
