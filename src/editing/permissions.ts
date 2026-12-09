import {
  ELEMENT_KIND,
  type BlockDocument,
  type EditorDocument,
  type ElementTarget,
  type PortReference,
} from "../contracts/document.js";
import { PORT_DIRECTION, type EditorSchema, type NodeRules, type PortSchema } from "../contracts/schema.js";
import { checkConnection, checkEdits } from "./constraints.js";
import { allElements, checkState, targetExists } from "./data.js";
import { DocumentDraft } from "./document-draft.js";
import { getDocumentIndex, getSchemaIndex } from "../core/indexes.js";
import { canConnect } from "../core/connection.js";
export { canConnect } from "../core/connection.js";
import { EDIT_ERROR_MESSAGE, FLOW_GRAPH_ERROR_CODES, FlowGraphError, type PermissionResult } from "../contracts/error.js";

type BlockOwner = { readonly kind: typeof ELEMENT_KIND.node | typeof ELEMENT_KIND.connection; readonly id: string };

/** Checks whether a stable authored target is present in the supplied document. */
export function hasElementTarget(document: EditorDocument, target: ElementTarget): boolean {
  return targetExists(document, target);
}

/** Tests a generic draft against the same constraints as publication, without history, custom IDs or adapter policy. */
function permits(
  schema: EditorSchema,
  document: EditorDocument,
  edit: (draft: DocumentDraft) => void,
  check?: (candidate: EditorDocument) => void,
): boolean {
  return permission(schema, document, edit, check).ok;
}

function permission(
  schema: EditorSchema,
  document: EditorDocument,
  edit: (draft: DocumentDraft) => void,
  check?: (candidate: EditorDocument) => void,
): PermissionResult {
  // Temporary IDs let the same draft checks run without consuming application IDs.
  const occupied = new Set(allElements(document).map((element) => element.id));
  let next = 0;
  const draft = new DocumentDraft(schema, document, { targets: [] }, (kind) => {
    let id: string;
    do {
      id = `permission-${kind}-${++next}`;
    } while (occupied.has(id));

    occupied.add(id);

    return id;
  });
  try {
    edit(draft);
    const candidate = draft.finish();
    checkState(schema, candidate.document);
    // Run the same structural checks as a real edit against the original and proposed graphs.
    checkEdits(document, candidate.document, schema, candidate.preserved);
    check?.(candidate.document);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof FlowGraphError ? error.code : FLOW_GRAPH_ERROR_CODES.invalidState,
      message: error instanceof Error ? error.message : "The edit is not permitted.",
    };
  } finally {
    draft.discard();
  }
}

/** Resolves a node's full document-scoped rules, falling back to its type definition. */
export function getNodeRules(schema: EditorSchema, document: EditorDocument, nodeId: string): NodeRules | undefined {
  return getDocumentIndex(schema, document).rules(nodeId);
}

/** Checks a new block attachment using declared definitions, effective slots and generic cardinality rules. */
export function canCreateBlock(
  schema: EditorSchema,
  document: EditorDocument,
  owner: BlockOwner,
  slot: string,
  type: string,
): boolean {
  return getCreateBlockPermission(schema, document, owner, slot, type).ok;
}

/** Returns the generic block-attachment permission and a stable reason when disabled. */
export function getCreateBlockPermission(
  schema: EditorSchema,
  document: EditorDocument,
  owner: BlockOwner,
  slot: string,
  type: string,
): PermissionResult {
  return permission(schema, document, (draft) => {
    draft.createBlock(owner, slot, type);
  });
}

/** Tests a copied block set atomically, preserving unknown types when the destination explicitly accepts them. */
export function canPasteBlocks(
  schema: EditorSchema,
  document: EditorDocument,
  owner: BlockOwner,
  slot: string,
  blocks: readonly BlockDocument[],
): boolean {
  return permits(schema, document, (draft) => {
    draft.paste({ nodes: [], connections: [], blocks }, { owner, slot });
  });
}

/** Resolves inputs that permit creating a node and connection atomically, without adapter policy or application IDs. */
export function getCompatibleNodeInputs(
  schema: EditorSchema,
  document: EditorDocument,
  connectionType: string,
  source: PortReference,
  nodeType: string,
): readonly PortSchema[] {
  if (!getSchemaIndex(schema).connection(connectionType) || !getNodeRules(schema, document, source.nodeId)) {
    return [];
  }

  const definition = getSchemaIndex(schema).node(nodeType);
  if (!definition) {
    return [];
  }

  // Test each input with both edits together, including node and port limits.
  return definition.rules.ports.filter(
    (port) =>
      port.direction === PORT_DIRECTION.input &&
      permits(schema, document, (draft) => {
        const nodeId = draft.createNode(nodeType);
        draft.createConnection(connectionType, source, { nodeId, portId: port.id });
      }),
  );
}

/** Checks a named connection or stable-ID reconnection without invoking application policy or mutating authored data. */
export function canCreateConnection(
  schema: EditorSchema,
  document: EditorDocument,
  type: string,
  source: PortReference,
  target: PortReference,
  connectionId?: string,
): boolean {
  return getCreateConnectionPermission(schema, document, type, source, target, connectionId).ok;
}

/** Checks a connection through the draft boundary and reports why a generic edit is disabled. */
export function getCreateConnectionPermission(
  schema: EditorSchema,
  document: EditorDocument,
  type: string,
  source: PortReference,
  target: PortReference,
  connectionId?: string,
): PermissionResult {
  // Unknown loaded endpoints are displayable; new links need schema-owned ports.
  const quick = canConnect(getDocumentIndex(schema, document), type, source, target, connectionId);
  if (!quick.ok) {
    return quick;
  }

  let candidateId: string | undefined = connectionId;

  return permission(
    schema,
    document,
    (draft) => {
      if (connectionId === undefined) {
        candidateId = draft.createConnection(type, source, target);
      } else {
        const existing = document.connections.find((connection) => connection.id === connectionId);
        if (!existing) {
          throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownTarget, EDIT_ERROR_MESSAGE.unknownConnection);
        }

        if (existing.type !== type) {
          draft.changeType({ kind: ELEMENT_KIND.connection, id: connectionId }, type);
        }

        draft.setEndpoints(connectionId, source, target);
      }
    },
    (candidate) => {
      const connection = candidate.connections.find((item) => item.id === candidateId)!;
      checkConnection(candidate, schema, connection);
    },
  );
}
