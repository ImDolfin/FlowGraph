/** Internal ownership helpers. Inputs must already have passed the JSON boundary. */
const ownedFrozen = new WeakSet<object>();

export function isOwnedFrozen(value: object): boolean {
  return ownedFrozen.has(value);
}

export function copyOwned<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Freezes owned JSON, reusing equal branches from the previous immutable version. */
export function shareFrozen<T>(value: T, previous?: T): T {
  if (value === previous) {
    return value;
  }

  if (value === null || typeof value !== "object") {
    return value;
  }

  const compatible =
    previous !== null && typeof previous === "object" && Array.isArray(value) === Array.isArray(previous);
  const keys = Object.keys(value);
  let unchanged = compatible && keys.length === Object.keys(previous!).length;
  for (const key of keys) {
    const record = value as Record<string, unknown>;
    const prior = compatible && Object.hasOwn(previous!, key) ? (previous as Record<string, unknown>)[key] : undefined;
    const shared = shareFrozen(record[key], prior);
    if (shared !== record[key]) {
      Object.defineProperty(record, key, { value: shared, enumerable: true, configurable: true, writable: true });
    }

    if (!compatible || !Object.hasOwn(previous!, key) || shared !== prior) {
      unchanged = false;
    }
  }

  if (unchanged) {
    return previous!;
  }

  ownedFrozen.add(value);

  return Object.freeze(value);
}
