import { AUTHORED_PROPERTY, ELEMENT_KIND, type Point, type PortReference } from "../../contracts/document.js";
import { PORT_DIRECTION } from "../../contracts/schema.js";
import type { DocumentModel } from "../../editing/document-model.js";
import type { DocumentSnapshot } from "../../editing/types.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_SELECTORS, closestGraphAttribute } from "../dom-hooks.js";
import { intersects, nodePosition, worldPoint } from "../geometry.js";
import type { GraphRenderer } from "../rendering/graph-renderer.js";
import type { GraphCatalogMenus } from "./catalog-menus.js";
import type { GraphDocumentActions } from "./document-actions.js";
import { GESTURE_KIND, type Gesture } from "./gesture-machine.js";
import type { GraphLinkActions } from "./link-actions.js";
import type { GraphInteractionView } from "./view.js";
import type { GraphWorkspace } from "./workspace.js";

const POINTER_BUTTON = { primary: 0, middle: 1 } as const;

const GRAPH_ENTITY_SELECTOR = [GRAPH_DOM_SELECTORS.node, GRAPH_DOM_SELECTORS.block, GRAPH_DOM_SELECTORS.connection].join(",");
const LINK_CONTENT_SELECTOR = [GRAPH_DOM_SELECTORS.block, GRAPH_DOM_SELECTORS.connection].join(",");

type NewGesture = (kind: Gesture["kind"], event: PointerEvent, point: Point) => Gesture;

/** Selects an operation on pointer press and commits its result on release. */
export class GraphGestureActions {
  /** Connects gesture boundaries to graph selection, creation and document edits. */
  constructor(
    private readonly model: DocumentModel,
    private readonly workspace: GraphWorkspace,
    private readonly renderer: GraphRenderer,
    private readonly edits: GraphDocumentActions,
    private readonly view: GraphInteractionView,
    private readonly links: GraphLinkActions,
    private readonly catalog: GraphCatalogMenus,
    private readonly newGesture: NewGesture,
  ) {}

  /** Decides which operation, if any, a pointer press starts. */
  startPointerGesture(
    event: PointerEvent,
    target: Element,
    point: Point,
    port: PortReference | null,
    snapshot: DocumentSnapshot,
  ): Gesture | null | undefined {
    let gesture: Gesture | null = null;
    if (
      port &&
      closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.portDirection) === PORT_DIRECTION.output &&
      event.button === POINTER_BUTTON.primary
    ) {
      if (!snapshot.schema.connections.length) {
        this.workspace.status.textContent = "No connection definitions are available.";
        return undefined;
      }

      return this.startConnectionGesture(event, point, port, snapshot);
    }

    if (port && event.button === POINTER_BUTTON.primary) {
      this.links.retireReconnect();
      this.edits.selectNode(port.nodeId, false);
      this.view.render();
    } else if (event.button === POINTER_BUTTON.middle || (event.shiftKey && !target.closest(GRAPH_ENTITY_SELECTOR))) {
      this.links.retireReconnect();
      gesture = this.newGesture(GESTURE_KIND.pan, event, point);
    } else if (target.closest(GRAPH_DOM_SELECTORS.connectionMarkerHit) && event.button === POINTER_BUTTON.primary) {
      return this.startMarkerGesture(event, target, point);
    } else if (target.closest(LINK_CONTENT_SELECTOR) && !target.closest(GRAPH_DOM_SELECTORS.node)) {
      this.edits.selectTarget(target, false);
      this.view.render();
    } else if (target.closest(GRAPH_DOM_SELECTORS.block)) {
      this.edits.selectTarget(target, false);
      this.view.render();
    } else {
      return this.startNodeGesture(event, target, point);
    }

    return gesture;
  }

  private startConnectionGesture(event: PointerEvent, point: Point, port: PortReference, snapshot: DocumentSnapshot): Gesture {
    const primary = snapshot.selection.primary;
    const connectionId =
      this.links.reconnectId !== undefined &&
      primary?.kind === ELEMENT_KIND.connection &&
      primary.id === this.links.reconnectId &&
      snapshot.document.connections.some((connection) => connection.id === this.links.reconnectId)
        ? this.links.reconnectId
        : undefined;

    if (connectionId === undefined) {
      this.links.retireReconnect();
    }

    // Keep the connection selected while changing its endpoints.
    if (!connectionId) {
      this.edits.select({
        targets: [{ kind: ELEMENT_KIND.node, id: port.nodeId }],
        primary: { kind: ELEMENT_KIND.node, id: port.nodeId },
      });
    }

    let gesture = this.newGesture(GESTURE_KIND.connection, event, point);
    gesture = { ...gesture, source: port, connectionId };
    return gesture;
  }

  private startMarkerGesture(event: PointerEvent, target: Element, point: Point): Gesture | null {
    const id = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.connectionId);
    const position = id ? this.renderer.connectionPosition(id) : null;
    if (id && position) {
      this.edits.select({ targets: [{ kind: ELEMENT_KIND.connection, id }], primary: { kind: ELEMENT_KIND.connection, id } });
      return {
        ...this.newGesture(GESTURE_KIND.connectionMarker, event, point),
        anchor: id,
        positions: new Map([[id, position]]),
      };
    }

    return null;
  }

  private startNodeGesture(event: PointerEvent, target: Element, point: Point): Gesture | null {
    let gesture: Gesture | null = null;
    const id = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.nodeId);
    if (id) {
      this.edits.selectNode(id, event.ctrlKey || event.metaKey, true);
      if (!event.ctrlKey && !event.metaKey) {
        const current = this.model.snapshot;
        const ids = this.edits.authoringNodeIds();
        // Capture the group's starting positions once so each drag frame can use the same origin.
        const positions = new Map(
          current.document.nodes.flatMap((item, index) =>
            ids.includes(item.id) ? [[item.id, nodePosition(current.document, index)] as const] : [],
          ),
        );
        gesture = { ...this.newGesture(GESTURE_KIND.nodes, event, point), positions, anchor: id };
      }

      this.view.render();
    } else {
      this.links.retireReconnect();
      gesture = { ...this.newGesture(GESTURE_KIND.marquee, event, point), additive: event.ctrlKey || event.metaKey };
    }

    return gesture;
  }

  /** Applies the completed operation to selection, viewport or the document. */
  commitGesture(
    gesture: Gesture,
    event: PointerEvent,
    positions: Map<string, Point>,
    connectionPositions: Map<string, Point>,
  ): void {
    if (gesture.kind === GESTURE_KIND.nodes && gesture.moved) {
      this.commitNodeMove(positions);
    } else if (gesture.kind === GESTURE_KIND.connectionMarker && gesture.moved && gesture.anchor) {
      this.commitMarkerMove(gesture, connectionPositions);
    } else if (gesture.kind === GESTURE_KIND.nodes && gesture.anchor) {
      // Press preserves a possible drag group. A release without a drag selects just the clicked node.
      this.edits.selectNode(gesture.anchor, false);
    } else if (gesture.kind === GESTURE_KIND.marquee) {
      this.commitMarquee(gesture);
    } else if (gesture.kind === GESTURE_KIND.connection && gesture.source) {
      this.commitConnection(gesture, event);
    }
  }

  private commitNodeMove(previewPositions: Map<string, Point>): void {
    const positions = new Map(previewPositions);
    // Clear the preview before the model update triggers a render of the authored positions.
    previewPositions.clear();

    this.edits.perform(positions.size > 1 ? "Move nodes" : "Move node", (draft) => {
      for (const [id, position] of positions) {
        draft.set({ kind: ELEMENT_KIND.node, id }, [AUTHORED_PROPERTY.position], { x: position.x, y: position.y });
      }
    });
  }

  private commitMarkerMove(gesture: Gesture, previewConnectionPositions: Map<string, Point>): void {
    const id = gesture.anchor!;
    const position = previewConnectionPositions.get(id);
    previewConnectionPositions.clear();

    if (position && this.links.canPositionConnection(position)) {
      this.edits.perform("Move link marker", (draft) => this.links.setConnectionPosition(draft, id, position));
    } else {
      this.workspace.status.textContent = "Place the link marker outside node cards.";
    }
  }

  private commitMarquee(gesture: Gesture): void {
    if (gesture.moved) {
      // The marquee is drawn in surface pixels. Compare against cards in world coordinates.
      const from = worldPoint(gesture.start, this.view.viewport),
        to = worldPoint(gesture.current, this.view.viewport);
      const area = {
        left: Math.min(from.x, to.x),
        top: Math.min(from.y, to.y),
        width: Math.abs(to.x - from.x),
        height: Math.abs(to.y - from.y),
      };
      const targets = this.model.snapshot.document.nodes
        .filter((node) => {
          const bounds = this.renderer.nodeBounds(node.id);
          return bounds && intersects(bounds, area);
        })
        .map((node) => ({ kind: ELEMENT_KIND.node, id: node.id }));
      // Merge with the marks captured on press. The last hit becomes the primary inspector target.
      const combined = gesture.additive
        ? [...gesture.marks.map((id) => ({ kind: ELEMENT_KIND.node, id })), ...targets]
        : targets;
      this.edits.marks.clear();
      for (const target of combined) {
        if (target.kind === ELEMENT_KIND.node) {
          this.edits.marks.add(target.id);
        }
      }

      this.edits.select({ targets: combined, ...(combined.length ? { primary: combined.at(-1)! } : {}) });
    } else if (!gesture.additive) {
      this.edits.select({ targets: [] });
    }
  }

  private commitConnection(gesture: Gesture, event: PointerEvent): void {
    this.links.reconnectId = undefined;
    if (gesture.target && gesture.valid) {
      const type = this.workspace.toolbarView.connectionType.value;
      this.edits.perform(gesture.connectionId ? "Reconnect nodes" : "Connect nodes", (draft) => {
        let id = gesture.connectionId;
        if (id) {
          const existing = draft.snapshot.document.connections.find((connection) => connection.id === id)!;
          if (existing.type !== type) {
            draft.changeType({ kind: ELEMENT_KIND.connection, id }, type);
          }

          draft.setEndpoints(id, gesture.source!, gesture.target!);
        } else {
          id = draft.createConnection(type, gesture.source!, gesture.target!);
        }

        draft.select({ targets: [{ kind: ELEMENT_KIND.connection, id }], primary: { kind: ELEMENT_KIND.connection, id } });
      });
    } else if (gesture.moved) {
      const hit = this.workspace.hit(event.clientX, event.clientY);
      // Empty canvas can offer node creation for a new link. Reconnection requires an existing input port.
      if (!gesture.connectionId && hit && this.renderer.surface.contains(hit) && !hit.closest(GRAPH_ENTITY_SELECTOR)) {
        this.catalog.connectedNodeMenu(gesture.source!, gesture.current);
      } else {
        this.workspace.status.textContent = gesture.invalidReason ?? "Choose a compatible input port.";
      }
    }
  }
}
