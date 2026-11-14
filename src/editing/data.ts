import type { EditorDocument, EditorSelection, ElementTarget } from "../contracts/document.js";
import type { JsonPath, JsonValue } from "../contracts/json.js";
import type { EditorSchema } from "../contracts/schema.js";
import { assertJson, serializeContract } from "../contracts/serialization.js";

export type Mutable<T> = T extends readonly (infer U)[] ? Mutable<U>[] : T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;

export function clone<T>(value: T): Mutable<T> {
  assertJson(value);
  return JSON.parse(JSON.stringify(value)) as Mutable<T>;
}

export function equal(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const a = Object.keys(left), b = Object.keys(right);
  return a.length === b.length && a.every(key => Object.hasOwn(right, key) && equal((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]));
}

export function lookup(root: unknown, path: JsonPath): { found: boolean; value?: JsonValue } {
  let value = root;
  for (const key of path) {
    checkKey(value, key);
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return { found: false };
    value = (value as Record<string | number, unknown>)[key];
  }
  return { found: true, value: value as JsonValue };
}

function checkKey(container: unknown, key: string | number): void {
  if (typeof key !== "string" && typeof key !== "number") throw new TypeError("Path segments must be strings or array indices.");
  if (typeof key === "number" && (!Number.isSafeInteger(key) || key < 0)) throw new TypeError("Invalid array index.");
  if (container !== null && typeof container === "object" && Array.isArray(container) !== (typeof key === "number")) {
    throw new TypeError("Array paths require numeric indices; object paths require string keys.");
  }
}

export function write(root: unknown, path: JsonPath, value: JsonValue | undefined): void {
  if (!path.length) throw new TypeError("Edit paths must address a property; replace a document through replace().");
  let current = root as Record<string | number, unknown>;
  for (let index = 0; index < path.length; index++) {
    const key = path[index];
    checkKey(current, key);
    if (current === null || typeof current !== "object") throw new TypeError("Cannot traverse a scalar path value.");
    const last = index === path.length - 1;
    if (Array.isArray(current) && (key as number) > current.length) throw new RangeError("Path would create a sparse array.");
    if (last) {
      if (value === undefined) {
        if (Array.isArray(current) && Object.hasOwn(current, key)) current.splice(key as number, 1);
        else delete current[key];
      } else {
        Object.defineProperty(current, key, { value: clone(value), enumerable: true, configurable: true, writable: true });
      }
      return;
    }
    if (!Object.hasOwn(current, key)) {
      if (value === undefined) return;
      Object.defineProperty(current, key, { value: typeof path[index + 1] === "number" ? [] : {}, enumerable: true, configurable: true, writable: true });
    }
    current = current[key] as Record<string | number, unknown>;
  }
}

export function allElements(document: EditorDocument): readonly { readonly id: string }[] {
  return [...document.nodes, ...document.connections, ...[...document.nodes, ...document.connections].flatMap(owner => Object.values(owner.blocks).flat())];
}

export function targetExists(document: EditorDocument, target: ElementTarget): boolean {
  if (!["document", "node", "connection", "block"].includes(target.kind)) throw new TypeError("Unknown selection target kind.");
  if (target.kind === "document") return true;
  if (target.kind === "node") return document.nodes.some(node => node.id === target.id);
  if (target.kind === "connection") return document.connections.some(connection => connection.id === target.id);
  return [...document.nodes, ...document.connections].some(owner => Object.values(owner.blocks).some(blocks => blocks.some(block => block.id === target.id)));
}

export function selectionFor(document: EditorDocument, selection: EditorSelection): EditorSelection {
  const targets = selection.targets.filter((target, index, all) => targetExists(document, target) && all.findIndex(other => equal(other, target)) === index);
  const primary = selection.primary && targets.find(target => equal(target, selection.primary));
  return clone(primary ? { targets, primary } : { targets });
}

export function checkState(schema: EditorSchema, document: EditorDocument): void {
  serializeContract(schema);
  serializeContract(document);
  if (schema.kind !== "schema" || document.kind !== "document" || document.schemaId !== schema.id) throw new TypeError("Document and schema identities must match.");
  if (!Array.isArray(document.nodes) || !Array.isArray(document.connections) || !Array.isArray(schema.nodes) || !Array.isArray(schema.blocks) || !Array.isArray(schema.connections)) throw new TypeError("Invalid graph structure.");
  const ids = new Set<string>();
  for (const owner of [...document.nodes, ...document.connections]) {
    if (!owner.blocks || Array.isArray(owner.blocks) || typeof owner.blocks !== "object") throw new TypeError("Element block slots must be objects.");
    for (const blocks of Object.values(owner.blocks)) if (!Array.isArray(blocks)) throw new TypeError("Block slots must contain arrays.");
  }
  for (const element of allElements(document)) {
    if (typeof element.id !== "string" || !element.id || ids.has(element.id)) throw new TypeError("Element IDs must be nonempty and unique across the document.");
    ids.add(element.id);
    const typed = element as { readonly type?: unknown; readonly values?: unknown };
    if (typeof typed.type !== "string" || !typed.type || typed.values === null || typeof typed.values !== "object" || Array.isArray(typed.values)) throw new TypeError("Elements need a type and an object of authored values.");
  }
  if (document.values === null || typeof document.values !== "object" || Array.isArray(document.values)) throw new TypeError("Document values must be an object.");
  for (const node of document.nodes) if (node.position !== null && (typeof node.position !== "object" || typeof node.position.x !== "number" || typeof node.position.y !== "number")) throw new TypeError("Node positions must be null or numeric points.");
  for (const connection of document.connections) for (const endpoint of [connection.source, connection.target]) if (!endpoint || typeof endpoint.nodeId !== "string" || typeof endpoint.portId !== "string") throw new TypeError("Connections need node and port references.");
}
