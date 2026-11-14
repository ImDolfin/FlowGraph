import type { BlockDocument, EditorDocument, ElementTarget, PortReference } from "../contracts/document.js";
import type { EditorSchema, NodeRules, PortSchema } from "../contracts/schema.js";
import { checkConnection, checkEdits } from "./constraints.js";
import { allElements, checkState, targetExists } from "./data.js";
import { DocumentDraft, rulesFor } from "./document-draft.js";

type BlockOwner = { readonly kind: "node" | "connection"; readonly id: string };

/** Checks whether a stable authored target is present in the supplied document. */
export function hasElementTarget(document: EditorDocument, target: ElementTarget): boolean {
  return targetExists(document, target);
}

/** Tests a generic draft against the same constraints as publication, without history, custom IDs or adapter policy. */
function permits(schema: EditorSchema, document: EditorDocument, edit: (draft: DocumentDraft) => void, check?: (candidate: EditorDocument) => void): boolean {
  const occupied = new Set(allElements(document).map(element => element.id));
  let next = 0;
  const draft = new DocumentDraft(schema, document, { targets: [] }, kind => {
    let id: string;
    do { id = `permission-${kind}-${++next}`; } while (occupied.has(id));
    occupied.add(id);
    return id;
  });
  try {
    edit(draft);
    const candidate = draft.finish();
    checkState(schema, candidate.document);
    checkEdits(document, candidate.document, schema, candidate.preserved);
    check?.(candidate.document);
    return true;
  } catch {
    return false;
  } finally {
    draft.discard();
  }
}

/** Resolves a node's full document-scoped rules, falling back to its type definition. */
export function getNodeRules(schema: EditorSchema, document: EditorDocument, nodeId: string): NodeRules | undefined {
  const node = document.nodes.find(candidate => candidate.id === nodeId);
  return node ? rulesFor(schema, document, node) : undefined;
}

/** Checks a new block attachment using declared definitions, effective slots and generic cardinality rules. */
export function canCreateBlock(schema: EditorSchema, document: EditorDocument, owner: BlockOwner, slot: string, type: string): boolean {
  return permits(schema, document, draft => { draft.createBlock(owner, slot, type); });
}

/** Tests a copied block set atomically, preserving unknown types when the destination explicitly accepts them. */
export function canPasteBlocks(schema: EditorSchema, document: EditorDocument, owner: BlockOwner, slot: string, blocks: readonly BlockDocument[]): boolean {
  return permits(schema, document, draft => { draft.paste({ nodes: [], connections: [], blocks }, { owner, slot }); });
}

/** Resolves inputs that permit creating a node and connection atomically, without adapter policy or application IDs. */
export function getCompatibleNodeInputs(schema: EditorSchema, document: EditorDocument, connectionType: string, source: PortReference, nodeType: string): readonly PortSchema[] {
  if (!schema.connections.some(definition => definition.type === connectionType) || !getNodeRules(schema, document, source.nodeId)) return [];
  const definition = schema.nodes.find(node => node.type === nodeType);
  if (!definition) return [];
  return definition.rules.ports.filter(port => port.direction === "input" && permits(schema, document, draft => {
    const nodeId = draft.createNode(nodeType);
    draft.createConnection(connectionType, source, { nodeId, portId: port.id });
  }));
}

/** Checks a named connection or stable-ID reconnection without invoking application policy or mutating authored data. */
export function canCreateConnection(
  schema: EditorSchema,
  document: EditorDocument,
  type: string,
  source: PortReference,
  target: PortReference,
  connectionId?: string
): boolean {
  // Unknown loaded endpoints are displayable; new links need schema-owned ports.
  if (!schema.connections.some(definition => definition.type === type)
    || !getNodeRules(schema, document, source.nodeId) || !getNodeRules(schema, document, target.nodeId)) return false;
  let candidateId: string | undefined = connectionId;
  return permits(schema, document, draft => {
    if (connectionId === undefined) candidateId = draft.createConnection(type, source, target);
    else {
      const existing = document.connections.find(connection => connection.id === connectionId);
      if (!existing) throw new TypeError("Unknown connection identity.");
      if (existing.type !== type) draft.changeType({ kind: "connection", id: connectionId }, type);
      draft.setEndpoints(connectionId, source, target);
    }
  }, candidate => {
    const connection = candidate.connections.find(item => item.id === candidateId)!;
    checkConnection(candidate, schema, connection);
  });
}
