import type { EditorDocument, EditorSelection, ElementTarget } from "../contracts/document.js";
import type { EditorSchema } from "../contracts/schema.js";
import { cloneJson, serializeContract } from "../contracts/serialization.js";
import { equalJson as equal } from "../bindings/json-path.js";
import { isOwnedFrozen } from "../core/immutable.js";
import { FlowGraphError } from "../contracts/error.js";
import { isSupportedWireVersion } from "../contracts/version.js";
export { equalJson as equal, readPath as lookup, writePath as write } from "../bindings/json-path.js";

export type Mutable<T> = T extends readonly (infer U)[]
  ? Mutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: Mutable<T[K]> }
    : T;

export function clone<T>(value: T): Mutable<T> {
  return cloneJson(value) as Mutable<T>;
}

export function allElements(document: EditorDocument): readonly { readonly id: string }[] {
  return [
    ...document.nodes,
    ...document.connections,
    ...[...document.nodes, ...document.connections].flatMap((owner) => Object.values(owner.blocks).flat()),
  ];
}

export function targetExists(document: EditorDocument, target: ElementTarget): boolean {
  if (!["document", "node", "connection", "block"].includes(target.kind)) {
    throw new FlowGraphError("unknown-target", "Unknown selection target kind.");
  }

  return targetsFor(document).has(targetKey(target));
}

export function selectionFor(document: EditorDocument, selection: EditorSelection): EditorSelection {
  const available = targetsFor(document),
    seen = new Set<string>();
  const targets = selection.targets.filter((target) => {
    if (!["document", "node", "connection", "block"].includes(target.kind)) {
      throw new FlowGraphError("unknown-target", "Unknown selection target kind.");
    }

    const key = targetKey(target);
    if (!available.has(key) || seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
  const primary = selection.primary && targets.find((target) => equal(target, selection.primary));

  return clone(primary ? { targets, primary } : { targets });
}

const targetSets = new WeakMap<EditorDocument, ReadonlySet<string>>();
function targetsFor(document: EditorDocument): ReadonlySet<string> {
  const cached = Object.isFrozen(document) && targetSets.get(document);
  if (cached) {
    return cached;
  }

  const keys = new Set(["document"]);
  for (const [kind, owners] of [
    ["node", document.nodes],
    ["connection", document.connections],
  ] as const) {
    for (const owner of owners) {
      keys.add(`${kind}:${owner.id}`);
      for (const blocks of Object.values(owner.blocks)) {
        for (const block of blocks) {
          keys.add(`block:${block.id}`);
        }
      }
    }
  }

  if (Object.isFrozen(document)) {
    targetSets.set(document, keys);
  }

  return keys;
}
function targetKey(target: ElementTarget): string {
  return target.kind === "document" ? "document" : `${target.kind}:${target.id}`;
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
    throw new FlowGraphError("invalid-state", error instanceof Error ? error.message : "Invalid contract data.");
  }
}

function checkGraphStructure(schema: EditorSchema, document: EditorDocument): void {
  if (schema.kind !== "schema" || document.kind !== "document" || document.schemaId !== schema.id) {
    throw new FlowGraphError("invalid-state", "Document and schema identities must match.");
  }

  if (
    !Array.isArray(document.nodes) ||
    !Array.isArray(document.connections) ||
    !Array.isArray(schema.nodes) ||
    !Array.isArray(schema.blocks) ||
    !Array.isArray(schema.connections)
  ) {
    throw new FlowGraphError("invalid-state", "Invalid graph structure.");
  }
}

function checkBlockSlots(document: EditorDocument): void {
  for (const owner of [...document.nodes, ...document.connections]) {
    if (!owner.blocks || Array.isArray(owner.blocks) || typeof owner.blocks !== "object") {
      throw new FlowGraphError("invalid-state", "Element block slots must be objects.");
    }

    for (const blocks of Object.values(owner.blocks)) {
      if (!Array.isArray(blocks)) {
        throw new FlowGraphError("invalid-state", "Block slots must contain arrays.");
      }
    }
  }
}

function checkElementValues(document: EditorDocument): void {
  const ids = new Set<string>();
  for (const element of allElements(document)) {
    if (typeof element.id !== "string" || !element.id || ids.has(element.id)) {
      throw new FlowGraphError("invalid-identity", "Element IDs must be nonempty and unique across the document.");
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
      throw new FlowGraphError("invalid-state", "Elements need a type and an object of authored values.");
    }
  }
}

function checkDocumentValues(document: EditorDocument): void {
  if (document.values === null || typeof document.values !== "object" || Array.isArray(document.values)) {
    throw new FlowGraphError("invalid-state", "Document values must be an object.");
  }
}

function checkPositions(document: EditorDocument): void {
  for (const node of document.nodes) {
    if (
      node.position !== null &&
      (typeof node.position !== "object" || typeof node.position.x !== "number" || typeof node.position.y !== "number")
    ) {
      throw new FlowGraphError("invalid-state", "Node positions must be null or numeric points.");
    }
  }

  for (const connection of document.connections) {
    if (!Object.hasOwn(connection, "position") || connection.position === null) {
      continue;
    }

    const position = connection.position;
    if (
      typeof position !== "object" ||
      Array.isArray(position) ||
      !Object.hasOwn(position, "x") ||
      !Object.hasOwn(position, "y") ||
      typeof position.x !== "number" ||
      !Number.isFinite(position.x) ||
      typeof position.y !== "number" ||
      !Number.isFinite(position.y)
    ) {
      throw new FlowGraphError("invalid-state", "Connection positions must be absent, null or finite numeric points.");
    }
  }
}

function checkEndpoints(document: EditorDocument): void {
  for (const connection of document.connections) {
    for (const endpoint of [connection.source, connection.target]) {
      if (!endpoint || typeof endpoint.nodeId !== "string" || typeof endpoint.portId !== "string") {
        throw new FlowGraphError("invalid-state", "Connections need node and port references.");
      }
    }
  }
}
