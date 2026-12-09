import type { FieldSchema as EditorFieldSchema } from "../contracts/fields.js";
import { TEXT_ALIGNMENT, type TextAlignment } from "../ui/dom.js";
import { METADATA_NAMES } from "../contracts/metadata.js";
import { getMetadataEntries } from "./metadata.js";
import { type SchemaFieldHorizontalLayout } from "./layout-types.js";

/** Reads a field's width and margins within a horizontal group. */
export function getHorizontalLayout(field: EditorFieldSchema, groupId: string): SchemaFieldHorizontalLayout {
  const metadata = getMetadataEntries(field, METADATA_NAMES.HorizontalGroup).find(
    (entry) => String(entry.values.groupId ?? "").trim() === groupId,
  );

  return {
    width: readNonNegativeNumber(metadata?.values.width),
    marginLeft: readNonNegativeNumber(metadata?.values.marginLeft),
    marginRight: readNonNegativeNumber(metadata?.values.marginRight),
  };
}

/** Read Non Negative Number. */
export function readNonNegativeNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/** Read Finite Number. */
export function readFiniteNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Normalize Title Alignment. */
export function normalizeTitleAlignment(value: unknown): TextAlignment {
  // Accept the authored alignment alias and return its CSS spelling.
  switch (String(value ?? "").toLowerCase()) {
    case "centered":
    case TEXT_ALIGNMENT.center:
      return TEXT_ALIGNMENT.center;
    case TEXT_ALIGNMENT.right:
      return TEXT_ALIGNMENT.right;
    default:
      return TEXT_ALIGNMENT.left;
  }
}
