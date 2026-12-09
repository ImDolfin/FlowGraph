import {
  ELEMENT_KIND,
  type BlockDocument,
  type ConnectionDocument,
  type EditorDocument,
  type ElementTarget,
  type NodeDocument,
} from "../contracts/document.js";
import type { FieldSchema } from "../contracts/fields.js";
import type {
  BlockSchema,
  ConnectionSchema,
  EditorSchema,
  ElementSchema,
  NodeRules,
  NodeSchema,
} from "../contracts/schema.js";

/** All entities addressable by a stable editor target. */
export type DocumentEntity = EditorDocument | NodeDocument | ConnectionDocument | BlockDocument;
export type OwnerTarget = { readonly kind: typeof ELEMENT_KIND.node | typeof ELEMENT_KIND.connection; readonly id: string };
/** A block's authored owner, slot and position. */
export interface BlockLocation {
  readonly owner: OwnerTarget;
  readonly slot: string;
  readonly index: number;
}
const empty = Object.freeze([]);

/** Definition lookups for one schema. Duplicate type keys retain the first definition. */
export class SchemaIndex {
  private readonly nodes = new Map<string, NodeSchema>();
  private readonly blocks = new Map<string, BlockSchema>();
  private readonly connections = new Map<string, ConnectionSchema>();
  constructor(readonly schema: EditorSchema) {
    for (const definition of schema.nodes) {
      if (!this.nodes.has(definition.type)) {
        this.nodes.set(definition.type, definition);
      }
    }

    for (const definition of schema.blocks) {
      if (!this.blocks.has(definition.type)) {
        this.blocks.set(definition.type, definition);
      }
    }

    for (const definition of schema.connections) {
      if (!this.connections.has(definition.type)) {
        this.connections.set(definition.type, definition);
      }
    }
  }
  node(type: string): NodeSchema | undefined {
    return this.nodes.get(type);
  }
  block(type: string): BlockSchema | undefined {
    return this.blocks.get(type);
  }
  connection(type: string): ConnectionSchema | undefined {
    return this.connections.get(type);
  }
}

/** Resolved entities, definitions, effective rules and adjacency for one document/schema pair. */
export class DocumentIndex {
  readonly definitions: SchemaIndex;
  private readonly nodes = new Map<string, NodeDocument>();
  private readonly connections = new Map<string, ConnectionDocument>();
  private readonly blocks = new Map<string, BlockDocument>();
  private readonly locations = new Map<string, BlockLocation>();
  private readonly incidents = new Map<string, ConnectionDocument[]>();
  private readonly incomingRoutes = new Map<string, ConnectionDocument[]>();
  private readonly outgoingRoutes = new Map<string, ConnectionDocument[]>();

  constructor(
    readonly schema: EditorSchema,
    readonly document: EditorDocument,
  ) {
    this.definitions = getSchemaIndex(schema);
    for (const node of document.nodes) {
      this.nodes.set(node.id, node);
    }

    // Build both directional and incident lists in one pass for connection checks and deletion.
    for (const connection of document.connections) {
      this.connections.set(connection.id, connection);
      append(this.outgoingRoutes, connection.source.nodeId, connection);
      append(this.incomingRoutes, connection.target.nodeId, connection);
      append(this.incidents, connection.source.nodeId, connection);
      // A self-connection is incident to the same node only once.
      if (connection.target.nodeId !== connection.source.nodeId) {
        append(this.incidents, connection.target.nodeId, connection);
      }
    }

    // A block ID alone is not enough for moving it: retain the owner, slot and array position.
    for (const [kind, owners] of [
      [ELEMENT_KIND.node, document.nodes],
      [ELEMENT_KIND.connection, document.connections],
    ] as const) {
      for (const owner of owners) {
        for (const [slot, blocks] of Object.entries(owner.blocks)) {
          blocks.forEach((block, index) => {
            this.blocks.set(block.id, block);
            this.locations.set(block.id, Object.freeze({ owner: Object.freeze({ kind, id: owner.id }), slot, index }));
          });
        }
      }
    }

    for (const routes of [this.incidents, this.incomingRoutes, this.outgoingRoutes]) {
      for (const value of routes.values()) {
        Object.freeze(value);
      }
    }
  }

  node(id: string): NodeDocument | undefined {
    return this.nodes.get(id);
  }
  connection(id: string): ConnectionDocument | undefined {
    return this.connections.get(id);
  }
  block(id: string): BlockDocument | undefined {
    return this.blocks.get(id);
  }
  entity(target: ElementTarget): DocumentEntity | undefined {
    return target.kind === ELEMENT_KIND.document
      ? this.document
      : target.kind === ELEMENT_KIND.node
        ? this.node(target.id)
        : target.kind === ELEMENT_KIND.connection
          ? this.connection(target.id)
          : target.kind === ELEMENT_KIND.block
            ? this.block(target.id)
            : undefined;
  }
  blockLocation(id: string): BlockLocation | undefined {
    return this.locations.get(id);
  }
  definition(target: ElementTarget): ElementSchema | undefined {
    if (target.kind === ELEMENT_KIND.document) {
      return undefined;
    }

    const entity = this.entity(target) as NodeDocument | ConnectionDocument | BlockDocument | undefined;

    return !entity
      ? undefined
      : target.kind === ELEMENT_KIND.node
        ? this.definitions.node(entity.type)
        : target.kind === ELEMENT_KIND.connection
          ? this.definitions.connection(entity.type)
          : this.definitions.block(entity.type);
  }
  fields(target: ElementTarget): readonly FieldSchema[] {
    return target.kind === ELEMENT_KIND.document ? this.schema.fields : (this.definition(target)?.fields ?? empty);
  }
  rules(nodeId: string): NodeRules | undefined {
    const node = this.node(nodeId);

    return node && rulesFor(this.schema, this.document, node);
  }
  incident(nodeId: string): readonly ConnectionDocument[] {
    return this.incidents.get(nodeId) ?? empty;
  }
  incoming(nodeId: string): readonly ConnectionDocument[] {
    return this.incomingRoutes.get(nodeId) ?? empty;
  }
  outgoing(nodeId: string): readonly ConnectionDocument[] {
    return this.outgoingRoutes.get(nodeId) ?? empty;
  }
}

// Weak keys let old immutable snapshots and their indexes be collected together.
const schemaIndexes = new WeakMap<EditorSchema, SchemaIndex>();
const documentIndexes = new WeakMap<EditorDocument, WeakMap<EditorSchema, DocumentIndex>>();

/** Memoizes immutable schemas; mutable integration inputs receive a fresh index. */
export function getSchemaIndex(schema: EditorSchema): SchemaIndex {
  if (!Object.isFrozen(schema)) {
    return new SchemaIndex(schema);
  }

  let index = schemaIndexes.get(schema);
  if (!index) {
    schemaIndexes.set(schema, (index = new SchemaIndex(schema)));
  }

  return index;
}

/** Memoizes immutable state identity; callers must not shallow-freeze otherwise mutable inputs. */
export function getDocumentIndex(schema: EditorSchema, document: EditorDocument): DocumentIndex {
  if (!Object.isFrozen(schema) || !Object.isFrozen(document)) {
    return new DocumentIndex(schema, document);
  }

  // The same document can be viewed with different schemas, each with different effective rules.
  let bySchema = documentIndexes.get(document);
  if (!bySchema) {
    documentIndexes.set(document, (bySchema = new WeakMap()));
  }

  let index = bySchema.get(schema);
  if (!index) {
    bySchema.set(schema, (index = new DocumentIndex(schema, document)));
  }

  return index;
}

/** Resolves the full document-scoped override, otherwise the node's type rules. */
export function rulesFor(schema: EditorSchema, document: EditorDocument, node: NodeDocument): NodeRules | undefined {
  if (schema.instanceRules?.documentId === document.id && Object.hasOwn(schema.instanceRules.nodes, node.id)) {
    return schema.instanceRules.nodes[node.id];
  }

  return getSchemaIndex(schema).node(node.type)?.rules;
}

function append(map: Map<string, ConnectionDocument[]>, key: string, value: ConnectionDocument): void {
  const values = map.get(key);
  if (values) {
    values.push(value);
  } else {
    map.set(key, [value]);
  }
}
