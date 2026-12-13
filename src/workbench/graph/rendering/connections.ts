import type { ConnectionDocument, Point } from "../../../contracts/index.js";
import type { DocumentSnapshot } from "../../../application/index.js";
import { CSS_VALUE } from "../../ui/runtime-values.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES, GRAPH_DOM_SELECTORS } from "../dom-hooks.js";
import { connectionPreviewEnd, intersects } from "../geometry.js";
import { measuredCaptionWidth, ROUTE_OBSTACLE_CLEARANCE, type RoutedConnection } from "../routing.js";
import { ConnectionPainter, type ConnectionElements } from "./connection-painter.js";
import { orderChildren, setText } from "./dom.js";
import type { GraphNodes } from "./nodes.js";
import { sameOptionalPoint, type GraphRoutes, type RouteGeometry } from "./routes.js";
import type { GraphScene } from "./scene.js";
import { SVG_ATTRIBUTE } from "./svg-values.js";
import type { GraphRenderView } from "./types.js";

const CONNECTION_MARKER_RADIUS = { plain: 8, withBlocks: 8.5 } as const;
const PENDING_CONNECTION_STATE = { invalid: "invalid", valid: "valid", neutral: "neutral" } as const;
const PENDING_CONNECTION_TEXT_OFFSET = { x: 12, y: 4 } as const;

/** Reconciles retained connections, hit targets and the in-progress link preview. */
export class GraphConnections {
  /** Retained DOM and current geometry keyed by connection identity. */
  readonly connections = new Map<string, ConnectionElements>();
  private readonly painter: ConnectionPainter;
  private pendingGeometry: RouteGeometry | undefined;

  /**
   * Connects measured endpoints and route planning to the graph scene.
   * @param scene Owning graph scene.
   * @param nodes Provider of measured node and port geometry.
   * @param routes Connection route planner.
   * @param invalidateContentBounds Retires bounds when hover changes caption visibility.
   */
  constructor(
    private readonly scene: GraphScene,
    private readonly nodes: GraphNodes,
    private readonly routes: GraphRoutes,
    invalidateContentBounds: () => void,
  ) {
    this.painter = new ConnectionPainter(scene, invalidateContentBounds, (route, verticalExtent) =>
      measuredCaptionWidth(route, verticalExtent, this.nodes.routingObstacles()),
    );
  }

  /** Updates only connections affected by a moved card or marker. */
  renderPreview(snapshot: DocumentSnapshot, view: GraphRenderView, changed: ReadonlySet<string>): void {
    for (const connection of this.routes.orderedConnections(snapshot.document)) {
      // A moved card can affect a route even when neither endpoint is on that card.
      const elements = this.connections.get(connection.id);
      const cached = elements?.geometry;
      const waypoint = view.connectionPositions?.get(connection.id) ?? connection.position ?? undefined;
      if (
        this.routes.restoredPreviewRoutes ||
        changed.has(connection.source.nodeId) ||
        changed.has(connection.target.nodeId) ||
        (cached && (this.routes.routeAffected(cached) || !sameOptionalPoint(cached.waypoint, waypoint)))
      ) {
        this.updateConnection(connection, snapshot, view, true);
      } else if (elements && cached && this.captionSpaceAffected(elements, cached.route)) {
        this.painter.refitConnectionText(elements, cached.route);
      }
    }

    this.routes.restoredPreviewRoutes = false;
    this.renderPendingSource(view);
    this.renderPending(view);
  }

  private captionSpaceAffected(elements: ConnectionElements, route: RoutedConnection): boolean {
    const changes = this.nodes.obstacleChanges;
    if (!changes.size || route.captionMaxWidth <= 0) {
      return false;
    }

    const verticalExtent = Math.max(elements.captionLayout?.verticalExtent ?? 0, elements.feedbackLayout?.verticalExtent ?? 0);
    // Include cards close enough to narrow text capacity before they overlap the painted label.
    const horizontalExtent = route.captionMaxWidth / 2 + ROUTE_OBSTACLE_CLEARANCE;
    const bounds = {
      left: route.midpoint.x - horizontalExtent,
      top: route.midpoint.y - verticalExtent,
      width: horizontalExtent * 2,
      height: verticalExtent * 2,
    };
    for (const { before, after } of changes.values()) {
      if ((before && intersects(bounds, before)) || (after && intersects(bounds, after))) {
        return true;
      }
    }

    return false;
  }

  /** Drops detached connection and pending route references. */
  clear(): void {
    this.connections.clear();
    this.pendingGeometry = undefined;
  }

  /** Retires fitted text when the caption and feedback typography changes. */
  invalidateTextMeasurements(): void {
    for (const elements of this.connections.values()) {
      elements.captionLayout = undefined;
      elements.feedbackLayout = undefined;
    }
  }

  /** Reconciles rendered links in document order and routes them in stable identity order. */
  reconcileConnections(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    const document = snapshot.document;
    const connectionIds = new Set(document.connections.map((connection) => connection.id));
    for (const [id, element] of this.connections) {
      if (!connectionIds.has(id)) {
        element.element.remove();
        element.hitGroup.remove();
        element.markerHit.remove();
        this.connections.delete(id);
        this.routes.forget(id);
      }
    }

    for (const connection of this.routes.orderedConnections(document)) {
      this.updateConnection(connection, snapshot, view);
    }

    this.routes.restoredPreviewRoutes = false;

    orderChildren(this.scene.routesElement, [
      ...document.connections.map((connection) => this.connections.get(connection.id)!.element),
      this.scene.pending,
    ]);
    // Visible markers take priority over every wide wire target; cards and their labels remain above both.
    orderChildren(this.scene.hitSvgElement, [
      ...document.connections.map((connection) => this.connections.get(connection.id)!.hitGroup),
      this.scene.markerHitsElement,
    ]);
    orderChildren(
      this.scene.markerHitsElement,
      document.connections.map((connection) => this.connections.get(connection.id)!.markerHit),
    );
  }

  /** Reads the current automatic or authored link-marker position without measuring the DOM. */
  connectionPosition(id: string): Point | null {
    const point = this.connections.get(id)?.geometry?.route.midpoint;
    return point ? { ...point } : null;
  }

  private renderPendingSource(view: GraphRenderView): void {
    const source = view.pendingConnection?.source;
    const priorSource = this.scene.pending.dataset.sourceNode;
    if (priorSource) {
      const card = this.nodes.nodes.get(priorSource);
      for (const port of card?.element.querySelectorAll<HTMLElement>(GRAPH_DOM_SELECTORS.pendingSource) ?? []) {
        port.classList.remove(GRAPH_DOM_CLASSES.pendingSource);
      }
    }

    this.scene.pending.dataset.sourceNode = source?.nodeId ?? "";
    if (source) {
      const card = this.nodes.nodes.get(source.nodeId);
      for (const port of card?.element.querySelectorAll<HTMLElement>(GRAPH_DOM_SELECTORS.port) ?? []) {
        port.classList.toggle(GRAPH_DOM_CLASSES.pendingSource, port.getAttribute(GRAPH_DOM_ATTRIBUTES.portId) === source.portId);
      }
    }
  }

  private updateConnection(
    connection: ConnectionDocument,
    snapshot: DocumentSnapshot,
    view: GraphRenderView,
    geometryOnly = false,
  ): void {
    const elements = this.connectionElements(connection);
    const start = this.nodes.portAnchor(connection.source.nodeId, connection.source.portId),
      end = this.nodes.portAnchor(connection.target.nodeId, connection.target.portId);
    elements.element.style.display = start && end ? "" : CSS_VALUE.none;
    elements.hitGroup.style.display = elements.element.style.display;
    elements.markerHit.style.display = elements.element.style.display;

    if (!start || !end) {
      elements.geometry = undefined;
      this.routes.forget(connection.id);
      return;
    }

    const sourceBounds = this.nodes.nodeBounds(connection.source.nodeId);
    const targetBounds = this.nodes.nodeBounds(connection.target.nodeId);
    const waypoint = view.connectionPositions?.get(connection.id) ?? connection.position ?? undefined;
    const hasBlocks = Object.values(connection.blocks).some((blocks) => blocks.length > 0);
    const markerRadius = hasBlocks ? CONNECTION_MARKER_RADIUS.withBlocks : CONNECTION_MARKER_RADIUS.plain;
    elements.geometry = this.routes.routeGeometry(
      elements.geometry,
      start,
      end,
      connection.source.nodeId,
      connection.target.nodeId,
      connection.id,
      waypoint,
    );

    const route = elements.geometry.route,
      midpoint = route.midpoint;
    this.routes.reserve(connection.id, route);
    this.painter.paintConnectionRoute(elements, route, hasBlocks, markerRadius);
    this.painter.updateConnectionText(connection, snapshot, view, elements, route);
    this.painter.updateConnectionBlocks(
      connection,
      snapshot,
      view,
      elements,
      geometryOnly,
      midpoint,
      sourceBounds,
      targetBounds,
    );
  }

  private connectionElements(connection: ConnectionDocument): ConnectionElements {
    const existing = this.connections.get(connection.id);
    if (existing) {
      return existing;
    }

    const elements = this.painter.create(connection);
    this.connections.set(connection.id, elements);
    this.scene.hitSvgElement.insertBefore(elements.hitGroup, this.scene.markerHitsElement);
    this.scene.markerHitsElement.append(elements.markerHit);
    this.scene.routesElement.insertBefore(elements.element, this.scene.pending);

    return elements;
  }

  /** Projects the current link preview and its candidate endpoint. */
  renderPending(view: GraphRenderView): void {
    const pending = view.pendingConnection;
    this.scene.pending.dataset.sourceNode = pending?.source.nodeId ?? "";
    const start = pending ? this.nodes.portAnchor(pending.source.nodeId, pending.source.portId) : null;
    this.scene.pending.style.display = pending && start ? "" : CSS_VALUE.none;
    if (!pending || !start) {
      this.pendingGeometry = undefined;
      return;
    }

    const end = connectionPreviewEnd(pending.current, pending.target, (nodeId, portId) => this.nodes.portAnchor(nodeId, portId));
    this.scene.pending.setAttribute(GRAPH_DOM_ATTRIBUTES.pendingValid, String(pending.valid !== false));
    this.scene.pending.dataset.pendingState = pending.target
      ? pending.valid === false
        ? PENDING_CONNECTION_STATE.invalid
        : PENDING_CONNECTION_STATE.valid
      : PENDING_CONNECTION_STATE.neutral;
    this.scene.pendingPath.dataset.pendingState = this.scene.pending.dataset.pendingState;

    this.pendingGeometry = this.routes.routeGeometry(
      this.pendingGeometry,
      start,
      end,
      pending.source.nodeId,
      pending.target?.nodeId,
      pending.connectionId,
      pending.position,
    );

    this.scene.pendingPath.setAttribute(SVG_ATTRIBUTE.pathData, this.pendingGeometry.route.path);
    this.scene.pendingRing.setAttribute(SVG_ATTRIBUTE.centerX, String(end.x));
    this.scene.pendingRing.setAttribute(SVG_ATTRIBUTE.centerY, String(end.y));
    this.scene.pendingLabel.setAttribute(SVG_ATTRIBUTE.x, String(end.x + PENDING_CONNECTION_TEXT_OFFSET.x));
    this.scene.pendingLabel.setAttribute(SVG_ATTRIBUTE.y, String(end.y + PENDING_CONNECTION_TEXT_OFFSET.y));
    setText(
      this.scene.pendingLabel,
      pending.target ? `${pending.target.nodeId}${pending.valid === false ? " unavailable" : ""}` : "",
    );
  }
}
