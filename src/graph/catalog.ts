import { DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";
import {
  ELEMENT_KIND,
  type BlockDocument,
  type ConnectionDocument,
  type EditorDocument,
  type NodeDocument,
} from "../contracts/document.js";
import type { BlockSchema, BlockSlotSchema } from "../contracts/schema.js";
import type { DocumentSnapshot } from "../editing/types.js";
import { canCreateBlock, getNodeRules } from "../editing/permissions.js";
import { orderChildren, setText } from "./rendering/dom.js";

const CATALOG_BUTTON_CSS = "display:block;width:100%;text-align:left;margin:4px 0;overflow-wrap:anywhere";

type Owner = { readonly kind: typeof ELEMENT_KIND.node | typeof ELEMENT_KIND.connection; readonly id: string };
/** Stable display groups; Effects denotes explicit connection-attachment capability. */
const CATALOG_GROUP = Object.freeze({ nodes: "nodes", actions: "actions", effects: "effects" } as const);
type CatalogGroupKey = (typeof CATALOG_GROUP)[keyof typeof CATALOG_GROUP];

/** Retained group chrome and its keyed definition-button region. */
interface CatalogGroup {
  readonly section: HTMLElement;
  readonly title: HTMLElement;
  readonly body: HTMLElement;
}

/** Commands shared by the full catalog panel and graph creation menus. */
export interface CatalogCommands {
  /** Requests creation of a schema-defined node through the command owner. */
  createNode(type: string): void;
  /** Requests attachment to the exact permitted owner and slot. */
  createBlock(owner: Owner, slot: string, type: string): void;
}

/** Optional exact type lists controlling catalog display without changing schema permissions. */
export interface GraphCatalogFilter {
  /** Exact node type keys to display; omission displays all node definitions. */
  readonly nodes?: readonly string[];
  /** Exact block type keys to display across Actions and Effects. */
  readonly blocks?: readonly string[];
}

/** Groups schema definitions by effect capability; creation permissions remain selection-specific. */
export class GraphCatalog {
  private readonly root: HTMLElement;
  private readonly groups: Readonly<Record<CatalogGroupKey, CatalogGroup>>;
  private readonly nodeButtons = new Map<string, HTMLButtonElement>();
  private readonly blockButtons = new Map<string, HTMLButtonElement>();
  private readonly actions = new WeakMap<HTMLButtonElement, () => void>();
  private readonly listener: (event: Event) => void;

  /** Creates independently owned catalog content; refresh supplies definitions and current selection. */
  constructor(
    private readonly container: HTMLElement,
    private readonly commands: CatalogCommands,
  ) {
    const document = container.ownerDocument;
    this.root = document.createElement(HTML_TAG.div);
    this.root.dataset.graphCatalog = "";
    this.groups = {
      [CATALOG_GROUP.nodes]: this.createGroup(CATALOG_GROUP.nodes, "Nodes"),
      [CATALOG_GROUP.actions]: this.createGroup(CATALOG_GROUP.actions, "Actions"),
      [CATALOG_GROUP.effects]: this.createGroup(CATALOG_GROUP.effects, "Effects"),
    };
    this.root.append(...Object.values(this.groups).map((group) => group.section));

    this.listener = (event) => {
      const target = event.composedPath()[0] as Element;
      const button = target.closest?.(HTML_TAG.button) as HTMLButtonElement | null;
      if (button && this.root.contains(button) && !button.disabled) {
        this.actions.get(button)?.();
      }
    };
    this.root.addEventListener(DOM_EVENT.click, this.listener);
    container.append(this.root);
  }

  /** Reconciles current definitions and selection-specific block permissions without replacing stable controls. */
  refresh(snapshot: DocumentSnapshot, filter: GraphCatalogFilter = {}): void {
    const nodeTypes = filter.nodes ? new Set(filter.nodes) : undefined;
    const blockTypes = filter.blocks ? new Set(filter.blocks) : undefined;

    const nodeOrder = this.refreshNodes(snapshot, nodeTypes);
    const { owner, slots } = this.blockDestination(snapshot);
    const orders: Record<CatalogGroupKey, HTMLElement[]> = { nodes: nodeOrder, actions: [], effects: [] };
    this.refreshBlocks(snapshot, blockTypes, owner, slots, orders);

    // A filtered view only needs headings when multiple groups are visible.
    const showGroupTitles =
      (filter.nodes === undefined && filter.blocks === undefined) ||
      Object.values(orders).filter((order) => order.length > 0).length > 1;
    for (const key of Object.keys(this.groups) as CatalogGroupKey[]) {
      const group = this.groups[key];
      orderChildren(group.body, orders[key]);
      group.section.hidden = orders[key].length === 0;
      group.title.hidden = !showGroupTitles || group.section.hidden;
    }
  }

  private refreshNodes(snapshot: DocumentSnapshot, nodeTypes: ReadonlySet<string> | undefined): HTMLElement[] {
    const nodeKeys = new Set<string>();
    const nodeOrder: HTMLElement[] = [];
    for (const definition of snapshot.schema.nodes) {
      if (nodeTypes && !nodeTypes.has(definition.type)) {
        continue;
      }

      const key = definition.type;
      nodeKeys.add(key);
      const button = this.button(this.nodeButtons, key, this.groups.nodes.body);
      button.dataset.catalogType = definition.type;
      button.dataset.catalogKind = ELEMENT_KIND.node;
      setText(button, definition.label);
      button.title = definition.description ?? definition.type;
      nodeOrder.push(button);
      this.actions.set(button, () => this.commands.createNode(definition.type));
    }

    this.prune(this.nodeButtons, nodeKeys);
    return nodeOrder;
  }

  private blockDestination(snapshot: DocumentSnapshot) {
    const selected = snapshot.selection.primary;
    let owner: Owner | undefined;
    if (selected?.kind === ELEMENT_KIND.node || selected?.kind === ELEMENT_KIND.connection) {
      owner = { kind: selected.kind, id: selected.id };
    } else if (selected?.kind === ELEMENT_KIND.block) {
      owner = blockOwner(snapshot.document, selected.id);
    }

    const entity =
      owner?.kind === ELEMENT_KIND.node
        ? snapshot.document.nodes.find((node) => node.id === owner.id)
        : owner?.kind === ELEMENT_KIND.connection
          ? snapshot.document.connections.find((connection) => connection.id === owner.id)
          : undefined;
    const slots =
      owner?.kind === ELEMENT_KIND.node
        ? getNodeRules(snapshot.schema, snapshot.document, owner.id)?.blockSlots
        : entity
          ? snapshot.schema.connections.find((definition) => definition.type === entity.type)?.blockSlots
          : undefined;

    return { owner, slots };
  }

  private refreshBlocks(
    snapshot: DocumentSnapshot,
    blockTypes: ReadonlySet<string> | undefined,
    owner: Owner | undefined,
    slots: readonly BlockSlotSchema[] | undefined,
    orders: Record<CatalogGroupKey, HTMLElement[]>,
  ): void {
    const blockKeys = new Set<string>();
    for (const definition of snapshot.schema.blocks) {
      if (blockTypes && !blockTypes.has(definition.type)) {
        continue;
      }

      const group = definition.allowAsEffect === true ? CATALOG_GROUP.effects : CATALOG_GROUP.actions;
      const destinations =
        owner && slots
          ? slots.filter((slot) => canCreateBlock(snapshot.schema, snapshot.document, owner!, slot.id, definition.type))
          : [];
      // Keep unavailable definitions visible as a single disabled entry.
      const entries = destinations.length ? destinations : [undefined];
      for (const slot of entries) {
        const { key, button } = this.updateBlockButton(definition, owner, slot, this.groups[group].body);
        blockKeys.add(key);
        orders[group].push(button);
      }
    }

    this.prune(this.blockButtons, blockKeys);
  }

  private updateBlockButton(
    definition: BlockSchema,
    owner: Owner | undefined,
    slot: BlockSlotSchema | undefined,
    parent: HTMLElement,
  ) {
    const key = JSON.stringify([definition.type, owner?.kind, owner?.id, slot?.id]);
    const button = this.button(this.blockButtons, key, parent);
    button.dataset.catalogType = definition.type;
    button.dataset.catalogKind = ELEMENT_KIND.block;
    button.disabled = !slot || !owner;
    setText(button, slot ? `${definition.label} → ${slot.label}` : definition.label);
    button.title = slot ? (definition.description ?? definition.type) : "Select a compatible node or connection.";

    if (slot && owner) {
      const destination = owner;
      this.actions.set(button, () => this.commands.createBlock(destination, slot.id, definition.type));
    }

    return { key, button };
  }

  /** Removes only the owned catalog content and listeners. */
  dispose(): void {
    this.root.removeEventListener(DOM_EVENT.click, this.listener);
    this.root.remove();
    this.nodeButtons.clear();
    this.blockButtons.clear();
  }

  private createGroup(key: CatalogGroupKey, label: string): CatalogGroup {
    const document = this.container.ownerDocument;
    const section = document.createElement(HTML_TAG.section);
    section.dataset.catalogGroup = key;
    const title = document.createElement(HTML_TAG.h3);
    title.textContent = label;
    const body = document.createElement(HTML_TAG.div);
    section.append(title, body);
    return { section, title, body };
  }

  private button(buttons: Map<string, HTMLButtonElement>, key: string, parent: HTMLElement): HTMLButtonElement {
    let button = buttons.get(key);
    if (!button) {
      button = this.container.ownerDocument.createElement(HTML_TAG.button);
      button.type = INPUT_TYPE.button;
      button.style.cssText = CATALOG_BUTTON_CSS;
      buttons.set(key, button);
      parent.append(button);
    }

    return button;
  }

  private prune(buttons: Map<string, HTMLButtonElement>, retained: ReadonlySet<string>): void {
    for (const [key, button] of buttons) {
      if (!retained.has(key)) {
        button.remove();
        buttons.delete(key);
      }
    }
  }
}

function blockOwner(document: EditorDocument, id: string): Owner | undefined {
  const contains = (owner: NodeDocument | ConnectionDocument) =>
    Object.values(owner.blocks).some((blocks) => blocks.some((block: BlockDocument) => block.id === id));

  const node = document.nodes.find(contains);
  if (node) {
    return { kind: ELEMENT_KIND.node, id: node.id };
  }

  const connection = document.connections.find(contains);
  return connection ? { kind: ELEMENT_KIND.connection, id: connection.id } : undefined;
}
