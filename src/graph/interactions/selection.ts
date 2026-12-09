import { ELEMENT_KIND, type EditorDocument, type EditorSelection, type ElementTarget } from "../../contracts/document.js";

/** Selects or toggles a node while preserving an existing drag group. */
export function nodeSelection(current: EditorSelection, id: string, additive: boolean): EditorSelection {
  const exists = current.targets.some((target) => target.kind === ELEMENT_KIND.node && target.id === id);
  const targets: readonly ElementTarget[] = additive
    ? exists
      ? current.targets.filter((target) => !(target.kind === ELEMENT_KIND.node && target.id === id))
      : [...current.targets, { kind: ELEMENT_KIND.node, id }]
    : exists
      ? current.targets
      : [{ kind: ELEMENT_KIND.node, id }];

  return {
    targets,
    ...(targets.length
      ? { primary: targets.find((target) => target.kind === ELEMENT_KIND.node && target.id === id) ?? targets.at(-1)! }
      : {}),
  };
}

/** Resolves selected nodes and the owning nodes of selected blocks/connections for navigation. */
export function selectedNodeIds(document: EditorDocument, selection: EditorSelection): string[] {
  const ids = new Set<string>();
  const addOwner = (owner: { id: string; source?: { nodeId: string }; target?: { nodeId: string } }): void => {
    if (owner.source && owner.target) {
      ids.add(owner.source.nodeId);
      ids.add(owner.target.nodeId);
    } else {
      ids.add(owner.id);
    }
  };

  for (const target of selection.targets) {
    if (target.kind === ELEMENT_KIND.node) {
      ids.add(target.id);
    } else if (target.kind === ELEMENT_KIND.connection) {
      const connection = document.connections.find((item) => item.id === target.id);
      if (connection) {
        addOwner(connection);
      }
    } else if (target.kind === ELEMENT_KIND.block) {
      const owner = [...document.nodes, ...document.connections].find((item) =>
        Object.values(item.blocks).some((blocks) => blocks.some((block) => block.id === target.id)),
      );
      if (owner) {
        addOwner(owner);
      }
    }
  }

  // Loaded connections can mention missing endpoints. Navigation needs a node it can measure.
  return [...ids].filter((id) => document.nodes.some((node) => node.id === id));
}
