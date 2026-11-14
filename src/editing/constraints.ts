import type { ConnectionDocument, EditorDocument, NodeDocument } from "../contracts/document.js";
import type { BlockSlotSchema, EditorSchema } from "../contracts/schema.js";
import { equal } from "./data.js";
import { rulesFor } from "./document-draft.js";

/** Checks structural edits only, without repairing or rejecting unrelated loaded invalid content. */
export function checkEdits(before: EditorDocument, after: EditorDocument, schema: EditorSchema, preserved: ReadonlyMap<string, NodeDocument | ConnectionDocument>): void {
  for (const connection of after.connections) {
    const old = before.connections.find(item => item.id === connection.id) ?? preserved.get(connection.id) as ConnectionDocument | undefined;
    if (old && old.type === connection.type && equal(old.source, connection.source) && equal(old.target, connection.target)) continue;
    checkConnection(after, schema, connection);
  }
  for (const owner of [...after.nodes, ...after.connections]) {
    const isNode = after.nodes.some(item => item.id === owner.id);
    const old = [...before.nodes, ...before.connections].find(item => item.id === owner.id) ?? preserved.get(owner.id);
    const slots: readonly BlockSlotSchema[] | undefined = isNode ? rulesFor(schema, after, owner as NodeDocument)?.blockSlots : schema.connections.find(item => item.type === owner.type)?.blockSlots;
    if (!slots) continue;
    for (const [slotId, blocks] of Object.entries(owner.blocks)) {
      const prior = old && Object.hasOwn(old.blocks, slotId) ? old.blocks[slotId]! : [];
      const changed = blocks.filter(block => !prior.some(item => item.id === block.id && item.type === block.type));
      const slot = slots.find(item => item.id === slotId);
      if (changed.length && !slot) {
        // An unknown slot copied with its owner is authored data, not a requested new attachment.
        if (old) throw new TypeError("Unknown destination block slot.");
        continue;
      }
      if (!slot) continue;
      if (changed.length) maximum(blocks.length, slot.maxItems);
      for (const block of changed) {
        if (!slot.allowedTypes.includes(block.type)) throw new TypeError("Block type is incompatible with its slot.");
      }
    }
  }
}

/** Checks one route against current rules; unchanged loaded routes are skipped by the transaction-level checker. */
export function checkConnection(document: EditorDocument, schema: EditorSchema, connection: ConnectionDocument): void {
  if (!schema.connections.some(item => item.type === connection.type)) return;
  const source = document.nodes.find(item => item.id === connection.source.nodeId);
  const target = document.nodes.find(item => item.id === connection.target.nodeId);
  if (!source || !target) throw new TypeError("A connection needs existing endpoint nodes.");
  const sourceRules = rulesFor(schema, document, source), targetRules = rulesFor(schema, document, target);
  // Unknown definitions stay copyable; the integration can report their missing rules.
  if (!sourceRules || !targetRules) return;
  const output = sourceRules.ports.find(item => item.id === connection.source.portId);
  const input = targetRules.ports.find(item => item.id === connection.target.portId);
  if (!output || output.direction !== "output" || !input || input.direction !== "input") throw new TypeError("Connection ports must be an output and input.");
  if ([output, input].some(port => port.connectionTypes !== undefined && !port.connectionTypes.includes(connection.type))) throw new TypeError("Connection type is incompatible with its port.");
  if (source.id === target.id && !sourceRules.allowSelfConnections) throw new TypeError("Self-connections are disabled.");
  const outgoing = document.connections.filter(item => item.source.nodeId === source.id);
  const incoming = document.connections.filter(item => item.target.nodeId === target.id);
  maximum(outgoing.length, sourceRules.maxOutgoing);
  maximum(incoming.length, targetRules.maxIncoming);
  maximum(outgoing.filter(item => item.source.portId === output.id).length, output.maxConnections);
  maximum(incoming.filter(item => item.target.portId === input.id).length, input.maxConnections);
}

function maximum(actual: number, limit: number | undefined): void {
  if (limit !== undefined && actual > limit) throw new TypeError("Schema maximum would be exceeded.");
}
