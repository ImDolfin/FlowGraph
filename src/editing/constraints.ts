import { ELEMENT_KIND, type ConnectionDocument, type EditorDocument, type NodeDocument } from "../contracts/document.js";
import { PORT_DIRECTION, type BlockSlotSchema, type EditorSchema } from "../contracts/schema.js";
import { elementIdentityKey, equal } from "./data.js";
import { getDocumentIndex, rulesFor, type DocumentIndex } from "../core/indexes.js";
import { EDIT_ERROR_MESSAGE, FLOW_GRAPH_ERROR_CODES, FlowGraphError } from "../contracts/error.js";

/** Checks structural edits only, without repairing or rejecting unrelated loaded invalid content. */
export function checkEdits(
  before: EditorDocument,
  after: EditorDocument,
  schema: EditorSchema,
  preserved: ReadonlyMap<string, NodeDocument | ConnectionDocument>,
): void {
  const beforeIndex = getDocumentIndex(schema, before),
    afterIndex = getDocumentIndex(schema, after);
  for (const connection of after.connections) {
    // Pasted owners have their own baseline because their new IDs have no match in the old document.
    const old =
      beforeIndex.connection(connection.id) ??
      (preserved.get(elementIdentityKey(ELEMENT_KIND.connection, connection.id)) as ConnectionDocument | undefined);
    // Leave unchanged connections alone, including unsupported data loaded from elsewhere.
    if (
      old &&
      old.type === connection.type &&
      equal(old.source, connection.source) &&
      equal(old.target, connection.target)
    ) {
      continue;
    }

    checkConnection(after, schema, connection, afterIndex);
  }

  for (const owner of [...after.nodes, ...after.connections]) {
    const isNode = afterIndex.node(owner.id) !== undefined;
    const kind = isNode ? ELEMENT_KIND.node : ELEMENT_KIND.connection;
    const old =
      (isNode ? beforeIndex.node(owner.id) : beforeIndex.connection(owner.id)) ??
      preserved.get(elementIdentityKey(kind, owner.id));
    const slots: readonly BlockSlotSchema[] | undefined = isNode
      ? afterIndex.rules(owner.id)?.blockSlots
      : afterIndex.definitions.connection(owner.type)?.blockSlots;
    checkOwnerSlots(owner, old, slots, isNode, afterIndex);
  }
}

function checkEffectEligibility(blocks: NodeDocument["blocks"][string], index: DocumentIndex): void {
  for (const block of blocks) {
    if (index.definitions.block(block.type)?.allowAsEffect !== true) {
      throw new FlowGraphError(
        FLOW_GRAPH_ERROR_CODES.blockIncompatible,
        "Block definition must allow use as an effect for a new connection attachment.",
      );
    }
  }
}

function checkOwnerSlots(
  owner: NodeDocument | ConnectionDocument,
  old: NodeDocument | ConnectionDocument | undefined,
  slots: readonly BlockSlotSchema[] | undefined,
  isNode: boolean,
  index: DocumentIndex,
): void {
  for (const [slotId, blocks] of Object.entries(owner.blocks)) {
    // Compare IDs and types, not positions: reordering an existing block is not a new attachment.
    const prior = old && Object.hasOwn(old.blocks, slotId) ? old.blocks[slotId]! : [];
    // Check new attachments without rejecting older slot contents that the schema no longer knows.
    const changed = blocks.filter((block) => !prior.some((item) => item.id === block.id && item.type === block.type));
    if (!isNode) {
      checkEffectEligibility(changed, index);
    }

    if (!slots) {
      if (!isNode && changed.length) {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownSlot, "New effects require a declared connection block slot.");
      }

      continue;
    }

    const slot = slots.find((item) => item.id === slotId);
    if (changed.length && !slot) {
      // An unknown slot copied with its owner is authored data, not a requested new attachment.
      if (old || !isNode) {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownSlot, EDIT_ERROR_MESSAGE.unknownDestinationSlot);
      }

      continue;
    }

    if (!slot) {
      continue;
    }

    if (changed.length) {
      maximum(blocks.length, slot.maxItems, FLOW_GRAPH_ERROR_CODES.slotFull);
    }

    for (const block of changed) {
      if (!slot.allowedTypes.includes(block.type)) {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.blockIncompatible, "Block type is incompatible with its slot.");
      }
    }
  }
}

/** Checks one route against current rules; unchanged loaded routes are skipped by the transaction-level checker. */
export function checkConnection(
  document: EditorDocument,
  schema: EditorSchema,
  connection: ConnectionDocument,
  index: DocumentIndex = getDocumentIndex(schema, document),
): void {
  if (!index.definitions.connection(connection.type)) {
    return;
  }

  const source = index.node(connection.source.nodeId);
  const target = index.node(connection.target.nodeId);
  if (!source || !target) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownTarget, "A connection needs existing endpoint nodes.");
  }

  const sourceRules = rulesFor(schema, document, source),
    targetRules = rulesFor(schema, document, target);
  // Unknown definitions stay copyable; the integration can report their missing rules.
  if (!sourceRules || !targetRules) {
    return;
  }

  const output = sourceRules.ports.find((item) => item.id === connection.source.portId);
  const input = targetRules.ports.find((item) => item.id === connection.target.portId);
  if (!output || output.direction !== PORT_DIRECTION.output || !input || input.direction !== PORT_DIRECTION.input) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.portIncompatible, EDIT_ERROR_MESSAGE.incompatiblePortDirection);
  }

  if (
    [output, input].some(
      (port) => port.connectionTypes !== undefined && !port.connectionTypes.includes(connection.type),
    )
  ) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.portIncompatible, EDIT_ERROR_MESSAGE.incompatibleConnectionType);
  }

  if (source.id === target.id && !sourceRules.allowSelfConnections) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.selfConnection, EDIT_ERROR_MESSAGE.selfConnectionDisabled);
  }

  const outgoing = index.outgoing(source.id);
  const incoming = index.incoming(target.id);
  maximum(outgoing.length, sourceRules.maxOutgoing);
  maximum(incoming.length, targetRules.maxIncoming);
  maximum(outgoing.filter((item) => item.source.portId === output.id).length, output.maxConnections);
  maximum(incoming.filter((item) => item.target.portId === input.id).length, input.maxConnections);
}

function maximum(
  actual: number,
  limit: number | undefined,
  code: typeof FLOW_GRAPH_ERROR_CODES.slotFull | typeof FLOW_GRAPH_ERROR_CODES.connectionLimit =
    FLOW_GRAPH_ERROR_CODES.connectionLimit,
): void {
  if (limit !== undefined && actual > limit) {
    throw new FlowGraphError(code, EDIT_ERROR_MESSAGE.maximumExceeded);
  }
}
