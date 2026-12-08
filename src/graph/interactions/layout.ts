import type { EditorDocument, Point } from "../../contracts/document.js";

/** Arranges nodes in stable route layers, retaining declared order within each column. */
export function graphLayout(document: EditorDocument): ReadonlyMap<string, Point> {
  const incoming = new Map(document.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(document.nodes.map((node) => [node.id, [] as string[]]));
  for (const connection of document.connections) {
    if (!incoming.has(connection.source.nodeId) || !incoming.has(connection.target.nodeId)) {
      continue;
    }

    incoming.set(connection.target.nodeId, incoming.get(connection.target.nodeId)! + 1);
    outgoing.get(connection.source.nodeId)!.push(connection.target.nodeId);
  }

  const queue = document.nodes.filter((node) => incoming.get(node.id) === 0).map((node) => ({ id: node.id, layer: 0 }));
  if (!queue.length && document.nodes.length) {
    queue.push({ id: document.nodes[0]!.id, layer: 0 });
  }

  const layers = new Map<string, number>();
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index]!;
    if (layers.has(current.id) && layers.get(current.id)! <= current.layer) {
      continue;
    }

    layers.set(current.id, current.layer);
    for (const id of outgoing.get(current.id) ?? []) {
      queue.push({ id, layer: current.layer + 1 });
    }
  }

  const rows = new Map<number, number>();
  return new Map(
    document.nodes.map((node) => {
      const layer = layers.get(node.id) ?? 0,
        row = rows.get(layer) ?? 0;
      rows.set(layer, row + 1);
      return [node.id, { x: 120 + layer * 320, y: 140 + row * 180 }];
    }),
  );
}
