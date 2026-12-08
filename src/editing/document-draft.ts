import {
  AUTHORED_PROPERTY,
  DOCUMENT_ID_PATH,
  ELEMENT_KIND,
  type BlockDocument,
  type ConnectionDocument,
  type EditorDocument,
  type EditorSelection,
  type ElementTarget,
  type IdentifiedElementKind,
  type NodeDocument,
  type Point,
  type PortReference,
} from "../contracts/document.js";
import { FIELD_PROPERTY, type FieldSchema } from "../contracts/fields.js";
import type { JsonPath, JsonValue } from "../contracts/json.js";
import type { EditorSchema } from "../contracts/schema.js";
import { getDocumentIndex, getSchemaIndex, rulesFor, type DocumentIndex } from "../core/indexes.js";
import { EDIT_ERROR_MESSAGE, FLOW_GRAPH_ERROR_CODES, FlowGraphError } from "../contracts/error.js";
import { copyOwned, isOwnedFrozen } from "../core/immutable.js";
import { allElements, clone, elementIdentityKey, isElementKind, lookup, selectionFor, write, type Mutable } from "./data.js";
import type { BlockCreationOptions, GraphClipboard, NodeCreationOptions, PasteOptions } from "./types.js";

type OwnerTarget = { readonly kind: typeof ELEMENT_KIND.node | typeof ELEMENT_KIND.connection; readonly id: string };
type Entity = EditorDocument | NodeDocument | ConnectionDocument | BlockDocument;
const STRUCTURAL_PROPERTIES = new Set<string>([
  AUTHORED_PROPERTY.id,
  AUTHORED_PROPERTY.kind,
  AUTHORED_PROPERTY.formatVersion,
  AUTHORED_PROPERTY.schemaId,
  AUTHORED_PROPERTY.nodes,
  AUTHORED_PROPERTY.connections,
  AUTHORED_PROPERTY.blocks,
  AUTHORED_PROPERTY.source,
  AUTHORED_PROPERTY.target,
  AUTHORED_PROPERTY.type,
]);

/** A transaction-scoped editing capability. References expire when its transaction finishes. */
export class DocumentDraft {
  private document: Mutable<EditorDocument>;
  private selection: EditorSelection;
  private active = true;
  private requestedIdentity: string | undefined;
  private readonly reserved = new Set<string>();
  // Owner kind is part of the baseline identity; opaque authored members cannot change that identity.
  private readonly preserved = new Map<string, NodeDocument | ConnectionDocument>();
  private index: DocumentIndex | undefined;

  /** @internal Construct drafts through DocumentModel.transact. */
  constructor(
    private readonly schema: EditorSchema,
    document: EditorDocument,
    selection: EditorSelection,
    private readonly generate: (kind: IdentifiedElementKind, occupied: ReadonlySet<string>) => string,
  ) {
    this.document = isOwnedFrozen(document) ? (copyOwned(document) as Mutable<EditorDocument>) : clone(document);
    this.selection = clone(selection);
  }

  /** Returns detached current candidate data for composing edits. */
  get snapshot(): { readonly document: EditorDocument; readonly selection: EditorSelection } {
    this.checkActive();

    return { document: clone(this.document), selection: clone(this.selection) };
  }

  /** Creates a schema-defined node and applies only its declared defaults. */
  createNode(type: string, options: NodeCreationOptions = {}): string {
    this.checkActive();
    const definition = getSchemaIndex(this.schema).node(type);
    if (!definition) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownDefinition, "Unknown node definition.");
    }

    const node: Mutable<Partial<NodeDocument>> = { id: this.id(ELEMENT_KIND.node, options.id), type, blocks: {} };
    if (Object.hasOwn(options, AUTHORED_PROPERTY.position)) {
      node.position = clone(options.position!);
    }

    if (Object.hasOwn(options, AUTHORED_PROPERTY.label)) {
      node.label = options.label;
    }

    this.defaults(node, definition.fields);
    if (!Object.hasOwn(node, AUTHORED_PROPERTY.values)) {
      node.values = {};
    }

    if (!Object.hasOwn(node, AUTHORED_PROPERTY.position)) {
      node.position = null;
    }

    this.document.nodes.push(node as Mutable<NodeDocument>);
    this.index = undefined;

    return node.id!;
  }

  /** Creates a stable connection; explicit position overrides schema defaults and omission stays automatic unless defaulted.
   * Endpoint compatibility and position shape are checked at transaction commit.
   * @param type Known connection definition key.
   * @param source Detached output node/port reference.
   * @param target Detached input node/port reference.
   * @param options Optional explicit identity and authored world-space position; null selects automatic placement.
   * @returns The new connection's stable authored identity.
   * @throws {Error} If this transaction-scoped draft has expired.
   * @throws {TypeError} If the definition or identity is invalid, or supplied data is not strict JSON.
   */
  createConnection(
    type: string,
    source: PortReference,
    target: PortReference,
    options: { readonly id?: string; readonly position?: Point | null } = {},
  ): string {
    this.checkActive();
    const definition = getSchemaIndex(this.schema).connection(type);
    if (!definition) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownDefinition, EDIT_ERROR_MESSAGE.unknownConnectionDefinition);
    }

    const connection: Mutable<Partial<ConnectionDocument>> = {
      id: this.id(ELEMENT_KIND.connection, options.id),
      type,
      source: clone(source),
      target: clone(target),
      blocks: {},
    };
    if (Object.hasOwn(options, AUTHORED_PROPERTY.position)) {
      connection.position = clone(options.position!);
    }

    this.defaults(connection, definition.fields);
    if (!Object.hasOwn(connection, AUTHORED_PROPERTY.values)) {
      connection.values = {};
    }

    this.document.connections.push(connection as Mutable<ConnectionDocument>);
    this.index = undefined;

    return connection.id!;
  }

  /** Adds a schema-defined block to an owner slot. Order is its position in that slot. */
  createBlock(owner: OwnerTarget, slot: string, type: string, options: BlockCreationOptions = {}): string {
    this.checkActive();
    const definition = getSchemaIndex(this.schema).block(type);
    if (!definition) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownDefinition, "Unknown block definition.");
    }

    const entity = this.owner(owner);
    const rules =
      owner.kind === ELEMENT_KIND.node
        ? rulesFor(this.schema, this.document, entity as NodeDocument)?.blockSlots
        : getSchemaIndex(this.schema).connection(entity.type)?.blockSlots;
    if (!rules?.some((item) => item.id === slot)) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownSlot, "Unknown block slot.");
    }

    const block: Mutable<Partial<BlockDocument>> = { id: this.id(ELEMENT_KIND.block, options.id), type };
    this.defaults(block, definition.fields);
    if (!Object.hasOwn(block, AUTHORED_PROPERTY.values)) {
      block.values = {};
    }

    const blocks = this.slot(entity, slot);
    const index = options.index ?? blocks.length;
    checkIndex(index, blocks.length);
    blocks.splice(index, 0, block as Mutable<BlockDocument>);
    this.index = undefined;

    return block.id!;
  }

  /** Writes an exact own-property path, retaining unrelated and unknown authored content. */
  set(target: ElementTarget, path: JsonPath, value: JsonValue): void {
    this.checkActive();
    if (target.kind === ELEMENT_KIND.document && path.length === DOCUMENT_ID_PATH.length && path[0] === DOCUMENT_ID_PATH[0]) {
      if (typeof value !== "string") {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidIdentity, "Document identity must be a string.");
      }

      this.renameDocument(value);
      return;
    }

    this.checkEditable(target, path);
    write(this.entity(target), path, value);
  }

  /** Changes the document's persistence identity as an explicit undoable edit. */
  renameDocument(id: string): void {
    this.checkActive();
    this.checkEditable({ kind: ELEMENT_KIND.document }, DOCUMENT_ID_PATH, true);
    if (typeof id !== "string" || !id.trim()) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidIdentity, "Document identity must be nonempty.");
    }

    this.requestedIdentity = id.trim();
    this.document.id = this.requestedIdentity;
  }

  /** Removes an exact property; removing an array item compacts that array. */
  unset(target: ElementTarget, path: JsonPath): void {
    this.checkActive();
    this.checkEditable(target, path);
    write(this.entity(target), path, undefined);
  }

  /** Resets one declared field to a cloned default, or removes it when no default is declared. */
  resetField(target: ElementTarget, fieldId: string): void {
    this.checkActive();
    const field = this.fields(target).find((item) => item.id === fieldId);
    if (!field) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownField, "Unknown field.");
    }

    if (Object.hasOwn(field, FIELD_PROPERTY.defaultValue)) {
      this.set(target, field.binding, field.defaultValue!);
    } else {
      this.unset(target, field.binding);
    }
  }

  /** Changes a known definition while preserving all values, slots and stable identity. Policy owns route effects. */
  changeType(target: Exclude<ElementTarget, { kind: typeof ELEMENT_KIND.document }>, type: string): void {
    this.checkActive();
    const schema = getSchemaIndex(this.schema);
    const definition =
      target.kind === ELEMENT_KIND.node
        ? schema.node(type)
        : target.kind === ELEMENT_KIND.block
          ? schema.block(type)
          : schema.connection(type);
    if (!definition) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownDefinition, "Unknown definition.");
    }

    const entity = this.entity(target) as Mutable<NodeDocument | BlockDocument | ConnectionDocument>;
    entity.type = type;
    this.defaults(entity, definition.fields);
  }

  /** Changes both endpoints without replacing the connection or its unknown content. */
  setEndpoints(connectionId: string, source: PortReference, target: PortReference): void {
    this.checkActive();
    const connection = this.entity({ kind: ELEMENT_KIND.connection, id: connectionId }) as Mutable<ConnectionDocument>;
    connection.source = { ...connection.source, ...clone(source) };
    connection.target = { ...connection.target, ...clone(target) };
    this.index = undefined;
  }

  /** Removes an element. Removing a node also removes its incident connections and owned blocks. */
  remove(target: Exclude<ElementTarget, { kind: typeof ELEMENT_KIND.document }>): void {
    this.checkActive();
    this.entity(target);
    if (target.kind === ELEMENT_KIND.node) {
      this.document.nodes = this.document.nodes.filter((item) => item.id !== target.id);
      this.document.connections = this.document.connections.filter(
        (item) => item.source.nodeId !== target.id && item.target.nodeId !== target.id,
      );
    } else if (target.kind === ELEMENT_KIND.connection) {
      this.document.connections = this.document.connections.filter((item) => item.id !== target.id);
    } else {
      const location = this.blockLocation(target.id);
      location.blocks.splice(location.index, 1);
    }

    this.index = undefined;
    this.selection = selectionFor(this.document, this.selection);
  }

  /** Reorders a block within its current named slot, without adding application ordering rules. */
  moveBlock(id: string, index: number): void {
    this.checkActive();
    const location = this.blockLocation(id);
    checkIndex(index, location.blocks.length - 1);
    const [block] = location.blocks.splice(location.index, 1);
    location.blocks.splice(index, 0, block!);
    this.index = undefined;
  }

  /** Sets detached selection references; nonexistent references are discarded. */
  select(selection: EditorSelection): void {
    this.checkActive();
    this.selection = selectionFor(this.document, clone(selection));
  }

  /** Pastes a detached fragment with fresh element IDs; only structural connection endpoints are remapped. */
  paste(clipboard: GraphClipboard, options: PasteOptions = {}): EditorSelection {
    this.checkActive();
    const content = clone(clipboard);
    const remap = new Map<string, string>();
    const targets: ElementTarget[] = [];
    this.pasteNodes(content, options, targets, remap);
    this.pasteConnections(content, options, targets, remap);
    this.pasteBlocks(content, options, targets);
    const selection: EditorSelection = targets.length ? { targets, primary: targets[0]! } : { targets };
    this.select(selection);

    return clone(selection);
  }

  private pasteNodes(
    content: Mutable<GraphClipboard>,
    options: PasteOptions,
    targets: ElementTarget[],
    remap: Map<string, string>,
  ): void {
    for (const node of content.nodes) {
      const oldId = node.id;
      node.id = this.id(ELEMENT_KIND.node);
      remap.set(oldId, node.id);
      if (node.position && options.offset) {
        node.position.x += options.offset.x;
        node.position.y += options.offset.y;
      }

      this.remapBlocks(node);
      this.preserved.set(elementIdentityKey(ELEMENT_KIND.node, node.id), clone(node));
      this.document.nodes.push(node);
      this.index = undefined;
      targets.push({ kind: ELEMENT_KIND.node, id: node.id });
    }
  }

  private pasteConnections(
    content: Mutable<GraphClipboard>,
    options: PasteOptions,
    targets: ElementTarget[],
    remap: Map<string, string>,
  ): void {
    for (const connection of content.connections) {
      // Subgraphs never acquire references to nodes outside the copied fragment.
      if (!remap.has(connection.source.nodeId) || !remap.has(connection.target.nodeId)) {
        throw new FlowGraphError(
          FLOW_GRAPH_ERROR_CODES.invalidState,
          "Clipboard connections require both endpoints in its node subgraph.",
        );
      }

      connection.id = this.id(ELEMENT_KIND.connection);
      connection.source.nodeId = remap.get(connection.source.nodeId)!;
      connection.target.nodeId = remap.get(connection.target.nodeId)!;
      if (connection.position && options.offset) {
        connection.position.x += options.offset.x;
        connection.position.y += options.offset.y;
      }

      this.remapBlocks(connection);
      this.preserved.set(elementIdentityKey(ELEMENT_KIND.connection, connection.id), clone(connection));
      this.document.connections.push(connection);
      this.index = undefined;
      targets.push({ kind: ELEMENT_KIND.connection, id: connection.id });
    }
  }

  private pasteBlocks(content: Mutable<GraphClipboard>, options: PasteOptions, targets: ElementTarget[]): void {
    if (content.blocks.length) {
      if (!options.owner || options.slot === undefined) {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownSlot, "Standalone blocks need a node/connection owner and slot.");
      }

      const owner = this.owner(options.owner);
      const slots =
        options.owner.kind === ELEMENT_KIND.node
          ? rulesFor(this.schema, this.document, owner as NodeDocument)?.blockSlots
          : getSchemaIndex(this.schema).connection(owner.type)?.blockSlots;
      if (!slots?.some((item) => item.id === options.slot)) {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownSlot, EDIT_ERROR_MESSAGE.unknownDestinationSlot);
      }

      const blocks = this.slot(owner, options.slot);
      for (const block of content.blocks) {
        block.id = this.id(ELEMENT_KIND.block);
        blocks.push(block);
        this.index = undefined;
        targets.push({ kind: ELEMENT_KIND.block, id: block.id });
      }
    }
  }

  /** Replaces the candidate with a detached document; policy/history still govern publication. */
  replace(document: EditorDocument): void {
    this.checkActive();
    const detached = clone(document);
    if (detached.id !== this.document.id) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidIdentity, "A transaction cannot change document identity.");
    }

    this.document = detached;
    this.index = undefined;
    this.selection = selectionFor(this.document, this.selection);
  }

  /** @internal Expires this draft and transfers its owned candidate to the model. */
  finish(): {
    document: EditorDocument;
    selection: EditorSelection;
    preserved: ReadonlyMap<string, NodeDocument | ConnectionDocument>;
    requestedIdentity?: string;
  } {
    this.checkActive();
    this.active = false;

    return {
      document: this.document,
      selection: this.selection,
      preserved: new Map(this.preserved),
      ...(this.requestedIdentity === undefined ? {} : { requestedIdentity: this.requestedIdentity }),
    };
  }

  /** @internal Expires a draft without reading or cloning candidate state. */
  discard(): void {
    this.active = false;
  }

  private checkActive(): void {
    if (!this.active) {
      throw new Error("This transaction draft has expired.");
    }
  }

  private id(kind: IdentifiedElementKind, requested?: string): string {
    const occupied = new Set([...this.reserved, ...allElements(this.document).map((item) => item.id)]);
    const id = requested ?? this.generate(kind, occupied);
    if (typeof id !== "string" || !id || occupied.has(id)) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidIdentity, "Element ID must be nonempty and unique.");
    }

    this.reserved.add(id);
    return id;
  }

  private entity(target: ElementTarget): Mutable<Entity> {
    if (!isElementKind(target.kind)) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownTarget, "Unknown target kind.");
    }

    if (target.kind === ELEMENT_KIND.document) {
      return this.document;
    }

    const entity = this.lookupIndex().entity(target) as Mutable<Entity> | undefined;
    if (!entity) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownTarget, "Unknown editing target.");
    }

    return entity;
  }

  private owner(target: OwnerTarget): Mutable<NodeDocument | ConnectionDocument> {
    if (target.kind !== ELEMENT_KIND.node && target.kind !== ELEMENT_KIND.connection) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownTarget, "Blocks require a node or connection owner.");
    }

    return this.entity(target) as Mutable<NodeDocument | ConnectionDocument>;
  }

  private slot(owner: Mutable<NodeDocument | ConnectionDocument>, slot: string): Mutable<BlockDocument>[] {
    if (!Object.hasOwn(owner.blocks, slot)) {
      Object.defineProperty(owner.blocks, slot, { value: [], enumerable: true, writable: true, configurable: true });
    }

    return owner.blocks[slot]!;
  }

  private blockLocation(id: string): { blocks: Mutable<BlockDocument>[]; index: number } {
    const location = this.lookupIndex().blockLocation(id);
    if (!location) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownTarget, "Unknown block target.");
    }

    return { blocks: this.owner(location.owner).blocks[location.slot]!, index: location.index };
  }

  private lookupIndex(): DocumentIndex {
    return (this.index ??= getDocumentIndex(this.schema, this.document));
  }

  private fields(target: ElementTarget): readonly FieldSchema[] {
    this.entity(target);

    return this.lookupIndex().fields(target);
  }

  private checkEditable(target: ElementTarget, path: JsonPath, identityEdit = false): void {
    if (!path.length || (STRUCTURAL_PROPERTIES.has(String(path[0])) && !identityEdit)) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.structuralEdit, "Use structural editing methods for this property.");
    }

    for (const field of this.fields(target)) {
      if (field.readOnly && (isPrefix(path, field.binding) || isPrefix(field.binding, path))) {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.readOnlyField, "Field is read-only.");
      }
    }
  }

  private defaults(entity: object, fields: readonly FieldSchema[]): void {
    // Parent defaults establish containers before child defaults fill their missing authored values.
    for (const field of [...fields].sort((left, right) => left.binding.length - right.binding.length)) {
      if (
        Object.hasOwn(field, FIELD_PROPERTY.defaultValue) &&
        hasTraversableAncestors(entity, field.binding) &&
        !lookup(entity, field.binding).found
      ) {
        if (!field.binding.length || STRUCTURAL_PROPERTIES.has(String(field.binding[0]))) {
          throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.structuralEdit, "Defaults cannot replace structural properties.");
        }

        write(entity, field.binding, field.defaultValue!);
      }
    }
  }

  private remapBlocks(owner: Mutable<NodeDocument | ConnectionDocument>): void {
    for (const blocks of Object.values(owner.blocks)) {
      for (const block of blocks) {
        block.id = this.id(ELEMENT_KIND.block);
      }
    }
  }
}

function hasTraversableAncestors(entity: object, path: JsonPath): boolean {
  for (let length = 1; length < path.length; length++) {
    const ancestor = lookup(entity, path.slice(0, length));
    if (!ancestor.found) {
      return true;
    }

    if (ancestor.value === null || typeof ancestor.value !== "object") {
      return false;
    }
  }

  return true;
}

function isPrefix(left: JsonPath, right: JsonPath): boolean {
  return left.length <= right.length && left.every((part, index) => part === right[index]);
}

function checkIndex(index: number, maximum: number): void {
  if (!Number.isSafeInteger(index) || index < 0 || index > maximum) {
    throw new RangeError("Invalid block index.");
  }
}
