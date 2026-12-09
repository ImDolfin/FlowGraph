import { HTML_TAG_NAME, INPUT_TYPE, VALUE_CONTROL_TAG_NAMES } from "./runtime-values.js";
/** Indentation used by editable JSON controls and read-only previews. */
export const JSON_PREVIEW_INDENT = 2;

/** Namespace for SVG elements created in an HTML document. */
export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** Text alignments supported by field metadata and layout headings. */
export const TEXT_ALIGNMENT = Object.freeze({ left: "left", center: "center", right: "right" } as const);

/** One supported metadata text alignment. */
export type TextAlignment = (typeof TEXT_ALIGNMENT)[keyof typeof TEXT_ALIGNMENT];

/** Recognizes supported metadata alignments without coercing the value. */
export function isTextAlignment(value: string): value is TextAlignment {
  return value === TEXT_ALIGNMENT.left || value === TEXT_ALIGNMENT.center || value === TEXT_ALIGNMENT.right;
}

const DOM_ID_RADIX = 36;
const RADIX_FRACTION_PREFIX_LENGTH = "0.".length;
const TEXT_SELECTION_INPUT_TYPES: readonly string[] = [
  INPUT_TYPE.text, INPUT_TYPE.search, INPUT_TYPE.url, INPUT_TYPE.tel, INPUT_TYPE.password,
];

/** Returns the fractional digits of a random value for a short DOM ID suffix. */
export function randomDomIdSuffix(): string {
  return Math.random().toString(DOM_ID_RADIX).slice(RADIX_FRACTION_PREFIX_LENGTH);
}

/** Checks whether the control supports restoring a DOM text selection. */
export function supportsTextSelection(control: HTMLInputElement | HTMLTextAreaElement): boolean {
  return control.tagName === HTML_TAG_NAME.textarea || TEXT_SELECTION_INPUT_TYPES.includes(control.type);
}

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

  // Property checks also work for elements from another document or browser realm.
  const element = target as HTMLElement;

  return (
    element.isContentEditable === true ||
    VALUE_CONTROL_TAG_NAMES.includes(String(element.tagName).toUpperCase())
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
  // If the bounds are reversed, collapse the range to the minimum instead of returning below it.
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

/** Projects provider or command failures without exposing non-error objects. */
export function errorMessage(error: unknown, fallback = "The operation failed."): string {
  return error instanceof Error ? error.message : fallback;
}
