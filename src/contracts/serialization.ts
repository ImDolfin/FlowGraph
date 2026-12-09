import type { JsonObject, JsonValue } from "./json.js";
import { CONTRACT_KIND, isSupportedWireVersion } from "./version.js";
import { RUNTIME_PROPERTY } from "./runtime-values.js";

const ARRAY_INDEX_PATTERN = /^(0|[1-9][0-9]*)$/;

/** Checks strict JSON data without evaluating accessors or converting runtime values. */
export function assertJson(value: unknown, ancestors = new Set<object>()): asserts value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("JSON numbers must be finite.");
    }

    return;
  }

  if (typeof value !== "object") {
    throw new TypeError("Only JSON data can cross the contract boundary.");
  }

  if (ancestors.has(value)) {
    throw new TypeError("JSON data cannot contain cycles.");
  }

  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if ((array && prototype !== Array.prototype) || (!array && prototype !== Object.prototype && prototype !== null)) {
    throw new TypeError("JSON objects must be plain data objects.");
  }

  if (Object.getOwnPropertySymbols(value).length) {
    throw new TypeError("JSON keys must be strings.");
  }

  // Track the current path, allowing shared objects while still rejecting cycles.
  ancestors.add(value);
  try {
    assertJsonMembers(value, ancestors);
  } finally {
    ancestors.delete(value);
  }
}

function assertJsonMembers(value: object, ancestors: Set<object>): void {
  // Inspect descriptors without calling property getters.
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const array = Array.isArray(value);
  if (array) {
    // JSON.stringify turns holes into null, so reject them before a clone changes the data.
    for (let index = 0; index < value.length; index++) {
      if (!Object.hasOwn(descriptors, String(index))) {
        throw new TypeError("JSON arrays cannot be sparse.");
      }
    }
  }

  for (const [key, descriptor] of Object.entries(descriptors)) {
    // Array length is a built-in non-enumerable property, not an authored array item.
    if (array && key === RUNTIME_PROPERTY.arrayLength) {
      continue;
    }

    if (!descriptor.enumerable || !(RUNTIME_PROPERTY.descriptorValue in descriptor)) {
      throw new TypeError("JSON members must be enumerable data properties.");
    }

    // Named properties and non-canonical indices would disappear when an array is serialized.
    if (array && (!ARRAY_INDEX_PATTERN.test(key) || Number(key) >= value.length)) {
      throw new TypeError("JSON arrays cannot contain named properties.");
    }

    assertJson(descriptor.value, ancestors);
  }
}

/** Clones strict JSON data without requiring an envelope; rejects lossy values instead of converting them. */
export function cloneJson<T>(value: T): T {
  assertJson(value);

  return JSON.parse(JSON.stringify(value)) as T;
}

function assertEnvelope(value: JsonValue): asserts value is JsonObject {
  if (value === null || Array.isArray(value) || typeof value !== "object") {
    throw new TypeError("A contract envelope must be an object.");
  }

  const envelope = value as JsonObject;
  if (!isSupportedWireVersion(envelope.formatVersion)) {
    throw new TypeError("Unsupported contract wire version.");
  }

  if (envelope.kind !== CONTRACT_KIND.schema && envelope.kind !== CONTRACT_KIND.document) {
    throw new TypeError("Unknown contract envelope kind.");
  }

  if (typeof envelope.id !== "string" || !envelope.id) {
    throw new TypeError("A contract envelope needs an ID.");
  }
}

/** Serializes strict JSON data after checking envelope kind/ID/version; does not validate schema references. */
export function serializeContract(value: unknown): string {
  assertJson(value);
  assertEnvelope(value);

  return JSON.stringify(value);
}

/** Reads a raw JSON object, checking only JSON integrity and envelope kind/ID/version; retains unknown content. */
export function parseContract(text: string): JsonObject {
  const value: unknown = JSON.parse(text);
  assertJson(value);
  assertEnvelope(value);

  return value;
}
