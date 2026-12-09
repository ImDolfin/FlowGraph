import {
  AUTHORED_PROPERTY,
  ELEMENT_KIND,
  type BlockDocument,
  type ConnectionDocument,
  type EditorDocument,
  type EditorSelection,
  type ElementTarget,
  type IdentifiedElementKind,
  type NodeDocument,
} from "../contracts/document.js";
import { FLOW_GRAPH_ERROR_CODES, FlowGraphError } from "../contracts/error.js";
import { clone, elementIdentityKey, selectionFor, type Mutable } from "./data.js";
import type { GraphClipboard, PasteOptions } from "./types.js";

/** Creates a detached clipboard fragment, retaining only connections with both endpoints selected. */
export function copyGraphSelection(document: EditorDocument, selection: EditorSelection): GraphClipboard {
  const normalized = selectionFor(document, clone(selection));
  const nodeIds = new Set(
    normalized.targets
      .filter((target) => target.kind === ELEMENT_KIND.node)
      .map((target) => (AUTHORED_PROPERTY.id in target ? target.id : "")),
  );
  const nodes = document.nodes.filter((node) => nodeIds.has(node.id));
  for (const target of normalized.targets) {
    if (target.kind !== ELEMENT_KIND.connection) {
      continue;
    }

    const connection = document.connections.find((item) => item.id === target.id)!;
    if (!nodeIds.has(connection.source.nodeId) || !nodeIds.has(connection.target.nodeId)) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Copy connections together with both endpoint nodes.");
    }
  }

  const connections = document.connections.filter(
    (connection) => nodeIds.has(connection.source.nodeId) && nodeIds.has(connection.target.nodeId),
  );
  // Blocks already travel with their selected owner and must not be copied twice.
  const owned = new Set(
    [...nodes, ...connections].flatMap((owner) =>
      Object.values(owner.blocks)
        .flat()
        .map((block) => block.id),
    ),
  );
  const blockIds = new Set(
    normalized.targets
      .filter((target) => target.kind === ELEMENT_KIND.block && !owned.has(target.id))
      .map((target) => (AUTHORED_PROPERTY.id in target ? target.id : "")),
  );
  const blocks = [...document.nodes, ...document.connections]
    .flatMap((owner) => Object.values(owner.blocks).flat())
    .filter((block) => blockIds.has(block.id));

  return clone({ nodes, connections, blocks });
}

/** Provides draft operations that must use current transaction state during a paste. */
interface PasteDestination {
  /** Reads the current mutable document. */
  readonly document: () => Mutable<EditorDocument>;
  /** Reserves the next identity of the requested kind. */
  readonly id: (kind: IdentifiedElementKind) => string;
  /** Clears indexes after an element is added. */
  readonly invalidateIndex: () => void;
  /** Resolves a validated standalone block destination. */
  readonly blockSlot: (options: PasteOptions) => Mutable<BlockDocument>[];
  /** Captures the copied owners and authored slot contents for transaction checks. */
  readonly preserved: Map<string, NodeDocument | ConnectionDocument>;
}

/** Inserts a detached clipboard fragment and returns its resulting selection. */
export function pasteGraphClipboard(
  clipboard: GraphClipboard,
  options: PasteOptions,
  destination: PasteDestination,
): EditorSelection {
  const content = clone(clipboard);
  const remap = new Map<string, string>();
  const targets: ElementTarget[] = [];
  // Assign node IDs first so connections can point to their pasted endpoints.
  pasteNodes(content, options, targets, remap, destination);
  pasteConnections(content, options, targets, remap, destination);
  pasteBlocks(content, options, targets, destination);
  return targets.length ? { targets, primary: targets[0]! } : { targets };
}

function pasteNodes(
  content: Mutable<GraphClipboard>,
  options: PasteOptions,
  targets: ElementTarget[],
  remap: Map<string, string>,
  destination: PasteDestination,
): void {
  for (const node of content.nodes) {
    const oldId = node.id;
    node.id = destination.id(ELEMENT_KIND.node);
    // Keep the old-to-new mapping until every copied connection has been rewired.
    remap.set(oldId, node.id);
    if (node.position && options.offset) {
      node.position.x += options.offset.x;
      node.position.y += options.offset.y;
    }

    remapBlocks(node, destination);
    // Save the pasted owner as a baseline for later checks in this same transaction.
    destination.preserved.set(elementIdentityKey(ELEMENT_KIND.node, node.id), clone(node));
    destination.document().nodes.push(node);
    destination.invalidateIndex();
    targets.push({ kind: ELEMENT_KIND.node, id: node.id });
  }
}

function pasteConnections(
  content: Mutable<GraphClipboard>,
  options: PasteOptions,
  targets: ElementTarget[],
  remap: Map<string, string>,
  destination: PasteDestination,
): void {
  for (const connection of content.connections) {
    // Both endpoints must belong to the copied fragment.
    if (!remap.has(connection.source.nodeId) || !remap.has(connection.target.nodeId)) {
      throw new FlowGraphError(
        FLOW_GRAPH_ERROR_CODES.invalidState,
        "Clipboard connections require both endpoints in its node subgraph.",
      );
    }

    connection.id = destination.id(ELEMENT_KIND.connection);
    connection.source.nodeId = remap.get(connection.source.nodeId)!;
    connection.target.nodeId = remap.get(connection.target.nodeId)!;
    if (connection.position && options.offset) {
      connection.position.x += options.offset.x;
      connection.position.y += options.offset.y;
    }

    remapBlocks(connection, destination);
    destination.preserved.set(elementIdentityKey(ELEMENT_KIND.connection, connection.id), clone(connection));
    destination.document().connections.push(connection);
    destination.invalidateIndex();
    targets.push({ kind: ELEMENT_KIND.connection, id: connection.id });
  }
}

function pasteBlocks(
  content: Mutable<GraphClipboard>,
  options: PasteOptions,
  targets: ElementTarget[],
  destination: PasteDestination,
): void {
  if (!content.blocks.length) {
    return;
  }

  const blocks = destination.blockSlot(options);
  for (const block of content.blocks) {
    block.id = destination.id(ELEMENT_KIND.block);
    blocks.push(block);
    destination.invalidateIndex();
    targets.push({ kind: ELEMENT_KIND.block, id: block.id });
  }
}

function remapBlocks(owner: Mutable<NodeDocument | ConnectionDocument>, destination: PasteDestination): void {
  for (const blocks of Object.values(owner.blocks)) {
    for (const block of blocks) {
      block.id = destination.id(ELEMENT_KIND.block);
    }
  }
}
