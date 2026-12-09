import { ELEMENT_KIND, type Point, type PortReference } from "../../contracts/document.js";
import type { DocumentModel } from "../../editing/document-model.js";
import { canCreateBlock, getCompatibleNodeInputs } from "../../editing/permissions.js";
import { MENU_ENTRY_KIND, type MenuEntry, type MenuGroup } from "../context-menu.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_SELECTORS, closestGraphAttribute } from "../dom-hooks.js";
import { GRAPH_NODE_WIDTH, worldPoint } from "../geometry.js";
import type { GraphViewport } from "../types.js";
import type { GraphDocumentActions, Owner } from "./document-actions.js";
import type { GraphLinkActions } from "./link-actions.js";
import { GRAPH_MENU_GUTTER, RECENT_DEFINITION_KIND, definitionGroups, recentDefinitions } from "./menus.js";
import type { RecentDefinitions } from "./recent-definitions.js";
import type { GraphWorkspace } from "./workspace.js";

const NODE_CREATION_VERTICAL_OFFSET = 44;
const CONNECTED_NODE_DROP_HORIZONTAL_OFFSET = 110;

interface CatalogHooks {
  readonly viewport: () => GraphViewport;
  readonly cancelGesture: () => void;
  readonly checkActive: () => void;
}

/** Builds creation menus and records accepted node and block additions. */
export class GraphCatalogMenus {
  /** Connects menus to the instance's document operations and recent definitions. */
  constructor(
    private readonly model: DocumentModel,
    private readonly workspace: GraphWorkspace,
    private readonly edits: GraphDocumentActions,
    private readonly links: GraphLinkActions,
    private readonly recentStore: RecentDefinitions,
    private readonly hooks: CatalogHooks,
  ) {}

  private get recents() {
    return this.recentStore.value;
  }

  /** Opens the complete schema catalog at the graph's creation point. */
  addNode(): void {
    this.hooks.checkActive();
    const rect = this.workspace.surface.getBoundingClientRect();
    this.nodeMenu(
      {
        x: rect.width / 2 - (GRAPH_NODE_WIDTH / 2) * this.hooks.viewport().scale,
        y: rect.height / 2 - NODE_CREATION_VERTICAL_OFFSET * this.hooks.viewport().scale,
      },
      false,
      { x: GRAPH_MENU_GUTTER, y: GRAPH_MENU_GUTTER },
    );
  }

  /** Creates a catalog node through the shared edit boundary and records successful type usage. */
  createNode(type: string, position?: Point): void {
    this.hooks.checkActive();
    this.hooks.cancelGesture();
    this.hideMenu();
    const point =
      position ??
      worldPoint(
        {
          x: this.workspace.surface.clientWidth / 2 - (GRAPH_NODE_WIDTH / 2) * this.hooks.viewport().scale,
          y: this.workspace.surface.clientHeight / 2 - NODE_CREATION_VERTICAL_OFFSET * this.hooks.viewport().scale,
        },
        this.hooks.viewport(),
      );
    if (
      this.edits.perform("Add node", (draft) => {
        const id = draft.createNode(type, { position: point });
        draft.select({ targets: [{ kind: ELEMENT_KIND.node, id }], primary: { kind: ELEMENT_KIND.node, id } });
      })
    ) {
      this.recentStore.record(RECENT_DEFINITION_KIND.nodes, type);
      this.workspace.root.focus({ preventScroll: true });
    }
  }

  /** Creates a node- or connection-owned block through the shared edit boundary. */
  createBlock(owner: Owner, slot: string, type: string): void {
    this.hooks.checkActive();
    this.hooks.cancelGesture();
    this.hideMenu();
    if (
      this.edits.perform("Add block", (draft) => {
        const id = draft.createBlock(owner, slot, type);
        draft.select({ targets: [{ kind: ELEMENT_KIND.block, id }], primary: { kind: ELEMENT_KIND.block, id } });
      })
    ) {
      this.recentStore.record(RECENT_DEFINITION_KIND.blocks, type);
      this.workspace.root.focus({ preventScroll: true });
    }
  }

  /** Clears only this instance's recent node and block creation choices. */
  clearRecentAdditions(): void {
    this.hooks.checkActive();
    this.recentStore.clear();
    this.hideMenu();
  }

  /** Records an accepted block creation from another editor surface without changing selection or history. */
  recordBlockAddition(type: string): void {
    this.hooks.checkActive();
    this.recentStore.record(RECENT_DEFINITION_KIND.blocks, type);
  }

  /** Opens recent compatible definitions for the contextual target. */
  contextMenu(event: MouseEvent): void {
    event.preventDefault();
    const target = this.workspace.target(event);
    if (target?.closest(GRAPH_DOM_SELECTORS.contextMenu)) {
      return;
    }

    const point = this.workspace.rootPoint(event.clientX, event.clientY);
    const block = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.blockId);
    const node = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.nodeId);
    const connection = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.connectionId);
    const location = block ? this.edits.blockLocation(block) : undefined;

    if (location) {
      this.blockMenu(location.owner, undefined, point, true);
    } else if (node) {
      this.blockMenu({ kind: ELEMENT_KIND.node, id: node }, undefined, point, true);
    } else if (connection) {
      this.blockMenu({ kind: ELEMENT_KIND.connection, id: connection }, undefined, point, true);
    } else {
      this.nodeMenu(this.workspace.surfacePoint(event.clientX, event.clientY), true);
    }
  }

  private nodeMenu(point: Point, recent: boolean, anchor?: Point): void {
    const snapshot = this.model.snapshot;
    const definitions = recent
      ? recentDefinitions(snapshot.schema.nodes, this.recents.nodes, (node) => node.type)
      : [...snapshot.schema.nodes];
    // Creation uses the world point from when the menu opened. The menu itself is positioned in the workspace.
    const position = worldPoint(point, this.hooks.viewport());

    const entry = (definition: (typeof snapshot.schema.nodes)[number]): MenuEntry => ({
      label: definition.label,
      detail: definition.type,
      kind: MENU_ENTRY_KIND.node,
      run: () => this.createNode(definition.type, position),
    });
    const groups = recent
      ? [{ title: "Recently used nodes", entries: definitions.map(entry) }]
      : definitionGroups(definitions, (node) => node.category).map((group) => ({
          title: group.title,
          entries: group.definitions.map(entry),
        }));

    const surfaceRect = this.workspace.surface.getBoundingClientRect();
    this.showMenu(
      anchor ?? {
        x: point.x + surfaceRect.left - this.workspace.root.getBoundingClientRect().left,
        y: point.y + surfaceRect.top - this.workspace.root.getBoundingClientRect().top,
      },
      groups,
      "No recent nodes. Add a node from Add node first.",
    );
  }

  /** Opens block choices for a specific owner and optional slot. */
  blockMenu(owner: Owner, slotId: string | undefined, point: Point, recent: boolean): void {
    const snapshot = this.model.snapshot;
    const slots = this.edits.slots(owner).filter((slot) => slotId === undefined || slot.id === slotId);
    const groups: MenuGroup[] = slots.map((slot) => {
      const available = snapshot.schema.blocks.filter((block) =>
        canCreateBlock(snapshot.schema, snapshot.document, owner, slot.id, block.type),
      );
      const definitions = recent ? recentDefinitions(available, this.recents.blocks, (block) => block.type) : available;
      return {
        title: `${recent ? "Recently used blocks — " : ""}${slot.label}`,
        entries: definitions.map((block) => ({
          label: block.label,
          detail: block.type,
          kind: MENU_ENTRY_KIND.block,
          run: () => this.createBlock(owner, slot.id, block.type),
        })),
      };
    });

    if (owner.kind === ELEMENT_KIND.connection) {
      const connection = snapshot.document.connections.find((item) => item.id === owner.id);
      groups.push({
        title: "Link position",
        entries: [
          {
            label: "Reset link position",
            detail: "Automatic routing",
            kind: MENU_ENTRY_KIND.command,
            disabled: connection?.position == null,
            run: () => this.links.resetConnectionPosition(owner.id),
          },
        ],
      });
    }

    this.showMenu(point, groups, recent ? "No compatible recent blocks." : "No compatible block definitions.");
  }

  /** Opens node choices that accept a link from the given output. */
  connectedNodeMenu(source: PortReference, point: Point): void {
    const snapshot = this.model.snapshot;
    const type = this.workspace.toolbarView.connectionType.value;
    const world = worldPoint(point, this.hooks.viewport());
    const position = {
      x: world.x - CONNECTED_NODE_DROP_HORIZONTAL_OFFSET,
      y: world.y - NODE_CREATION_VERTICAL_OFFSET,
    };

    const groups = definitionGroups(snapshot.schema.nodes, (definition) => definition.category)
      .map((group) => ({
        title: group.title,
        entries: group.definitions.flatMap((definition) =>
          getCompatibleNodeInputs(snapshot.schema, snapshot.document, type, source, definition.type).map((input) => ({
            label: `${definition.label} — ${input.label || input.id || "Input"}`,
            detail: definition.type,
            kind: MENU_ENTRY_KIND.node,
            inputPortId: input.id,
            run: () => {
              if (
                // Create both in one edit so a rejected connection leaves no unlinked node.
                this.edits.perform("Add connected node", (draft) => {
                  const id = draft.createNode(definition.type, { position });
                  draft.createConnection(type, source, { nodeId: id, portId: input.id });
                  draft.select({ targets: [{ kind: ELEMENT_KIND.node, id }], primary: { kind: ELEMENT_KIND.node, id } });
                })
              ) {
                this.recentStore.record(RECENT_DEFINITION_KIND.nodes, definition.type);
                this.workspace.root.focus({ preventScroll: true });
              }
            },
          })),
        ),
      }))
      .filter((group) => group.entries.length);

    const surface = this.workspace.surface.getBoundingClientRect();
    this.showMenu(
      this.workspace.rootPoint(surface.left + point.x, surface.top + point.y),
      groups,
      "No compatible node definitions.",
    );
  }

  private showMenu(point: Point, groups: readonly MenuGroup[], empty: string): void {
    this.links.retireReconnect();
    this.workspace.menuView.show(point, groups, empty, this.workspace.root.clientWidth, this.workspace.root.clientHeight);
  }

  /** Closes the current menu and retires its handlers. */
  hideMenu(): void {
    this.workspace.menuView.hide();
  }
}
