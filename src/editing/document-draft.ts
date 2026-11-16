import type { BlockDocument, ConnectionDocument, EditorDocument, EditorSelection, ElementTarget, NodeDocument, PortReference } from "../contracts/document.js";
import type { FieldSchema } from "../contracts/fields.js";
import type { JsonPath, JsonValue } from "../contracts/json.js";
import type { EditorSchema, NodeRules } from "../contracts/schema.js";
import { allElements, clone, equal, lookup, selectionFor, write, type Mutable } from "./data.js";
import type { BlockCreationOptions, GraphClipboard, NodeCreationOptions, PasteOptions } from "./types.js";

type OwnerTarget = { readonly kind: "node" | "connection"; readonly id: string };
type Entity = EditorDocument | NodeDocument | ConnectionDocument | BlockDocument;
const structural = new Set(["id", "kind", "formatVersion", "schemaId", "nodes", "connections", "blocks", "source", "target", "type"]);

/** A transaction-scoped editing capability. References expire when its transaction finishes. */
export class DocumentDraft {
  private document: Mutable<EditorDocument>;
  private selection: EditorSelection;
  private active = true;
  private requestedIdentity: string | undefined;
  private readonly reserved = new Set<string>();
  private readonly preserved = new Map<string, NodeDocument | ConnectionDocument>();

  /** @internal Construct drafts through DocumentModel.transact. */
  constructor(private readonly schema: EditorSchema, document: EditorDocument, selection: EditorSelection, private readonly generate: (kind: "node" | "block" | "connection", occupied: ReadonlySet<string>) => string) {
    this.document = clone(document);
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
    const definition = this.schema.nodes.find(item => item.type === type);
    if (!definition) throw new TypeError("Unknown node definition.");
    const node: Mutable<Partial<NodeDocument>> = { id: this.id("node", options.id), type, blocks: {} };
    if (Object.hasOwn(options, "position")) node.position = clone(options.position!);
    if (Object.hasOwn(options, "label")) node.label = options.label;
    this.defaults(node, definition.fields);
    if (!Object.hasOwn(node, "values")) node.values = {};
    if (!Object.hasOwn(node, "position")) node.position = null;
    this.document.nodes.push(node as Mutable<NodeDocument>);
    return node.id!;
  }

  /** Creates a stable connection. Endpoint compatibility is checked on the accepted transaction. */
  createConnection(type: string, source: PortReference, target: PortReference, options: { readonly id?: string } = {}): string {
    this.checkActive();
    const definition = this.schema.connections.find(item => item.type === type);
    if (!definition) throw new TypeError("Unknown connection definition.");
    const connection: Mutable<Partial<ConnectionDocument>> = { id: this.id("connection", options.id), type, source: clone(source), target: clone(target), blocks: {} };
    this.defaults(connection, definition.fields);
    if (!Object.hasOwn(connection, "values")) connection.values = {};
    this.document.connections.push(connection as Mutable<ConnectionDocument>);
    return connection.id!;
  }

  /** Adds a schema-defined block to an owner slot. Order is its position in that slot. */
  createBlock(owner: OwnerTarget, slot: string, type: string, options: BlockCreationOptions = {}): string {
    this.checkActive();
    const definition = this.schema.blocks.find(item => item.type === type);
    if (!definition) throw new TypeError("Unknown block definition.");
    const entity = this.owner(owner);
    const rules = owner.kind === "node" ? rulesFor(this.schema, this.document, entity as NodeDocument)?.blockSlots : this.schema.connections.find(item => item.type === entity.type)?.blockSlots;
    if (!rules?.some(item => item.id === slot)) throw new TypeError("Unknown block slot.");
    const block: Mutable<Partial<BlockDocument>> = { id: this.id("block", options.id), type };
    this.defaults(block, definition.fields);
    if (!Object.hasOwn(block, "values")) block.values = {};
    const blocks = this.slot(entity, slot);
    const index = options.index ?? blocks.length;
    checkIndex(index, blocks.length);
    blocks.splice(index, 0, block as Mutable<BlockDocument>);
    return block.id!;
  }

  /** Writes an exact own-property path, retaining unrelated and unknown authored content. */
  set(target: ElementTarget, path: JsonPath, value: JsonValue): void {
    this.checkActive();
    if (target.kind === "document" && path.length === 1 && path[0] === "id") {
      if (typeof value !== "string") throw new TypeError("Document identity must be a string.");
      this.renameDocument(value);
      return;
    }
    this.checkEditable(target, path);
    write(this.entity(target), path, value);
  }

  /** Changes the document's persistence identity as an explicit undoable edit. */
  renameDocument(id: string): void {
    this.checkActive();
    this.checkEditable({ kind: "document" }, ["id"], true);
    if (typeof id !== "string" || !id.trim()) throw new TypeError("Document identity must be nonempty.");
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
    const field = this.fields(target).find(item => item.id === fieldId);
    if (!field) throw new TypeError("Unknown field.");
    if (Object.hasOwn(field, "defaultValue")) this.set(target, field.binding, field.defaultValue!);
    else this.unset(target, field.binding);
  }

  /** Changes a known definition while preserving all values, slots and stable identity. Policy owns route effects. */
  changeType(target: Exclude<ElementTarget, { kind: "document" }>, type: string): void {
    this.checkActive();
    const catalog = target.kind === "node" ? this.schema.nodes : target.kind === "block" ? this.schema.blocks : this.schema.connections;
    const definition = catalog.find(item => item.type === type);
    if (!definition) throw new TypeError("Unknown definition.");
    const entity = this.entity(target) as Mutable<NodeDocument | BlockDocument | ConnectionDocument>;
    entity.type = type;
    this.defaults(entity, definition.fields);
  }

  /** Changes both endpoints without replacing the connection or its unknown content. */
  setEndpoints(connectionId: string, source: PortReference, target: PortReference): void {
    this.checkActive();
    const connection = this.entity({ kind: "connection", id: connectionId }) as Mutable<ConnectionDocument>;
    connection.source = { ...connection.source, ...clone(source) };
    connection.target = { ...connection.target, ...clone(target) };
  }

  /** Removes an element. Removing a node also removes its incident connections and owned blocks. */
  remove(target: Exclude<ElementTarget, { kind: "document" }>): void {
    this.checkActive();
    this.entity(target);
    if (target.kind === "node") {
      this.document.nodes = this.document.nodes.filter(item => item.id !== target.id);
      this.document.connections = this.document.connections.filter(item => item.source.nodeId !== target.id && item.target.nodeId !== target.id);
    } else if (target.kind === "connection") {
      this.document.connections = this.document.connections.filter(item => item.id !== target.id);
    } else {
      const location = this.blockLocation(target.id);
      location.blocks.splice(location.index, 1);
    }
    this.selection = selectionFor(this.document, this.selection);
  }

  /** Reorders a block within its current named slot, without adding application ordering rules. */
  moveBlock(id: string, index: number): void {
    this.checkActive();
    const location = this.blockLocation(id);
    checkIndex(index, location.blocks.length - 1);
    const [block] = location.blocks.splice(location.index, 1);
    location.blocks.splice(index, 0, block!);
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
    for (const node of content.nodes) {
      const oldId = node.id;
      node.id = this.id("node");
      remap.set(oldId, node.id);
      if (node.position && options.offset) {
        node.position.x += options.offset.x;
        node.position.y += options.offset.y;
      }
      this.remapBlocks(node);
      this.preserved.set(node.id, clone(node));
      this.document.nodes.push(node);
      targets.push({ kind: "node", id: node.id });
    }
    for (const connection of content.connections) {
      // Subgraphs never acquire references to nodes outside the copied fragment.
      if (!remap.has(connection.source.nodeId) || !remap.has(connection.target.nodeId)) throw new TypeError("Clipboard connections require both endpoints in its node subgraph.");
      connection.id = this.id("connection");
      connection.source.nodeId = remap.get(connection.source.nodeId)!;
      connection.target.nodeId = remap.get(connection.target.nodeId)!;
      this.remapBlocks(connection);
      this.preserved.set(connection.id, clone(connection));
      this.document.connections.push(connection);
      targets.push({ kind: "connection", id: connection.id });
    }
    if (content.blocks.length) {
      if (!options.owner || options.slot === undefined) throw new TypeError("Standalone blocks need a node/connection owner and slot.");
      const owner = this.owner(options.owner);
      const slots = options.owner.kind === "node" ? rulesFor(this.schema, this.document, owner as NodeDocument)?.blockSlots : this.schema.connections.find(item => item.type === owner.type)?.blockSlots;
      if (!slots?.some(item => item.id === options.slot)) throw new TypeError("Unknown destination block slot.");
      const blocks = this.slot(owner, options.slot);
      for (const block of content.blocks) {
        block.id = this.id("block");
        blocks.push(block);
        targets.push({ kind: "block", id: block.id });
      }
    }
    const selection: EditorSelection = targets.length ? { targets, primary: targets[0]! } : { targets };
    this.select(selection);
    return clone(selection);
  }

  /** Replaces the candidate with a detached document; policy/history still govern publication. */
  replace(document: EditorDocument): void {
    this.checkActive();
    if (document.id !== this.document.id) throw new TypeError("A transaction cannot change document identity.");
    this.document = clone(document);
    this.selection = selectionFor(this.document, this.selection);
  }

  /** @internal Expires this draft and returns its detached candidate. */
  finish(): { document: EditorDocument; selection: EditorSelection; preserved: ReadonlyMap<string, NodeDocument | ConnectionDocument>; requestedIdentity?: string } {
    this.checkActive();
    this.active = false;
    return { document: clone(this.document), selection: clone(this.selection), preserved: new Map(this.preserved), ...(this.requestedIdentity === undefined ? {} : { requestedIdentity: this.requestedIdentity }) };
  }

  /** @internal Expires a draft without reading or cloning candidate state. */
  discard(): void { this.active = false; }

  private checkActive(): void {
    if (!this.active) throw new Error("This transaction draft has expired.");
  }

  private id(kind: "node" | "block" | "connection", requested?: string): string {
    const occupied = new Set([...this.reserved, ...allElements(this.document).map(item => item.id)]);
    const id = requested ?? this.generate(kind, occupied);
    if (typeof id !== "string" || !id || occupied.has(id)) throw new TypeError("Element ID must be nonempty and unique.");
    this.reserved.add(id);
    return id;
  }

  private entity(target: ElementTarget): Mutable<Entity> {
    if (!["document", "node", "connection", "block"].includes(target.kind)) throw new TypeError("Unknown target kind.");
    if (target.kind === "document") return this.document;
    const entity = target.kind === "node" ? this.document.nodes.find(item => item.id === target.id)
      : target.kind === "connection" ? this.document.connections.find(item => item.id === target.id)
      : this.blockLocation(target.id).blocks.find(item => item.id === target.id);
    if (!entity) throw new TypeError("Unknown editing target.");
    return entity;
  }

  private owner(target: OwnerTarget): Mutable<NodeDocument | ConnectionDocument> {
    if (target.kind !== "node" && target.kind !== "connection") throw new TypeError("Blocks require a node or connection owner.");
    return this.entity(target) as Mutable<NodeDocument | ConnectionDocument>;
  }

  private slot(owner: Mutable<NodeDocument | ConnectionDocument>, slot: string): Mutable<BlockDocument>[] {
    if (!Object.hasOwn(owner.blocks, slot)) Object.defineProperty(owner.blocks, slot, { value: [], enumerable: true, writable: true, configurable: true });
    return owner.blocks[slot]!;
  }

  private blockLocation(id: string): { blocks: Mutable<BlockDocument>[]; index: number } {
    for (const owner of [...this.document.nodes, ...this.document.connections]) {
      for (const blocks of Object.values(owner.blocks)) {
        const index = blocks.findIndex(item => item.id === id);
        if (index >= 0) return { blocks, index };
      }
    }
    throw new TypeError("Unknown block target.");
  }

  private fields(target: ElementTarget): readonly FieldSchema[] {
    if (target.kind === "document") return this.schema.fields;
    const entity = this.entity(target) as NodeDocument | BlockDocument | ConnectionDocument;
    const catalog = target.kind === "node" ? this.schema.nodes : target.kind === "block" ? this.schema.blocks : this.schema.connections;
    return catalog.find(item => item.type === entity.type)?.fields ?? [];
  }

  private checkEditable(target: ElementTarget, path: JsonPath, identityEdit = false): void {
    if (!path.length || structural.has(String(path[0])) && !identityEdit) throw new TypeError("Use structural editing methods for this property.");
    for (const field of this.fields(target)) {
      if (field.readOnly && (isPrefix(path, field.binding) || isPrefix(field.binding, path))) throw new TypeError("Field is read-only.");
    }
  }

  private defaults(entity: object, fields: readonly FieldSchema[]): void {
    // Parent defaults establish containers before child defaults fill their missing authored values.
    for (const field of [...fields].sort((left, right) => left.binding.length - right.binding.length)) {
      if (Object.hasOwn(field, "defaultValue") && hasTraversableAncestors(entity, field.binding) && !lookup(entity, field.binding).found) {
        if (!field.binding.length || structural.has(String(field.binding[0]))) throw new TypeError("Defaults cannot replace structural properties.");
        write(entity, field.binding, field.defaultValue!);
      }
    }
  }

  private remapBlocks(owner: Mutable<NodeDocument | ConnectionDocument>): void {
    for (const blocks of Object.values(owner.blocks)) for (const block of blocks) block.id = this.id("block");
  }
}

function hasTraversableAncestors(entity: object, path: JsonPath): boolean {
  for (let length = 1; length < path.length; length++) {
    const ancestor = lookup(entity, path.slice(0, length));
    if (!ancestor.found) return true;
    if (ancestor.value === null || typeof ancestor.value !== "object") return false;
  }
  return true;
}

function isPrefix(left: JsonPath, right: JsonPath): boolean {
  return left.length <= right.length && left.every((part, index) => part === right[index]);
}

function checkIndex(index: number, maximum: number): void {
  if (!Number.isSafeInteger(index) || index < 0 || index > maximum) throw new RangeError("Invalid block index.");
}

export function rulesFor(schema: EditorSchema, document: EditorDocument, node: NodeDocument): NodeRules | undefined {
  if (schema.instanceRules?.documentId === document.id && Object.hasOwn(schema.instanceRules.nodes, node.id)) return schema.instanceRules.nodes[node.id];
  return schema.nodes.find(item => item.type === node.type)?.rules;
}
