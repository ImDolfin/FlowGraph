import { AUTHORED_PROPERTY, ELEMENT_KIND, type EditorDocument, type ElementTarget, type Point } from "../contracts/document.js";
import type { DocumentDraft } from "../editing/document-draft.js";
import { hasElementTarget } from "../editing/permissions.js";
import { nodePosition } from "./geometry.js";
import { graphLayout } from "./interactions/layout.js";

/** Command IDs shared by the graph controls and their callers. */
export const GRAPH_ACTIONS = Object.freeze({
  addNode: "add-node",
  fitAll: "fit-all",
  fitSelection: "fit-selection",
  back: "back",
  forward: "forward",
  jump: "jump",
  copy: "copy",
  paste: "paste",
  deleteSelection: "delete-selection",
  mark: "mark",
  clearMarks: "clear-marks",
  layout: "layout",
  clearRecent: "clear-recent",
  resetConnectionPosition: "reset-connection-position",
  reconnect: "reconnect",
} as const);

/** Action IDs dispatched from rendered graph block controls. */
export const GRAPH_BLOCK_ACTIONS = Object.freeze({
  add: "add-block",
  moveUp: "move-block-up",
  moveDown: "move-block-down",
  delete: "delete-block",
} as const);

const REMOVAL_ORDER = { [ELEMENT_KIND.block]: 0, [ELEMENT_KIND.connection]: 1, [ELEMENT_KIND.node]: 2 } as const;

/** Applies one stable route-layer layout through the caller's transaction. */
export function layoutNodes(draft: DocumentDraft, document: EditorDocument): void {
  for (const [id, position] of graphLayout(document)) {
    draft.set({ kind: ELEMENT_KIND.node, id }, [AUTHORED_PROPERTY.position], { x: position.x, y: position.y });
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
    draft.set({ kind: ELEMENT_KIND.node, id: node.id }, [AUTHORED_PROPERTY.position], {
      x: position.x + delta.x,
      y: position.y + delta.y,
    });
  });
}

/** Removes children before owners and tolerates routes removed by an earlier owner deletion. */
export function removeSelection(
  draft: DocumentDraft,
  targets: readonly Exclude<ElementTarget, { kind: typeof ELEMENT_KIND.document }>[],
): void {
  for (const target of [...targets].sort((a, b) => REMOVAL_ORDER[a.kind] - REMOVAL_ORDER[b.kind])) {
    // Check the live draft because an earlier removal can cascade to this target.
    if (hasElementTarget(draft.snapshot.document, target)) {
      draft.remove(target);
    }
  }
}
