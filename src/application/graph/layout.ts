import type { EditorDocument, Point } from "../../contracts/index.js";

const FALLBACK_NODE_GRID = { columns: 4, origin: 48, columnSpacing: 290, rowSpacing: 260 } as const;

/** Reads an authored position or resolves a deterministic fallback without editing the node. */
export function nodePosition(document: EditorDocument, index: number): Point {
  const authored = document.nodes[index]?.position;
  const { columns, origin, columnSpacing, rowSpacing } = FALLBACK_NODE_GRID;
  return authored ?? {
    x: origin + (index % columns) * columnSpacing,
    y: origin + Math.floor(index / columns) * rowSpacing,
  };
}

const LAYER_GRID = {
  originX: 120,
  originY: 140,
  layerSpacing: 320,
  rowSpacing: 180,
  firstLayer: 0,
  firstRow: 0,
} as const;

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

  const queue: { id: string; layer: number }[] = document.nodes
    .filter((node) => incoming.get(node.id) === 0)
    .map((node) => ({ id: node.id, layer: LAYER_GRID.firstLayer }));
  // Use the first authored node as the starting point when every node has an incoming connection.
  if (!queue.length && document.nodes.length) {
    queue.push({ id: document.nodes[0]!.id, layer: LAYER_GRID.firstLayer });
  }

  const layers = new Map<string, number>();
  // Read the growing queue from the front so all starts compete by distance from layer zero.
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index]!;
    // Only a shorter path can improve a layer assignment, which also bounds walks through cycles.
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
      // Count rows per column while walking document order. Unreachable nodes start at layer zero.
      const layer = layers.get(node.id) ?? LAYER_GRID.firstLayer;
      const row = rows.get(layer) ?? LAYER_GRID.firstRow;
      rows.set(layer, row + 1);
      return [
        node.id,
        { x: LAYER_GRID.originX + layer * LAYER_GRID.layerSpacing, y: LAYER_GRID.originY + row * LAYER_GRID.rowSpacing },
      ];
    }),
  );
}
