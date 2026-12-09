import type { JsonPath, JsonValue } from "../contracts/json.js";
import { cloneJson } from "../contracts/serialization.js";

/** Compares detached JSON structurally, retaining exact key case and value types. */
export function equalJson(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }

  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }

  if (Array.isArray(left) !== Array.isArray(right)) {
    return false;
  }

  const a = Object.keys(left),
    b = Object.keys(right);

  // Equal key counts plus an exact match for each key catches extra and missing properties.
  return (
    a.length === b.length &&
    a.every(
      (key) =>
        Object.hasOwn(right, key) &&
        equalJson((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
    )
  );
}

/** Reads an exact own-property path; missing values remain distinct from explicit null. */
export function readPath(root: unknown, path: JsonPath): { found: boolean; value?: JsonValue } {
  let value = root;
  for (const key of path) {
    checkPathKey(value, key);
    // Own-property lookup keeps inherited names from appearing as authored values.
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) {
      return { found: false };
    }

    value = (value as Record<string | number, unknown>)[key];
  }

  return { found: true, value: value as JsonValue };
}

/** Enforces numeric array indices and exact string object keys for both reads and writes. */
export function checkPathKey(container: unknown, key: string | number): void {
  if (typeof key !== "string" && typeof key !== "number") {
    throw new TypeError("Path segments must be strings or array indices.");
  }

  if (typeof key === "number" && (!Number.isSafeInteger(key) || key < 0)) {
    throw new TypeError("Invalid array index.");
  }

  if (container !== null && typeof container === "object" && Array.isArray(container) !== (typeof key === "number")) {
    throw new TypeError("Array paths require numeric indices; object paths require string keys.");
  }
}

/** Writes or removes an exact JSON property, cloning values and refusing incompatible or sparse paths. */
export function writePath(root: unknown, path: JsonPath, value: JsonValue | undefined): void {
  if (!path.length) {
    throw new TypeError("Edit paths must address a property; replace a document through replace().");
  }

  let current = root as Record<string | number, unknown>;
  for (let index = 0; index < path.length; index++) {
    const key = path[index];
    checkPathKey(current, key);
    if (current === null || typeof current !== "object") {
      throw new TypeError("Cannot traverse a scalar path value.");
    }

    // Check each parent before writing the last segment, including array index bounds.
    const last = index === path.length - 1;
    if (Array.isArray(current) && (key as number) > current.length) {
      // Writing at length appends; skipping past it would leave holes that JSON cannot preserve.
      throw new RangeError("Path would create a sparse array.");
    }

    if (last) {
      writePathValue(current, key, value);

      return;
    }

    if (!Object.hasOwn(current, key)) {
      // Removing a missing path is a no-op; writes create only the containers they need.
      if (value === undefined) {
        return;
      }

      // The next path segment tells us whether the missing container must be an array or object.
      Object.defineProperty(current, key, {
        value: typeof path[index + 1] === "number" ? [] : {},
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }

    current = current[key] as Record<string | number, unknown>;
  }
}

function writePathValue(
  current: Record<string | number, unknown>,
  key: string | number,
  value: JsonValue | undefined,
): void {
  if (value === undefined) {
    if (Array.isArray(current) && Object.hasOwn(current, key)) {
      // Splicing keeps the array dense after a removal.
      current.splice(key as number, 1);
    } else {
      delete current[key];
    }
  } else {
    Object.defineProperty(current, key, {
      value: cloneJson(value),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
}
