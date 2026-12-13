import { FEEDBACK_TONE } from "../../../contracts/index.js";
import { GRAPH_VISIBLE_BLOCK_LIMIT } from "../presentation.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES as GRAPH_CLASS, GRAPH_STYLE_PROPERTIES } from "../dom-hooks.js";
import { GRAPH_LAYOUT_CSS, BLOCK_LIST_HEIGHT } from "./style-values.js";

// Node cards scroll their block summary as a whole. Connection panels can scroll each slot list.
/** Graph blocks stylesheet rules. */
export const GRAPH_BLOCKS_CSS = `.${GRAPH_CLASS.blockSlots} {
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
  color: var(--fg-node-foreground, var(--text, #ecf8ff));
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
  color: var(--fg-button-foreground, var(--text, #ecf8ff));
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
  min-height: var(${GRAPH_STYLE_PROPERTIES.blockRowHeight});
  margin-top: ${GRAPH_LAYOUT_CSS.blockOverflowMargin};
  padding-left: ${GRAPH_LAYOUT_CSS.blockOverflowIndent};
  font-weight: 700;
  color: var(--fg-node-foreground, var(--text, #ecf8ff));
}
`;
