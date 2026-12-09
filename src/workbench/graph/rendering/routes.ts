import type { ConnectionDocument, EditorDocument, Point } from "../../../contracts/index.js";
import type { DocumentSnapshot } from "../../../application/index.js";
import { getDocumentIndex } from "../../../model/index.js";
import { intersects, nodePosition } from "../geometry.js";
import { ROUTE_OBSTACLE_CLEARANCE, routeConnection, translateRoutedConnection, type RoutedConnection } from "../routing.js";
import { GRAPH_CONNECTION_STYLE, type GraphConnectionStyle } from "../types.js";
import { nearlyEqualPoint, type GraphNodes } from "./nodes.js";
import type { GraphRenderView } from "./types.js";

/** Cached world-space route and the exact endpoint identities/coordinates that produced it. */
export interface RouteGeometry {
  readonly start: Point;
  readonly end: Point;
  readonly sourceId: string;
  readonly targetId?: string;
  readonly style: GraphConnectionStyle;
  readonly waypoint?: Point;
  readonly route: RoutedConnection;
}

interface RouteEntry {
  geometry?: RouteGeometry;
}

/** Owns retained route geometry policy and lane reservations within a render frame. */
export class GraphRoutes {
  private readonly routeReservations = new Map<string, RoutedConnection>();
  private readonly movingReservations = new Map<string, RoutedConnection>();
  private routingOrderSource: readonly ConnectionDocument[] | undefined;
  private routingOrder: readonly ConnectionDocument[] = [];
  private previewBaseline: ReadonlyMap<string, RouteGeometry | undefined> | undefined;
  private previewDocument: EditorDocument | undefined;
  private previewConnections = new Map<string, Point>();
  private connectionStyle: GraphConnectionStyle = GRAPH_CONNECTION_STYLE.curved;
  restoredPreviewRoutes = false;

  /** Connects route planning to measured nodes and retained route entries. */
  constructor(
    private readonly nodes: GraphNodes,
    private readonly readConnections: () => ReadonlyMap<string, RouteEntry>,
    private readonly lastSnapshot: () => DocumentSnapshot | null,
  ) {}

  /** Retires per-frame reservations and restores or retains an ended preview. */
  beginFrame(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    this.movingReservations.clear();
    this.trackPreviewState(snapshot, view);
    const connectionStyle = view.connectionStyle ?? GRAPH_CONNECTION_STYLE.curved;
    if (connectionStyle !== this.connectionStyle) {
      this.connectionStyle = connectionStyle;
      this.routeReservations.clear();
    }
  }

  /** Captures the last projected positions for checking whether the edit committed. */
  capturePreviewConnections(view: GraphRenderView): void {
    this.previewConnections = new Map(view.connectionPositions);
  }

  /** Removes the lane reservation belonging to a retired or hidden connection. */
  forget(id: string): void {
    this.routeReservations.delete(id);
  }

  /** Keeps one unobstructed route as a lane reservation. */
  reserve(id: string, route: RoutedConnection): void {
    if (route.obstructed) {
      this.routeReservations.delete(id);
    } else {
      this.routeReservations.set(id, route);
    }
  }

  /** Clears route identities and any retained preview state. */
  clear(): void {
    this.routeReservations.clear();
    this.previewBaseline = undefined;
    this.previewDocument = undefined;
    this.movingReservations.clear();
    this.previewConnections.clear();
    this.routingOrder = [];
    this.routingOrderSource = undefined;
  }

  /** Invalidates endpoint routes and routes near either position of a changed unrelated card. */
  routeAffected(geometry: RouteGeometry): boolean {
    if (geometry.style !== this.connectionStyle) {
      return true;
    }

    for (const [id, change] of this.nodes.obstacleChanges) {
      if (id === geometry.sourceId || id === geometry.targetId) {
        return true;
      }

      // A departing card can free a shorter corridor just as an arriving card can block it.
      for (const bounds of [change.before, change.after]) {
        if (
          bounds &&
          intersects(geometry.route.bounds, {
            left: bounds.left - ROUTE_OBSTACLE_CLEARANCE,
            top: bounds.top - ROUTE_OBSTACLE_CLEARANCE,
            width: bounds.width + 2 * ROUTE_OBSTACLE_CLEARANCE,
            height: bounds.height + 2 * ROUTE_OBSTACLE_CLEARANCE,
          })
        ) {
          return true;
        }
      }
    }

    return false;
  }

  /** Plans reservations in stable authored-identity order, independently of document array ordering. */
  orderedConnections(document: EditorDocument): readonly ConnectionDocument[] {
    if (this.routingOrderSource !== document.connections) {
      // Earlier routes claim lanes first. Use IDs so document reordering does not change those claims.
      this.routingOrderSource = document.connections;
      this.routingOrder = [...document.connections].sort((left, right) =>
        left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
      );
    }

    return this.routingOrder;
  }

  /** Restores all pre-drag lanes on cancellation while retaining the final preview on commit. */
  private trackPreviewState(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    if (view.positions?.size || view.connectionPositions?.size) {
      if (!this.previewBaseline) {
        // A dragged card can change routes beyond its own links. Capture every route at preview start.
        this.previewBaseline = new Map([...this.readConnections()].map(([id, elements]) => [id, elements.geometry]));
        this.previewDocument = this.lastSnapshot()?.document ?? snapshot.document;
      }

      return;
    }

    if (!this.previewBaseline) {
      return;
    }

    const authoredPositions = new Map(
      snapshot.document.nodes.map((node, index) => [node.id, nodePosition(snapshot.document, index)]),
    );
    const connections = getDocumentIndex(snapshot.schema, snapshot.document);
    // A changed document alone could be an unrelated edit. Match the authored positions to the final preview.
    const committed =
      snapshot.document !== this.previewDocument &&
      [...this.nodes.previewIds].every((id) => {
        const authored = authoredPositions.get(id),
          preview = this.nodes.currentPositions.get(id);
        return authored !== undefined && preview !== undefined && nearlyEqualPoint(authored, preview);
      }) &&
      [...this.previewConnections].every(([id, preview]) =>
        sameOptionalPoint(connections.connection(id)?.position ?? undefined, preview),
      );

    // Restore reservations as well as geometry so canceled previews leave no routing influence.
    if (!committed) {
      this.routeReservations.clear();
      for (const [id, elements] of this.readConnections()) {
        elements.geometry = this.previewBaseline.get(id);
        if (elements.geometry && !elements.geometry.route.obstructed) {
          this.routeReservations.set(id, elements.geometry.route);
        }
      }

      this.restoredPreviewRoutes = true;
    }

    this.previewBaseline = undefined;
    this.previewDocument = undefined;
  }

  /** Transports common endpoint motion and excludes other stale reservations until their routes adapt. */
  private occupiedRoutes(laneKey?: string): readonly RoutedConnection[] {
    const snapshot = this.lastSnapshot();
    if (!snapshot) {
      return [];
    }

    const index = getDocumentIndex(snapshot.schema, snapshot.document);
    const occupied: RoutedConnection[] = [];
    for (const [id, route] of this.routeReservations) {
      if (id === laneKey) {
        continue;
      }

      const connection = index.connection(id),
        geometry = this.readConnections().get(id)?.geometry;
      if (!connection || !geometry) {
        continue;
      }

      const start = this.nodes.measuredAnchor(connection.source.nodeId, connection.source.portId);
      const end = this.nodes.measuredAnchor(connection.target.nodeId, connection.target.portId);
      if (start && end && nearlyEqualPoint(geometry.start, start) && nearlyEqualPoint(geometry.end, end)) {
        occupied.push(route);
      } else if (start && end) {
        const delta = { x: start.x - geometry.start.x, y: start.y - geometry.start.y };
        const endDelta = { x: end.x - geometry.end.x, y: end.y - geometry.end.y };
        // A common translation preserves the route shape. An authored guide would stay fixed in world space.
        if (!geometry.waypoint && nearlyEqualPoint(delta, endDelta)) {
          let translated = this.movingReservations.get(id);
          if (!translated) {
            translated = translateRoutedConnection(route, delta);
            this.movingReservations.set(id, translated);
          }

          occupied.push(translated);
        }
      }
    }

    return occupied;
  }

  /** Reuses unaffected route geometry without DOM measurements or another routing search. */
  routeGeometry(
    previous: RouteGeometry | undefined,
    start: Point,
    end: Point,
    sourceId: string,
    targetId?: string,
    laneKey?: string,
    waypoint?: Point,
  ): RouteGeometry {
    if (
      previous &&
      previous.sourceId === sourceId &&
      previous.targetId === targetId &&
      previous.style === this.connectionStyle &&
      sameOptionalPoint(previous.waypoint, waypoint) &&
      nearlyEqualPoint(previous.start, start) &&
      nearlyEqualPoint(previous.end, end) &&
      !this.routeAffected(previous)
    ) {
      return previous;
    }

    const occupied = this.occupiedRoutes(laneKey);
    return {
      start,
      end,
      sourceId,
      targetId,
      style: this.connectionStyle,
      waypoint,
      route: routeConnection(start, end, this.nodes.routingObstacles(), sourceId, targetId, {
        // Moving an existing guide can adapt its previous route. Adding or removing one changes the route constraint.
        previous:
          previous?.sourceId === sourceId &&
          previous.targetId === targetId &&
          previous.style === this.connectionStyle &&
          (sameOptionalPoint(previous.waypoint, waypoint) || (previous.waypoint !== undefined && waypoint !== undefined))
            ? previous.route
            : undefined,
        occupied,
        laneKey,
        style: this.connectionStyle,
        waypoint,
      }),
    };
  }
}

/** Authored steering coordinates are exact, including subpixel edits and automatic placement. */
export function sameOptionalPoint(left: Point | undefined, right: Point | undefined): boolean {
  return left === right || (left !== undefined && right !== undefined && left.x === right.x && left.y === right.y);
}
