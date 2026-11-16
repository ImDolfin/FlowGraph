import type { BlockDocument, ConnectionDocument, EditorDocument, NodeDocument } from "../contracts/document.js";
import type { DocumentSnapshot } from "../editing/types.js";
import { canCreateBlock, getNodeRules } from "../editing/permissions.js";
import { orderChildren, setText } from "./rendering/dom.js";

type Owner = { readonly kind: "node" | "connection"; readonly id: string };

/** Commands shared by the full catalog panel and graph creation menus. */
export interface CatalogCommands {
  createNode(type: string): void;
  createBlock(owner: Owner, slot: string, type: string): void;
}

/** Optional exact type lists controlling catalog display without changing schema permissions. */
export interface GraphCatalogFilter {
  readonly nodes?: readonly string[];
  readonly blocks?: readonly string[];
}

/** Schema-driven full definition catalog; creation policy remains in its command owner. */
export class GraphCatalog {
  private readonly root: HTMLElement;
  private readonly nodes: HTMLElement;
  private readonly blocks: HTMLElement;
  private readonly nodeTitle: HTMLElement;
  private readonly blockTitle: HTMLElement;
  private readonly nodeButtons = new Map<string, HTMLButtonElement>();
  private readonly blockButtons = new Map<string, HTMLButtonElement>();
  private readonly actions = new WeakMap<HTMLButtonElement, () => void>();
  private readonly listener: (event: Event) => void;

  constructor(private readonly container: HTMLElement, private readonly commands: CatalogCommands) {
    const document = container.ownerDocument;
    this.root = document.createElement("div"); this.root.dataset.graphCatalog = "";
    const nodeTitle = document.createElement("h3"); nodeTitle.textContent = "Nodes"; this.nodeTitle = nodeTitle;
    const blockTitle = document.createElement("h3"); blockTitle.textContent = "Blocks"; this.blockTitle = blockTitle;
    this.nodes = document.createElement("div"); this.blocks = document.createElement("div");
    this.root.append(nodeTitle, this.nodes, blockTitle, this.blocks);
    this.listener = event => {
      const target = event.composedPath()[0] as Element;
      const button = target.closest?.("button") as HTMLButtonElement | null;
      if (button && this.root.contains(button) && !button.disabled) this.actions.get(button)?.();
    };
    this.root.addEventListener("click", this.listener);
    container.append(this.root);
  }

  /** Reconciles current definitions and selection-specific block permissions without replacing stable controls. */
  refresh(snapshot: DocumentSnapshot, filter: GraphCatalogFilter = {}): void {
    const nodeTypes = filter.nodes ? new Set(filter.nodes) : undefined;
    const blockTypes = filter.blocks ? new Set(filter.blocks) : undefined;
    const nodeKeys = new Set<string>();
    const nodeOrder: HTMLElement[] = [];
    for (const definition of snapshot.schema.nodes) {
      if (nodeTypes && !nodeTypes.has(definition.type)) continue;
      const key = definition.type; nodeKeys.add(key);
      const button = this.button(this.nodeButtons, key, this.nodes);
      button.dataset.catalogType = definition.type; button.dataset.catalogKind = "node";
      setText(button, definition.label); button.title = definition.description ?? definition.type;
      nodeOrder.push(button);
      this.actions.set(button, () => this.commands.createNode(definition.type));
    }
    this.prune(this.nodeButtons, nodeKeys);
    orderChildren(this.nodes, nodeOrder);
    const selected = snapshot.selection.primary;
    let owner: Owner | undefined;
    if (selected?.kind === "node" || selected?.kind === "connection") owner = { kind: selected.kind, id: selected.id };
    else if (selected?.kind === "block") owner = blockOwner(snapshot.document, selected.id);
    const entity = owner?.kind === "node" ? snapshot.document.nodes.find(node => node.id === owner.id)
      : owner?.kind === "connection" ? snapshot.document.connections.find(connection => connection.id === owner.id) : undefined;
    const slots = owner?.kind === "node" ? getNodeRules(snapshot.schema, snapshot.document, owner.id)?.blockSlots
      : entity ? snapshot.schema.connections.find(definition => definition.type === entity.type)?.blockSlots : undefined;
    const blockKeys = new Set<string>();
    const blockOrder: HTMLElement[] = [];
    for (const definition of snapshot.schema.blocks) {
      if (blockTypes && !blockTypes.has(definition.type)) continue;
      const destinations = owner && slots ? slots.filter(slot => canCreateBlock(snapshot.schema, snapshot.document, owner!, slot.id, definition.type)) : [];
      const entries = destinations.length ? destinations : [undefined];
      for (const slot of entries) {
        const key = JSON.stringify([definition.type, owner?.kind, owner?.id, slot?.id]); blockKeys.add(key);
        const button = this.button(this.blockButtons, key, this.blocks);
        button.dataset.catalogType = definition.type; button.dataset.catalogKind = "block";
        button.disabled = !slot || !owner;
        setText(button, slot ? `${definition.label} → ${slot.label}` : definition.label);
        blockOrder.push(button);
        button.title = slot ? definition.description ?? definition.type : "Select a compatible node or connection.";
        if (slot && owner) {
          const destination = owner;
          this.actions.set(button, () => this.commands.createBlock(destination, slot.id, definition.type));
        }
      }
    }
    this.prune(this.blockButtons, blockKeys);
    orderChildren(this.blocks, blockOrder);
    const showGroupTitles = filter.nodes === undefined && filter.blocks === undefined || nodeOrder.length > 0 && blockOrder.length > 0;
    this.nodeTitle.hidden = !showGroupTitles || nodeOrder.length === 0;
    this.blockTitle.hidden = !showGroupTitles || blockOrder.length === 0;
  }

  /** Removes only the owned catalog content and listeners. */
  dispose(): void { this.root.removeEventListener("click", this.listener); this.root.remove(); this.nodeButtons.clear(); this.blockButtons.clear(); }

  private button(buttons: Map<string, HTMLButtonElement>, key: string, parent: HTMLElement): HTMLButtonElement {
    let button = buttons.get(key);
    if (!button) {
      button = this.container.ownerDocument.createElement("button"); button.type = "button";
      button.style.cssText = "display:block;width:100%;text-align:left;margin:4px 0;overflow-wrap:anywhere";
      buttons.set(key, button); parent.append(button);
    }
    return button;
  }

  private prune(buttons: Map<string, HTMLButtonElement>, retained: ReadonlySet<string>): void {
    for (const [key, button] of buttons) if (!retained.has(key)) { button.remove(); buttons.delete(key); }
  }
}

function blockOwner(document: EditorDocument, id: string): Owner | undefined {
  const contains = (owner: NodeDocument | ConnectionDocument) => Object.values(owner.blocks).some(blocks => blocks.some((block: BlockDocument) => block.id === id));
  const node = document.nodes.find(contains);
  if (node) return { kind: "node", id: node.id };
  const connection = document.connections.find(contains);
  return connection ? { kind: "connection", id: connection.id } : undefined;
}
