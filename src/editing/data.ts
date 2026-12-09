import {
  AUTHORED_PROPERTY,
  ELEMENT_KIND,
  type EditorDocument,
  type EditorSelection,
  type ElementTarget,
  type IdentifiedElementKind,
} from "../contracts/document.js";
import type { EditorSchema } from "../contracts/schema.js";
import { cloneJson, serializeContract } from "../contracts/serialization.js";
import { equalJson as equal } from "../bindings/json-path.js";
import { isOwnedFrozen } from "../core/immutable.js";
import { FLOW_GRAPH_ERROR_CODES, FlowGraphError } from "../contracts/error.js";
import { CONTRACT_KIND, isSupportedWireVersion } from "../contracts/version.js";
export { equalJson as equal, readPath as lookup, writePath as write } from "../bindings/json-path.js";

const ELEMENT_KINDS: readonly unknown[] = Object.values(ELEMENT_KIND);
const ELEMENT_ID_SEPARATOR = ":";
const UNKNOWN_SELECTION_KIND_MESSAGE = "Unknown selection target kind.";

export type Mutable<T> = T extends readonly (infer U)[]
  ? Mutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: Mutable<T[K]> }
    : T;

export function clone<T>(value: T): Mutable<T> {
  return cloneJson(value) as Mutable<T>;
}

/** Builds the lookup key for an identified graph element.
 * @param kind Element kind.
 * @param id Element identity.
 * @returns The kind-qualified element key.
 */
export function elementIdentityKey(kind: IdentifiedElementKind, id: string): string {
  return `${kind}${ELEMENT_ID_SEPARATOR}${id}`;
}

export function allElements(document: EditorDocument): readonly { readonly id: string }[] {
  return [
    ...document.nodes,
    ...document.connections,
    ...[...document.nodes, ...document.connections].flatMap((owner) => Object.values(owner.blocks).flat()),
  ];
}

/** Checks a target kind before looking up its authored element.
 * @param kind Candidate kind.
 * @returns Whether the kind can address an authored element.
 */
export function isElementKind(kind: unknown): kind is ElementTarget["kind"] {
  return ELEMENT_KINDS.includes(kind);
}

export function targetExists(document: EditorDocument, target: ElementTarget): boolean {
  if (!isElementKind(target.kind)) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownTarget, UNKNOWN_SELECTION_KIND_MESSAGE);
  }

  return targetsFor(document).has(targetKey(target));
}

export function selectionFor(document: EditorDocument, selection: EditorSelection): EditorSelection {
  const available = targetsFor(document),
    seen = new Set<string>();
  // Keep the first occurrence of each existing target, preserving the caller's selection order.
  const targets = selection.targets.filter((target) => {
    if (!isElementKind(target.kind)) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.unknownTarget, UNKNOWN_SELECTION_KIND_MESSAGE);
    }

    const key = targetKey(target);
    if (!available.has(key) || seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
  // Keep the primary only when its target survived selection cleanup.
  const primary = selection.primary && targets.find((target) => equal(target, selection.primary));

  return clone(primary ? { targets, primary } : { targets });
}

const targetSets = new WeakMap<EditorDocument, ReadonlySet<string>>();
function targetsFor(document: EditorDocument): ReadonlySet<string> {
  const cached = Object.isFrozen(document) && targetSets.get(document);
  if (cached) {
    return cached;
  }

  const keys = new Set<string>([ELEMENT_KIND.document]);
  for (const [kind, owners] of [
    [ELEMENT_KIND.node, document.nodes],
    [ELEMENT_KIND.connection, document.connections],
  ] as const) {
    for (const owner of owners) {
      keys.add(elementIdentityKey(kind, owner.id));
      for (const blocks of Object.values(owner.blocks)) {
        for (const block of blocks) {
          keys.add(elementIdentityKey(ELEMENT_KIND.block, block.id));
        }
      }
    }
  }

  // Mutable documents may change in place, so only cache immutable snapshots.
  if (Object.isFrozen(document)) {
    targetSets.set(document, keys);
  }

  return keys;
}
function targetKey(target: ElementTarget): string {
  return target.kind === ELEMENT_KIND.document ? ELEMENT_KIND.document : elementIdentityKey(target.kind, target.id);
}

export function checkState(schema: EditorSchema, document: EditorDocument, validatedJson = false): void {
  checkJsonState(schema, document, validatedJson);
  checkGraphStructure(schema, document);
  checkBlockSlots(document);
  checkElementValues(document);
  checkDocumentValues(document);
  checkPositions(document);
  checkEndpoints(document);
}

function checkJsonState(schema: EditorSchema, document: EditorDocument, validatedJson: boolean): void {
  try {
    if (!isOwnedFrozen(schema) && !validatedJson) {
      serializeContract(schema);
    }

    if (!validatedJson) {
      serializeContract(document);
    }

    // Policy decisions were JSON-cloned at the boundary; still check their envelope.
    if (
      validatedJson &&
      (!isSupportedWireVersion(schema.formatVersion) ||
        !isSupportedWireVersion(document.formatVersion) ||
        typeof schema.id !== "string" ||
        !schema.id ||
        typeof document.id !== "string" ||
        !document.id)
    ) {
      throw new TypeError("Invalid contract envelope.");
    }
  } catch (error) {
    throw new FlowGraphError(
      FLOW_GRAPH_ERROR_CODES.invalidState,
      error instanceof Error ? error.message : "Invalid contract data.",
    );
  }
}

function checkGraphStructure(schema: EditorSchema, document: EditorDocument): void {
  if (schema.kind !== CONTRACT_KIND.schema || document.kind !== CONTRACT_KIND.document || document.schemaId !== schema.id) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Document and schema identities must match.");
  }

  if (
    !Array.isArray(document.nodes) ||
    !Array.isArray(document.connections) ||
    !Array.isArray(schema.nodes) ||
    !Array.isArray(schema.blocks) ||
    !Array.isArray(schema.connections)
  ) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Invalid graph structure.");
  }
}

function checkBlockSlots(document: EditorDocument): void {
  for (const owner of [...document.nodes, ...document.connections]) {
    if (!owner.blocks || Array.isArray(owner.blocks) || typeof owner.blocks !== "object") {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Element block slots must be objects.");
    }

    for (const blocks of Object.values(owner.blocks)) {
      if (!Array.isArray(blocks)) {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Block slots must contain arrays.");
      }
    }
  }
}

function checkElementValues(document: EditorDocument): void {
  const ids = new Set<string>();
  for (const element of allElements(document)) {
    if (typeof element.id !== "string" || !element.id || ids.has(element.id)) {
      throw new FlowGraphError(
        FLOW_GRAPH_ERROR_CODES.invalidIdentity,
        "Element IDs must be nonempty and unique across the document.",
      );
    }

    ids.add(element.id);
    const typed = element as { readonly type?: unknown; readonly values?: unknown };
    if (
      typeof typed.type !== "string" ||
      !typed.type ||
      typed.values === null ||
      typeof typed.values !== "object" ||
      Array.isArray(typed.values)
    ) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Elements need a type and an object of authored values.");
    }
  }
}

function checkDocumentValues(document: EditorDocument): void {
  if (document.values === null || typeof document.values !== "object" || Array.isArray(document.values)) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Document values must be an object.");
  }
}

function checkPositions(document: EditorDocument): void {
  for (const node of document.nodes) {
    if (
      node.position !== null &&
      (typeof node.position !== "object" || typeof node.position.x !== "number" || typeof node.position.y !== "number")
    ) {
      throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Node positions must be null or numeric points.");
    }
  }

  for (const connection of document.connections) {
    if (!Object.hasOwn(connection, AUTHORED_PROPERTY.position) || connection.position === null) {
      continue;
    }

    const position = connection.position;
    if (
      typeof position !== "object" ||
      Array.isArray(position) ||
      !Object.hasOwn(position, AUTHORED_PROPERTY.x) ||
      !Object.hasOwn(position, AUTHORED_PROPERTY.y) ||
      typeof position.x !== "number" ||
      !Number.isFinite(position.x) ||
      typeof position.y !== "number" ||
      !Number.isFinite(position.y)
    ) {
      throw new FlowGraphError(
        FLOW_GRAPH_ERROR_CODES.invalidState,
        "Connection positions must be absent, null or finite numeric points.",
      );
    }
  }
}

function checkEndpoints(document: EditorDocument): void {
  for (const connection of document.connections) {
    for (const endpoint of [connection.source, connection.target]) {
      if (!endpoint || typeof endpoint.nodeId !== "string" || typeof endpoint.portId !== "string") {
        throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Connections need node and port references.");
      }
    }
  }
}
