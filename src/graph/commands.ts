import type { EditorDocument, ElementTarget, Point } from "../contracts/document.js";
import type { DocumentDraft } from "../editing/document-draft.js";
import { hasElementTarget } from "../editing/permissions.js";
import { nodePosition } from "./geometry.js";
import { graphLayout } from "./interactions/layout.js";

/** Applies one stable route-layer layout through the caller's transaction. */
export function layoutNodes(draft: DocumentDraft, document: EditorDocument): void {
  for (const [id, position] of graphLayout(document)) {
    draft.set({ kind: "node", id }, ["position"], { x: position.x, y: position.y });
  }
}

/** Moves selected nodes from authored or deterministic display positions. */
export function nudgeNodes(
  draft: DocumentDraft,
  document: EditorDocument,
  ids: ReadonlySet<string>,
  delta: Point,
): void {
  document.nodes.forEach((node, index) => {
    if (!ids.has(node.id)) {
      return;
    }

    const position = nodePosition(document, index);
    draft.set({ kind: "node", id: node.id }, ["position"], { x: position.x + delta.x, y: position.y + delta.y });
  });
}

/** Removes children before owners and tolerates routes removed by an earlier owner deletion. */
export function removeSelection(
  draft: DocumentDraft,
  targets: readonly Exclude<ElementTarget, { kind: "document" }>[],
): void {
  const rank = { block: 0, connection: 1, node: 2 };

  for (const target of [...targets].sort((a, b) => rank[a.kind] - rank[b.kind])) {
    if (hasElementTarget(draft.snapshot.document, target)) {
      draft.remove(target);
    }
  }
}
