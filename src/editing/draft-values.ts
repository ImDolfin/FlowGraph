import {
  AUTHORED_PROPERTY,
  type ConnectionDocument,
  type NodeDocument,
  type Point,
  type PortReference,
} from "../contracts/document.js";
import { FLOW_GRAPH_ERROR_CODES, FlowGraphError } from "../contracts/error.js";
import { FIELD_PROPERTY, type FieldSchema } from "../contracts/fields.js";
import type { JsonPath } from "../contracts/json.js";
import type { ConnectionSchema, NodeSchema } from "../contracts/schema.js";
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

/** Rejects structural edits and edits overlapping a declared read-only field. */
export function checkEditableFieldPath(path: JsonPath, fields: () => readonly FieldSchema[], identityEdit: boolean): void {
  if (!path.length || (STRUCTURAL_PROPERTIES.has(String(path[0])) && !identityEdit)) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.structuralEdit, "Use structural editing methods for this property.");
  }

  for (const field of fields()) {
    // Block edits to both ancestors and descendants of a read-only field.
    if (field.readOnly && (isPrefix(path, field.binding) || isPrefix(field.binding, path))) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.readOnlyField, "Field is read-only.");
    }
  }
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
