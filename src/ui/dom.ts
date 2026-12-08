/** Optional key/value storage supplied by the integrating application. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Recognizes editable controls without ambient DOM constructors. */
export function isTextEditingTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }

  const element = target as HTMLElement;

  return (
    element.isContentEditable === true ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(String(element.tagName).toUpperCase())
  );
}

/** Creates an element in the caller's document realm. */
export function element<K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const value = document.createElement(tag);
  if (className) {
    value.className = className;
  }

  return value;
}

/** Restricts a scalar to an inclusive interval. */
export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

/** Projects provider or command failures without exposing non-error objects. */
export function errorMessage(error: unknown, fallback = "The operation failed."): string {
  return error instanceof Error ? error.message : fallback;
}
