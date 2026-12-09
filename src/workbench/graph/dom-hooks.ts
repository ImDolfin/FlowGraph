/** Data attributes shared by graph rendering, interaction and styles. */
export const GRAPH_DOM_ATTRIBUTES = Object.freeze({
  action: "data-graph-action",
  blockScroll: "data-graph-block-scroll",
  contextMenu: "data-graph-context-menu",
  nodeId: "data-node-id",
  blockId: "data-block-id",
  connectionId: "data-connection-id",
  portId: "data-port-id",
  portDirection: "data-port-direction",
  portsExpanded: "data-ports-expanded",
  tone: "data-tone",
  unsupported: "data-unsupported",
  empty: "data-empty",
  pendingValid: "data-valid",
  nodeBadge: "data-node-badge",
  marquee: "data-graph-marquee",
} as const);

/** Classes shared by rendering, interaction and styles. */
export const GRAPH_DOM_CLASSES = Object.freeze({
  controls: "fg-graph-controls",
  contextMenu: "fg-graph-menu",
  connectionMarkerHit: "fg-connection-marker-hit",
  connectionHovered: "is-hovered",
  pendingSource: "is-pending-source",
  selected: "is-selected",
  portLabel: "fg-port-label",
  portLabelShort: "fg-port-label-short",
  portLabelFull: "fg-port-label-full",
  view: "fg-graph-view",
  renderer: "fg-graph-renderer",
  status: "fg-graph-status",
  marquee: "fg-graph-marquee",
  host: "fg-graph-host",
  surface: "fg-graph-surface",
  viewport: "fg-viewport",
  nodes: "fg-nodes",
  connections: "fg-connections",
  connectionHits: "fg-connection-hits",
  connectionMarkerHits: "fg-connection-marker-hits",
  empty: "fg-graph-empty",
  documentFeedback: "fg-document-feedback",
  node: "fg-node",
  nodeHeader: "fg-node-header",
  nodeTitle: "fg-node-title",
  nodeTitleLine: "fg-node-title-line",
  nodeIdentity: "fg-node-identity",
  nodeFeedbackDot: "fg-node-feedback-dot",
  nodeBody: "fg-node-body",
  nodeMain: "fg-node-main",
  nodeSubtitle: "fg-node-subtitle",
  nodeBadges: "fg-node-badges",
  nodeBlockOverflow: "fg-node-block-overflow",
  nodeFeedback: "fg-node-feedback",
  inputs: "fg-inputs",
  outputs: "fg-outputs",
  portLabelToggle: "fg-port-label-toggle",
  compactNode: "fg-node--compact",
  terminalNode: "fg-node--terminal",
  coloredNode: "fg-node--colored",
  nodeWithoutOutputs: "fg-node-body--no-outputs",
  nodeWithoutInputs: "fg-node-body--no-inputs",
  marked: "is-marked",
  port: "fg-port",
  portRow: "fg-port-row",
  pendingConnection: "fg-pending-connection",
  connection: "fg-connection",
  connectionHit: "fg-connection-hit",
  connectionPath: "fg-connection-path",
  connectionRing: "fg-connection-ring",
  connectionMarkerIcon: "fg-connection-marker-icon",
  connectionCaption: "fg-connection-caption",
  connectionFeedback: "fg-connection-feedback",
  edgeBlocks: "fg-edge-blocks",
  edgeBlockBody: "fg-edge-block-body",
  blockSlots: "fg-block-slots",
  blockSlot: "fg-block-slot",
  slotHeader: "fg-slot-header",
  slotList: "fg-slot-list",
  blockOverflow: "fg-block-overflow",
  blockRow: "fg-block-row",
  blockLabel: "fg-block-label",
  blockFeedback: "fg-block-feedback",
  blockAction: "fg-block-action",
} as const);

/** CSS custom properties set by graph rendering and consumed by the graph stylesheet. */
export const GRAPH_STYLE_PROPERTIES = Object.freeze({
  nodeAccent: "--fg-node-accent",
  visibleBlocks: "--fg-visible-blocks",
  blockRowHeight: "--fg-block-row-height",
} as const);

/** Selectors used by graph event delegation and measured rendering. */
export const GRAPH_DOM_SELECTORS = Object.freeze({
  action: `[${GRAPH_DOM_ATTRIBUTES.action}]`,
  contextMenu: `[${GRAPH_DOM_ATTRIBUTES.contextMenu}]`,
  node: `[${GRAPH_DOM_ATTRIBUTES.nodeId}]`,
  block: `[${GRAPH_DOM_ATTRIBUTES.blockId}]`,
  connection: `[${GRAPH_DOM_ATTRIBUTES.connectionId}]`,
  port: `[${GRAPH_DOM_ATTRIBUTES.portId}]`,
  connectionMarkerHit: `.${GRAPH_DOM_CLASSES.connectionMarkerHit}`,
  pendingSource: `.${GRAPH_DOM_CLASSES.pendingSource}`,
  portLabelText: `.${GRAPH_DOM_CLASSES.portLabelShort},.${GRAPH_DOM_CLASSES.portLabelFull}`,
} as const);

/**
 * Reads a shared attribute from the nearest element carrying it.
 * @param target Element to search from.
 * @param attribute Graph data attribute to find.
 * @returns Attribute value, or undefined when absent.
 */
export function closestGraphAttribute(
  target: Element | null | undefined,
  attribute: (typeof GRAPH_DOM_ATTRIBUTES)[keyof typeof GRAPH_DOM_ATTRIBUTES],
): string | undefined {
  // Match only the attribute name in the selector. Authored IDs may contain selector syntax.
  return target?.closest(`[${attribute}]`)?.getAttribute(attribute) ?? undefined;
}
