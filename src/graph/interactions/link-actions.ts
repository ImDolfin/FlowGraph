import { AUTHORED_PROPERTY, ELEMENT_KIND, type Point } from "../../contracts/document.js";
import type { DocumentDraft } from "../../editing/document-draft.js";
import type { DocumentModel } from "../../editing/document-model.js";
import type { GraphRenderer } from "../rendering/graph-renderer.js";
import type { GraphDocumentActions } from "./document-actions.js";

const CONNECTION_MARKER_CARD_CLEARANCE = 10;

/** Owns armed reconnection and validates manually placed connection markers. */
export class GraphLinkActions {
  /** Currently armed connection identity. */
  reconnectId: string | undefined;

  /** Binds link operations to the active graph model and measured node cards. */
  constructor(
    private readonly model: DocumentModel,
    private readonly renderer: GraphRenderer,
    private readonly status: HTMLElement,
    private readonly edits: GraphDocumentActions,
  ) {}

  /** Arms reconnection for the selected connection and prompts for endpoints. */
  armReconnect(): void {
    const primary = this.model.selection.primary;
    this.reconnectId = primary?.kind === ELEMENT_KIND.connection ? primary.id : undefined;
    this.status.textContent = "Drag an output to an input to reconnect the selected connection.";
  }

  /** Keeps newly placed marker circles outside measured card bodies; imported data remains untouched. */
  canPositionConnection(point: Point): boolean {
    // Test the marker center against expanded card bounds to allow for its radius.
    return this.model.document.nodes.every((node) => {
      const bounds = this.renderer.nodeBounds(node.id);
      return (
        !bounds ||
        point.x < bounds.left - CONNECTION_MARKER_CARD_CLEARANCE ||
        point.x > bounds.left + bounds.width + CONNECTION_MARKER_CARD_CLEARANCE ||
        point.y < bounds.top - CONNECTION_MARKER_CARD_CLEARANCE ||
        point.y > bounds.top + bounds.height + CONNECTION_MARKER_CARD_CLEARANCE
      );
    });
  }

  /** Restores automatic routing for a connection. */
  resetConnectionPosition(id: string): void {
    this.edits.perform("Reset link position", (draft) => {
      draft.unset({ kind: ELEMENT_KIND.connection, id }, [AUTHORED_PROPERTY.position]);
    });
  }

  /** Applies a keyboard displacement to the current connection marker. */
  nudgeConnection(id: string, delta: Point): void {
    const current = this.renderer.connectionPosition(id);
    if (!current) {
      return;
    }

    const position = { x: current.x + delta.x, y: current.y + delta.y };
    if (!this.canPositionConnection(position)) {
      this.status.textContent = "Place the link marker outside node cards.";
      return;
    }

    this.edits.perform("Nudge link marker", (draft) => this.setConnectionPosition(draft, id, position));
  }

  /** Changes declared coordinates while retaining unsupported members of an existing point. */
  setConnectionPosition(draft: DocumentDraft, id: string, position: Point): void {
    const target = { kind: ELEMENT_KIND.connection, id };
    if (draft.snapshot.document.connections.find((connection) => connection.id === id)?.position != null) {
      draft.set(target, [AUTHORED_PROPERTY.position, "x"], position.x);
      draft.set(target, [AUTHORED_PROPERTY.position, "y"], position.y);
    } else {
      draft.set(target, [AUTHORED_PROPERTY.position], { x: position.x, y: position.y });
    }
  }

  /** Clears armed reconnection and its status prompt. */
  retireReconnect(): void {
    if (this.reconnectId !== undefined) {
      this.reconnectId = undefined;
      this.status.textContent = "";
    }
  }
}
