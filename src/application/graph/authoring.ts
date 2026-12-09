import {
  AUTHORED_PROPERTY,
  DIAGNOSTIC_SEVERITY,
  ELEMENT_KIND,
  FLOW_GRAPH_ERROR_CODES,
  type BlockDocument,
  type BlockSlotSchema,
  type Diagnostic,
  type EditorSelection,
  type ElementTarget,
  type IdentifiedElementKind,
  type Point,
  type PortReference,
} from "../../contracts/index.js";
import {
  canPasteBlocks,
  getDocumentIndex,
  getNodeRules,
  hasElementTarget,
  type DocumentDraft,
  type GraphClipboard,
  type NodeCreationOptions,
  type OwnerTarget,
  type PasteOptions,
} from "../../model/index.js";
import { EDIT_OUTCOME_KIND, type DocumentModel, type EditOutcome } from "../document/index.js";
import { graphLayout, nodePosition } from "./layout.js";
import { SelectionController } from "./selection.js";

type AuthoredTarget = Exclude<ElementTarget, { kind: typeof ELEMENT_KIND.document }>;
const REMOVAL_ORDER = { [ELEMENT_KIND.block]: 0, [ELEMENT_KIND.connection]: 1, [ELEMENT_KIND.node]: 2 } as const;
const PASTE_OFFSET_STEP = 48;
const PASTE_DESTINATION_ISSUE: Diagnostic = Object.freeze({
  code: FLOW_GRAPH_ERROR_CODES.blockIncompatible,
  severity: DIAGNOSTIC_SEVERITY.error,
  message: "Select a compatible node or connection slot before pasting blocks.",
});

/** A node or connection that can own blocks. */
export type GraphBlockOwner = OwnerTarget;

/** An authored block's owner, slot and position in the slot. */
export interface GraphBlockLocation {
  /** Element that owns the block. */
  readonly owner: GraphBlockOwner;
  /** ID of the slot containing the block. */
  readonly slot: string;
  /** Zero-based index in the slot. */
  readonly index: number;
  /** Read-only authored contents of the slot. */
  readonly blocks: readonly BlockDocument[];
}

/** Applies graph authoring commands to a document model and owns local node marks and clipboard state. */
export class GraphAuthoring {
  private readonly selection = new SelectionController();
  private updatingSelection = false;
  private clipboard: GraphClipboard | null = null;
  private pasteCount = 0;

  /** Uses the supplied model's schema, policy, identity allocation and history. */
  constructor(private readonly model: DocumentModel) {}

  /** Returns a detached list of the currently marked node IDs in mark order. */
  get markedNodeIds(): readonly string[] {
    this.synchronizeSelection();
    return [...this.selection.marks];
  }

  /** Reports whether a graph fragment has been copied. */
  get hasClipboard(): boolean {
    return this.clipboard !== null;
  }

  /** Explains why copied standalone blocks cannot be pasted into the current selection. */
  get pasteIssue(): Diagnostic | undefined {
    return this.clipboard?.blocks.length && !this.pasteDestination(this.clipboard) ? PASTE_DESTINATION_ISSUE : undefined;
  }

  /** Selects authored targets. A node primary retains existing marks unless marks are supplied. */
  select(selection: EditorSelection, markedNodeIds?: readonly string[]): void {
    this.synchronizeSelection();
    this.selection.select(selection, markedNodeIds);
    this.publishSelection(selection);
  }

  /** Selects a node, optionally toggling its mark or preserving a group containing it. */
  selectNode(id: string, additive = false, preserveGroup = false): void {
    this.synchronizeSelection();
    this.publishSelection(this.selection.click(this.model.selection, id, additive, preserveGroup));
  }

  /** Selects and marks every authored node in document order, with the first node primary. */
  selectAllNodes(): void {
    const ids = this.model.document.nodes.map((node) => node.id);
    const targets = ids.map((id) => ({ kind: ELEMENT_KIND.node, id }));
    this.select({ targets, ...(targets.length ? { primary: targets[0] } : {}) }, ids);
  }

  /** Toggles the primary node's mark and reports whether a primary node was present. */
  toggleMark(): boolean {
    this.synchronizeSelection();
    const selection = this.selection.toggle(this.model.selection);
    if (!selection) {
      return false;
    }

    this.publishSelection(selection);
    return true;
  }

  /** Clears node marks and keeps the primary selection. */
  clearMarks(): void {
    this.publishSelection(this.selection.clear(this.model.selection));
  }

  /** Returns marked nodes or, when there are no marks, explicitly selected nodes. */
  authoringNodeIds(): readonly string[] {
    const marks = this.markedNodeIds;
    return marks.length
      ? marks
      : this.model.selection.targets.flatMap((target) => (target.kind === ELEMENT_KIND.node ? [target.id] : []));
  }

  /** Copies marks or selected nodes and blocks, resetting the paste offset on success. */
  copy(): boolean {
    const marks = this.markedNodeIds;
    const selection = this.model.selection;
    const targets: ElementTarget[] =
      selection.primary?.kind !== ELEMENT_KIND.block && marks.length
        ? marks.map((id) => ({ kind: ELEMENT_KIND.node, id }))
        : selection.targets.filter((target) => target.kind === ELEMENT_KIND.node || target.kind === ELEMENT_KIND.block);
    if (!targets.length) {
      return false;
    }

    this.clipboard = this.model.copy({ targets });
    this.pasteCount = 0;
    return true;
  }

  /** Pastes copies with fresh identities. Each accepted paste advances the coordinate offset by 48. */
  paste(): EditOutcome {
    const clipboard = this.clipboard;
    if (!clipboard) {
      return this.unchanged();
    }

    const destination = this.pasteDestination(clipboard);
    if (!destination) {
      return { kind: EDIT_OUTCOME_KIND.rejected, changeId: this.model.changeId, diagnostics: [PASTE_DESTINATION_ISSUE] };
    }

    const offset = PASTE_OFFSET_STEP * (this.pasteCount + 1);
    const outcome = this.model.transact("Paste selection", (draft) => {
      draft.paste(clipboard, { ...destination, offset: { x: offset, y: offset } });
    });
    if (outcome.kind === EDIT_OUTCOME_KIND.accepted && this.clipboard === clipboard) {
      this.pasteCount++;
    }

    return outcome;
  }

  /** Deletes marked nodes or selected authored targets, including their owned and incident content. */
  deleteSelection(): EditOutcome {
    const marks = this.markedNodeIds;
    const targets: AuthoredTarget[] = marks.length
      ? marks.map((id) => ({ kind: ELEMENT_KIND.node, id }))
      : this.model.selection.targets.filter((target): target is AuthoredTarget => target.kind !== ELEMENT_KIND.document);
    if (!targets.length) {
      return this.unchanged();
    }

    return this.model.transact("Delete selection", (draft) => {
      for (const target of targets.sort((a, b) => REMOVAL_ORDER[a.kind] - REMOVAL_ORDER[b.kind])) {
        // An earlier removal can cascade to this target.
        if (hasElementTarget(draft.snapshot.document, target)) {
          draft.remove(target);
        }
      }
    });
  }

  /** Creates and selects a node with its declared defaults. */
  createNode(type: string, options?: NodeCreationOptions): EditOutcome {
    return this.model.transact("Add node", (draft) => {
      selectCreated(draft, ELEMENT_KIND.node, draft.createNode(type, options));
    });
  }

  /** Creates and selects a node connected to the supplied output in the same transaction. */
  createConnectedNode(
    nodeType: string,
    connectionType: string,
    source: PortReference,
    inputPortId: string,
    options?: NodeCreationOptions,
  ): EditOutcome {
    return this.model.transact("Add connected node", (draft) => {
      const id = draft.createNode(nodeType, options);
      draft.createConnection(connectionType, source, { nodeId: id, portId: inputPortId });
      selectCreated(draft, ELEMENT_KIND.node, id);
    });
  }

  /** Creates and selects a connection between a compatible output and input. */
  createConnection(type: string, source: PortReference, target: PortReference): EditOutcome {
    return this.model.transact("Connect nodes", (draft) => {
      selectCreated(draft, ELEMENT_KIND.connection, draft.createConnection(type, source, target));
    });
  }

  /** Selects an existing connection after changing its endpoints and optional type in one edit. */
  reconnect(id: string, source: PortReference, target: PortReference, type?: string): EditOutcome {
    const previous = this.model.document.connections.find((connection) => connection.id === id);
    return this.model.transact("Reconnect nodes", (draft) => {
      if (type !== undefined && previous?.type !== type) {
        draft.changeType({ kind: ELEMENT_KIND.connection, id }, type);
      }

      draft.setEndpoints(id, source, target);
      selectCreated(draft, ELEMENT_KIND.connection, id);
    });
  }

  /** Moves nodes to explicit world positions in one edit. */
  moveNodes(positions: ReadonlyMap<string, Point>): EditOutcome {
    return this.positionNodes(positions.size > 1 ? "Move nodes" : "Move node", positions);
  }

  /** Displaces marked or selected nodes from their authored or fallback positions. */
  nudgeNodes(delta: Point): EditOutcome {
    const ids = new Set(this.authoringNodeIds());
    const document = this.model.document;
    const positions = new Map<string, Point>();
    document.nodes.forEach((node, index) => {
      if (ids.has(node.id)) {
        const point = nodePosition(document, index);
        positions.set(node.id, { x: point.x + delta.x, y: point.y + delta.y });
      }
    });

    return this.positionNodes("Nudge nodes", positions);
  }

  /** Applies a stable route-layer grid as one undoable edit. */
  layout(): EditOutcome {
    return this.positionNodes("Grid layout", graphLayout(this.model.document));
  }

  /**
   * Sets an explicit connection position, retaining unfamiliar properties of any existing point.
   * The optional label is passed to the edit policy and model notifications.
   */
  moveConnectionPosition(id: string, position: Point, label = "Move link marker"): EditOutcome {
    const existing = this.model.document.connections.find((connection) => connection.id === id)?.position;
    return this.model.transact(label, (draft) => {
      setPosition(draft, { kind: ELEMENT_KIND.connection, id }, position, existing);
    });
  }

  /** Removes the authored connection position and restores automatic positioning. */
  resetConnectionPosition(id: string): EditOutcome {
    return this.model.transact("Reset link position", (draft) => {
      draft.unset({ kind: ELEMENT_KIND.connection, id }, [AUTHORED_PROPERTY.position]);
    });
  }

  /** Creates and selects a block in an accepting owner slot. */
  createBlock(owner: GraphBlockOwner, slot: string, type: string): EditOutcome {
    return this.model.transact("Add block", (draft) => {
      selectCreated(draft, ELEMENT_KIND.block, draft.createBlock(owner, slot, type));
    });
  }

  /** Moves a block to a zero-based index in its existing slot. */
  moveBlock(id: string, index: number): EditOutcome {
    return this.model.transact("Move block", (draft) => draft.moveBlock(id, index));
  }

  /** Deletes the block with the given authored ID. */
  deleteBlock(id: string): EditOutcome {
    return this.model.transact("Delete block", (draft) => draft.remove({ kind: ELEMENT_KIND.block, id }));
  }

  /** Returns the current effective block slots of an owner. */
  slots(owner: GraphBlockOwner): readonly BlockSlotSchema[] {
    const { schema, document } = this.model.snapshot;
    if (owner.kind === ELEMENT_KIND.node) {
      return getNodeRules(schema, document, owner.id)?.blockSlots ?? [];
    }

    const connection = document.connections.find((item) => item.id === owner.id);
    return schema.connections.find((item) => item.type === connection?.type)?.blockSlots ?? [];
  }

  /** Returns the block's current owner, slot, index and sibling list, if present. */
  blockLocation(id: string): GraphBlockLocation | undefined {
    const index = getDocumentIndex(this.model.schema, this.model.document);
    const location = index.blockLocation(id);
    if (!location) {
      return undefined;
    }

    const entity = index.entity(location.owner) as { readonly blocks: Readonly<Record<string, readonly BlockDocument[]>> };
    return { ...location, blocks: entity.blocks[location.slot]! };
  }

  private pasteDestination(clipboard: GraphClipboard): PasteOptions | undefined {
    if (!clipboard.blocks.length) {
      return {};
    }

    const { schema, document, selection } = this.model.snapshot;
    const primary = selection.primary;
    if (primary?.kind === ELEMENT_KIND.block) {
      const location = this.blockLocation(primary.id);
      return location ? { owner: location.owner, slot: location.slot } : undefined;
    }

    if (primary?.kind === ELEMENT_KIND.node || primary?.kind === ELEMENT_KIND.connection) {
      const owner = { kind: primary.kind, id: primary.id };
      const slot = this.slots(owner).find(
        (candidate) => canPasteBlocks(schema, document, owner, candidate.id, clipboard.blocks),
      );
      return slot ? { owner, slot: slot.id } : undefined;
    }

    return undefined;
  }

  private positionNodes(label: string, positions: ReadonlyMap<string, Point>): EditOutcome {
    const index = getDocumentIndex(this.model.schema, this.model.document);
    return this.model.transact(label, (draft) => {
      for (const [id, position] of positions) {
        const existing = index.node(id)?.position;
        draft.set({ kind: ELEMENT_KIND.node, id }, [AUTHORED_PROPERTY.position], {
          ...existing,
          x: position.x,
          y: position.y,
        });
      }
    });
  }

  private unchanged(): EditOutcome {
    return { kind: EDIT_OUTCOME_KIND.unchanged, changeId: this.model.changeId, diagnostics: [] };
  }

  private synchronizeSelection(): void {
    if (!this.updatingSelection) {
      this.selection.synchronize(this.model.selection, this.model.document);
    }
  }

  private publishSelection(selection: EditorSelection): void {
    const updating = this.updatingSelection;
    this.updatingSelection = true;
    try {
      this.model.select(selection);
      this.selection.acceptLocal(this.model.selection);
    } finally {
      this.updatingSelection = updating;
    }
  }
}

function selectCreated(draft: DocumentDraft, kind: IdentifiedElementKind, id: string): void {
  const target = { kind, id };
  draft.select({ targets: [target], primary: target });
}

function setPosition(draft: DocumentDraft, target: AuthoredTarget, position: Point, existing: Point | null | undefined): void {
  if (existing != null) {
    draft.set(target, [AUTHORED_PROPERTY.position, "x"], position.x);
    draft.set(target, [AUTHORED_PROPERTY.position, "y"], position.y);
  } else {
    draft.set(target, [AUTHORED_PROPERTY.position], { x: position.x, y: position.y });
  }
}
