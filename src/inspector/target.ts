import { ELEMENT_KIND, type ElementTarget } from "../contracts/document.js";
import { type DocumentSnapshot } from "../editing/types.js";
import { getDocumentIndex } from "../core/indexes.js";
import { INSPECTOR_MODE, type ResolvedTarget, type InspectorControllerOptions } from "./types.js";

/** Resolves the selected authored target, preserving unknown definitions. */
export function resolveTarget(
  snapshot: DocumentSnapshot,
  mode: InspectorControllerOptions["target"],
  explicit?: ElementTarget,
): ResolvedTarget {
  const document = snapshot.document,
    selection = snapshot.selection;
  const target =
    explicit ??
    (mode === INSPECTOR_MODE.document
      ? ({ kind: ELEMENT_KIND.document } as const)
      : (selection.primary ?? selection.targets[0] ?? ({ kind: ELEMENT_KIND.document } as const)));
  if (target.kind === ELEMENT_KIND.document) {
    return { target, entity: document, fields: snapshot.schema.fields, label: "Document", unknown: false };
  }

  const index = getDocumentIndex(snapshot.schema, document);
  const entity = index.entity(target);
  // A selection can refer to an element removed from the current document. Fall back to the document fields.
  if (!entity) {
    return {
      target: { kind: ELEMENT_KIND.document },
      entity: document,
      fields: snapshot.schema.fields,
      label: "Document",
      unknown: false,
    };
  }

  const definition = index.definition(target);
  const label =
    "label" in entity && typeof entity.label === "string" && entity.label
      ? entity.label
      : (definition?.label ?? ("type" in entity ? entity.type : "Document"));

  return { target, entity, fields: definition?.fields ?? [], definition, label, unknown: !definition };
}
