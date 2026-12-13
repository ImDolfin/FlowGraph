import {
  PORT_DIRECTION,
  type EditorDocument,
  type NodeDocument,
  type Point,
  type EditorSchema,
} from "../../../contracts/index.js";
import type { DocumentSnapshot } from "../../../application/index.js";
import { getDocumentIndex, getNodeRules } from "../../../model/index.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_SELECTORS } from "../dom-hooks.js";
import { nodePosition, worldPoint, type GraphRect } from "../geometry.js";
import type { RouteObstacle } from "../routing.js";
import { orderChildren } from "./dom.js";
import { NodeCard } from "./node-card.js";
import type { GraphScene } from "./scene.js";
import type { GraphRenderView, RenderPort } from "./types.js";

const MEASUREMENT_TOLERANCE = 0.001;

/** One frame's first and final card bounds, including card insertion and removal. */
interface ObstacleChange {
  readonly before?: GraphRect;
  readonly after?: GraphRect;
}

/** Owns retained node cards, port anchors and measured route obstacles. */
export class GraphNodes {
  readonly nodes = new Map<string, NodeCard>();
  readonly bounds = new Map<string, GraphRect>();
  readonly obstacleChanges = new Map<string, ObstacleChange>();
  readonly currentPositions = new Map<string, Point>();
  private readonly expandedPorts = new Set<string>();
  private readonly anchors = new Map<string, Map<string, Point>>();
  private geometryRevision = 0;
  private obstacleRevision = -1;
  private obstacles: readonly RouteObstacle[] = [];
  private readonly basePositions = new Map<string, Point>();
  previewIds = new Set<string>();
  private readonly measureKeys = new Map<string, string>();
  private readonly dirtyMeasurements = new Set<string>();
  private observer: ResizeObserver | null = null;
  private disposed = false;

  /**
   * Connects node measurements to scene updates and scheduled refreshes.
   * @param scene Owning graph scene.
   * @param refresh Reconciles changes to measured cards or surface size.
   * @param invalidateContentBounds Retires bounds when external label visibility changes.
   */
  constructor(
    private readonly scene: GraphScene,
    private readonly refresh: (surfaceChanged: boolean) => void,
    private readonly invalidateContentBounds: () => void,
  ) {}

  /** Requests mask measurements in browsers without resize observation. */
  invalidateUnobservedMask(): void {
    if (!this.observer) {
      this.scene.invalidateMaskSize();
    }
  }

  /** Marks the first bounds changes in this frame. */
  beginFrame(): void {
    this.obstacleChanges.clear();
  }

  /** Updates positions for only the nodes affected by the previous or current preview. */
  movePreviewNodes(view: GraphRenderView): Set<string> {
    const changed = new Set<string>();
    for (const id of new Set([...this.previewIds, ...(view.positions?.keys() ?? [])])) {
      const position = view.positions?.get(id) ?? this.basePositions.get(id);
      if (position && this.moveNode(id, position)) {
        changed.add(id);
      }
    }

    this.previewIds = new Set(view.positions?.keys());
    return changed;
  }

  /** Remeasures dirty cards and adds them to the affected preview set. */
  measurePreview(document: EditorDocument, changed: Set<string>): void {
    for (const id of this.dirtyMeasurements) {
      changed.add(id);
    }

    this.measureNodes(document, this.dirtyMeasurements);
    if (this.dirtyMeasurements.size) {
      const surface = this.scene.surface.getBoundingClientRect();
      for (const id of this.dirtyMeasurements) {
        this.updateLabelMask(id, surface);
      }
    }
    this.dirtyMeasurements.clear();
  }

  /** Reads the cached anchor for internal route planning without copying it. */
  measuredAnchor(nodeId: string, portId: string): Point | undefined {
    return this.anchors.get(nodeId)?.get(portId);
  }

  /** Stops observing node and surface sizes. */
  disconnect(): void {
    this.disposed = true;
    this.observer?.disconnect();
    this.observer = null;
  }

  /** Releases detached card and measurement references. */
  clear(): void {
    this.nodes.clear();
    this.expandedPorts.clear();
    this.bounds.clear();
    this.anchors.clear();
    this.obstacleChanges.clear();
    this.obstacles = [];
  }

  private updateLabelMask(id: string, surface?: DOMRect): void {
    this.scene.updateLabelMask(id, this.nodes.get(id), this.currentPositions.get(id), surface);
  }

  observeSizes(): void {
    const window = this.scene.document.defaultView;
    if (window?.ResizeObserver) {
      this.observer = new window.ResizeObserver((entries) => {
        if (this.disposed) {
          return;
        }

        let surfaceChanged = false;
        for (const entry of entries) {
          if (entry.target === this.scene.surface) {
            this.scene.invalidateMaskSize();
            surfaceChanged = true;
            continue;
          }

          const id = entry.target.getAttribute(GRAPH_DOM_ATTRIBUTES.nodeId);
          if (id !== null) {
            this.dirtyMeasurements.add(id);
          }
        }

        if (surfaceChanged || this.dirtyMeasurements.size) {
          this.refresh(surfaceChanged);
        }
      });
      this.observer.observe(this.scene.surface);
    }
  }

  private pruneNodes(document: EditorDocument): void {
    const nodeIds = new Set(document.nodes.map((node) => node.id));
    for (const [id, card] of this.nodes) {
      if (!nodeIds.has(id)) {
        this.observer?.unobserve(card.element);
        card.element.remove();
        this.nodes.delete(id);
        this.setNodeBounds(id, undefined);
        this.anchors.delete(id);
        this.basePositions.delete(id);
        this.currentPositions.delete(id);
        this.measureKeys.delete(id);
        this.dirtyMeasurements.delete(id);
        this.scene.removeLabelMask(id);
      }
    }
  }

  private updateNode(node: NodeDocument, index: number, snapshot: DocumentSnapshot, view: GraphRenderView): void {
    const { document, schema } = snapshot;
    let card = this.nodes.get(node.id);
    if (!card) {
      card = new NodeCard(
        this.scene.document,
        node.id,
        () => this.cardLayoutChanged(node.id),
        this.expandedPorts.has(node.id),
        () => this.labelPresentationChanged(node.id),
      );
      this.nodes.set(node.id, card);
      this.scene.nodesElement.append(card.element);
      this.observer?.observe(card.element);
    }

    const rules = getNodeRules(schema, document, node.id);
    const ports = this.renderPorts(document, schema, node.id, rules?.ports ?? []);
    const base = nodePosition(document, index),
      position = view.positions?.get(node.id) ?? base;
    this.basePositions.set(node.id, base);
    this.moveNode(node.id, position);
    card.update(node, schema, snapshot.selection, position, ports, rules?.blockSlots ?? [], view);

    if (this.measureKeys.get(node.id) !== card.measureKey) {
      this.dirtyMeasurements.add(node.id);
    }

    this.measureKeys.set(node.id, card.measureKey);
  }

  reconcileNodes(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    const document = snapshot.document;
    this.pruneNodes(document);
    document.nodes.forEach((node, index) => this.updateNode(node, index, snapshot, view));
    orderChildren(
      this.scene.nodesElement,
      document.nodes.map((node) => this.nodes.get(node.id)!.element),
    );

    this.measureNodes(document, this.dirtyMeasurements);
    this.dirtyMeasurements.clear();
    const surface = this.scene.surface.getBoundingClientRect();
    for (const id of this.nodes.keys()) {
      this.updateLabelMask(id, surface);
    }

    this.previewIds = new Set(view.positions?.keys());
  }

  /** Reads measured world bounds after the most recent render. */
  nodeBounds(id: string): GraphRect | null {
    return this.bounds.has(id) ? { ...this.bounds.get(id)! } : null;
  }

  /** Reads a measured named endpoint without treating authored IDs as selectors. */
  portAnchor(nodeId: string, portId: string): Point | null {
    const value = this.anchors.get(nodeId)?.get(portId);
    return value ? { ...value } : null;
  }

  /** Invalidates card geometry after an explicit container resize. */
  invalidateMeasurements(): void {
    this.scene.invalidateMaskSize();
    for (const id of this.nodes.keys()) {
      this.dirtyMeasurements.add(id);
    }
  }

  private cardLayoutChanged(id: string): void {
    if (this.disposed) {
      return;
    }

    if (this.nodes.get(id)?.portsExpanded) {
      this.expandedPorts.add(id);
    } else {
      this.expandedPorts.delete(id);
    }

    this.dirtyMeasurements.add(id);
    this.refresh(false);
  }

  private labelPresentationChanged(id: string): void {
    this.invalidateContentBounds();
    this.updateLabelMask(id);
  }

  private moveNode(id: string, position: Point): boolean {
    const previous = this.currentPositions.get(id);
    if (previous?.x === position.x && previous.y === position.y) {
      return false;
    }

    this.currentPositions.set(id, { ...position });
    const card = this.nodes.get(id);
    if (card) {
      card.element.style.transform = `translate(${position.x}px, ${position.y}px)`;
    }

    // A translation keeps sizes and relative anchors intact, so move the cached geometry with the card.
    this.scene.moveLabelMask(id, position);
    if (previous) {
      const dx = position.x - previous.x,
        dy = position.y - previous.y;
      const bounds = this.bounds.get(id);
      if (bounds) {
        this.setNodeBounds(id, { ...bounds, left: bounds.left + dx, top: bounds.top + dy });
      }

      const anchors = this.anchors.get(id);
      if (anchors) {
        for (const [key, anchor] of anchors) {
          anchors.set(key, { x: anchor.x + dx, y: anchor.y + dy });
        }
      }
    }

    return true;
  }

  private renderPorts(
    document: EditorDocument,
    schema: EditorSchema,
    nodeId: string,
    declared: readonly RenderPort[],
  ): RenderPort[] {
    const ports = new Map(declared.map((port) => [port.id, port]));
    for (const connection of getDocumentIndex(schema, document).incident(nodeId)) {
      for (const [endpoint, direction] of [
        [connection.source, PORT_DIRECTION.output],
        [connection.target, PORT_DIRECTION.input],
      ] as const) {
        // Give retained links an anchor even when their authored port is missing from the schema.
        if (endpoint.nodeId === nodeId && !ports.has(endpoint.portId)) {
          ports.set(endpoint.portId, { id: endpoint.portId, label: endpoint.portId, direction, unsupported: true });
        }
      }
    }

    return [...ports.values()];
  }

  private measureNodes(document: EditorDocument, dirty: ReadonlySet<string>): void {
    if (!dirty.size) {
      return;
    }

    const surface = this.scene.surface.getBoundingClientRect();
    for (const node of document.nodes) {
      if (!dirty.has(node.id)) {
        continue;
      }

      const card = this.nodes.get(node.id)!;
      const rect = card.element.getBoundingClientRect();
      const point = worldPoint({ x: rect.left - surface.left, y: rect.top - surface.top }, this.scene.viewport);
      this.setNodeBounds(node.id, {
        left: point.x,
        top: point.y,
        width: rect.width / this.scene.viewport.scale,
        height: rect.height / this.scene.viewport.scale,
      });
      const anchors = new Map<string, Point>();
      const rules = cardPorts(card);
      for (const port of rules) {
        // Attach at the center height of the outward-facing port edge.
        const portRect = port.getBoundingClientRect();
        const x =
          port.getAttribute(GRAPH_DOM_ATTRIBUTES.portDirection) === PORT_DIRECTION.output ? portRect.right : portRect.left;
        anchors.set(
          port.getAttribute(GRAPH_DOM_ATTRIBUTES.portId)!,
          worldPoint({ x: x - surface.left, y: portRect.top + portRect.height / 2 - surface.top }, this.scene.viewport),
        );
      }

      this.anchors.set(node.id, anchors);
    }
  }

  /** Records actual geometry changes while ignoring measurement rounding noise. */
  private setNodeBounds(id: string, next: GraphRect | undefined): void {
    const previous = this.bounds.get(id);
    if ((previous && next && nearlyEqualRect(previous, next)) || (!previous && !next)) {
      return;
    }

    // Keep an existing card's original bounds for route invalidation when it changes twice in one frame.
    const before = this.obstacleChanges.get(id)?.before ?? previous;
    this.obstacleChanges.set(id, { before, after: next });
    if (next) {
      this.bounds.set(id, next);
    } else {
      this.bounds.delete(id);
    }

    this.geometryRevision++;
  }

  /** Reuses one measured obstacle snapshot for every route in the current geometry revision. */
  routingObstacles(): readonly RouteObstacle[] {
    if (this.obstacleRevision !== this.geometryRevision) {
      this.obstacles = [...this.bounds].map(([id, bounds]) => ({ id, ...bounds }));
      this.obstacleRevision = this.geometryRevision;
    }

    return this.obstacles;
  }
}

function cardPorts(card: NodeCard): HTMLElement[] {
  return [...card.element.querySelectorAll<HTMLElement>(GRAPH_DOM_SELECTORS.port)];
}

/** Treats subpixel measurement noise as the same cached world-space endpoint. */
export function nearlyEqualPoint(left: Point, right: Point): boolean {
  return Math.abs(left.x - right.x) < MEASUREMENT_TOLERANCE && Math.abs(left.y - right.y) < MEASUREMENT_TOLERANCE;
}

/** Compares measured card bounds without invalidating routes for rounding alone. */
function nearlyEqualRect(left: GraphRect, right: GraphRect): boolean {
  return (
    Math.abs(left.left - right.left) < MEASUREMENT_TOLERANCE &&
    Math.abs(left.top - right.top) < MEASUREMENT_TOLERANCE &&
    Math.abs(left.width - right.width) < MEASUREMENT_TOLERANCE &&
    Math.abs(left.height - right.height) < MEASUREMENT_TOLERANCE
  );
}
