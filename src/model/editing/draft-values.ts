import {
  AUTHORED_PROPERTY,
  ELEMENT_KIND,
  FLOW_GRAPH_ERROR_CODES,
  FlowGraphError,
  FIELD_PROPERTY,
  type BlockDocument,
  type BlockSchema,
  type ConnectionDocument,
  type NodeDocument,
  type Point,
  type PortReference,
  type FieldSchema,
  type JsonPath,
  type JsonValue,
  type ConnectionSchema,
  type NodeSchema,
} from "../../contracts/index.js";
import type { DocumentIndex, OwnerTarget } from "../core/indexes.js";
import { clone, lookup, write, type Mutable } from "./data.js";
import type { NodeCreationOptions } from "./types.js";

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

/** Creates authored node values and applies defaults before filling required containers. */
export function createDraftNode(
  id: string,
  type: string,
  options: NodeCreationOptions,
  definition: NodeSchema,
): Mutable<NodeDocument> {
  const node: Mutable<Partial<NodeDocument>> = { id, type, blocks: {} };
  if (Object.hasOwn(options, AUTHORED_PROPERTY.position)) {
    node.position = clone(options.position!);
  }

  if (Object.hasOwn(options, AUTHORED_PROPERTY.label)) {
    node.label = options.label;
  }

  applyDraftDefaults(node, definition.fields);
  if (!Object.hasOwn(node, AUTHORED_PROPERTY.values)) {
    node.values = {};
  }

  if (!Object.hasOwn(node, AUTHORED_PROPERTY.position)) {
    node.position = null;
  }

  return node as Mutable<NodeDocument>;
}

/** Creates detached connection values and applies defaults after an explicit position. */
export function createDraftConnection(
  id: string,
  type: string,
  source: PortReference,
  target: PortReference,
  options: { readonly position?: Point | null },
  definition: ConnectionSchema,
): Mutable<ConnectionDocument> {
  const connection: Mutable<Partial<ConnectionDocument>> = {
    id,
    type,
    source: clone(source),
    target: clone(target),
    blocks: {},
  };
  if (Object.hasOwn(options, AUTHORED_PROPERTY.position)) {
    connection.position = clone(options.position!);
  }

  applyDraftDefaults(connection, definition.fields);
  if (!Object.hasOwn(connection, AUTHORED_PROPERTY.values)) {
    connection.values = {};
  }

  return connection as Mutable<ConnectionDocument>;
}

/** Creates authored block values from the definition's defaults.
 * @param id Stable block identity.
 * @param type Block definition key.
 * @param definition Definition supplying field defaults.
 * @returns Mutable block for the draft.
 * @throws {TypeError} If a declared default has an invalid value or path.
 */
export function createDraftBlock(id: string, type: string, definition: BlockSchema): Mutable<BlockDocument> {
  const block: Mutable<Partial<BlockDocument>> = { id, type };
  applyDraftDefaults(block, definition.fields);
  if (!Object.hasOwn(block, AUTHORED_PROPERTY.values)) {
    block.values = {};
  }

  return block as Mutable<BlockDocument>;
}

/** Requires a slot declared by the draft's effective owner rules.
 * @param index Index of the current draft and effective schema.
 * @param owner Target of the attachment.
 * @param type Definition key of the owner.
 * @param slot Requested slot ID.
 * @param message Error message for the attempted operation.
 * @throws {FlowGraphError} If the slot is undeclared.
 */
export function checkDraftSlot(index: DocumentIndex, owner: OwnerTarget, type: string, slot: string, message: string): void {
  const slots =
    owner.kind === ELEMENT_KIND.node ? index.rules(owner.id)?.blockSlots : index.definitions.connection(type)?.blockSlots;
  if (!slots?.some((item) => item.id === slot)) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownSlot, message);
  }
}

/** Checks editability before writing or removing an authored field.
 * @param path Property path relative to the entity.
 * @param value Authored value or undefined to remove the property.
 * @param fields Resolves the target's declared fields.
 * @param entity Resolves the draft entity to edit.
 * @throws {Error} If the target, path or value is invalid, or the field edit is disallowed.
 */
export function writeDraftField(
  path: JsonPath,
  value: JsonValue | undefined,
  fields: () => readonly FieldSchema[],
  entity: () => object,
): void {
  checkEditableFieldPath(path, fields, false, value === undefined ? entity : undefined);
  write(entity(), path, value);
}

/** Rejects structural edits and edits affecting a declared read-only field.
 * @param path Authored path being edited.
 * @param fields Resolves the target's declared fields after structural checks.
 * @param identityEdit Whether an explicit document rename permits editing the identity.
 * @param removeFrom Resolves the authored entity when removing a property.
 * @throws {FlowGraphError} If the edit affects a structural property or read-only field.
 */
export function checkEditableFieldPath(
  path: JsonPath,
  fields: () => readonly FieldSchema[],
  identityEdit = false,
  removeFrom?: () => object,
): void {
  if (!path.length || (STRUCTURAL_PROPERTIES.has(String(path[0])) && !identityEdit)) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.structuralEdit, "Use structural editing methods for this property.");
  }

  for (const field of fields()) {
    if (
      field.readOnly &&
      (isPrefix(path, field.binding) ||
        isPrefix(field.binding, path) ||
        (removeFrom && shiftsFieldBinding(removeFrom, path, field.binding)))
    ) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.readOnlyField, "Field is read-only.");
    }
  }
}

function shiftsFieldBinding(removeFrom: () => object, path: JsonPath, binding: JsonPath): boolean {
  const parentPath = path.slice(0, -1);
  const removedIndex = path[parentPath.length];
  const boundIndex = binding[parentPath.length];
  if (
    typeof removedIndex !== "number" ||
    typeof boundIndex !== "number" ||
    removedIndex >= boundIndex ||
    !isPrefix(parentPath, binding)
  ) {
    return false;
  }

  const { value: parent } = lookup(removeFrom(), parentPath);
  return Array.isArray(parent) && Object.hasOwn(parent, removedIndex) && boundIndex < parent.length;
}

/** Applies missing defaults while preserving authored values and structural properties. */
export function applyDraftDefaults(entity: object, fields: readonly FieldSchema[]): void {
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

function hasTraversableAncestors(entity: object, path: JsonPath): boolean {
  for (let length = 1; length < path.length; length++) {
    const ancestor = lookup(entity, path.slice(0, length));
    if (!ancestor.found) {
      // The writer can create a missing parent before applying the default.
      return true;
    }

    if (ancestor.value === null || typeof ancestor.value !== "object") {
      return false;
    }
  }

  return true;
}

/** Rejects invalid block insertion and move indices. */
export function checkBlockIndex(index: number, maximum: number): void {
  if (!Number.isSafeInteger(index) || index < 0 || index > maximum) {
    throw new RangeError("Invalid block index.");
  }
}

function isPrefix(left: JsonPath, right: JsonPath): boolean {
  return left.length <= right.length && left.every((part, index) => part === right[index]);
}
