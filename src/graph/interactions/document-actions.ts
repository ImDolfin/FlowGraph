import { ELEMENT_KIND, type BlockDocument, type EditorSelection, type ElementTarget } from "../../contracts/document.js";
import type { BlockSlotSchema } from "../../contracts/schema.js";
import { getDocumentIndex } from "../../core/indexes.js";
import type { DocumentDraft } from "../../editing/document-draft.js";
import type { DocumentModel } from "../../editing/document-model.js";
import { canPasteBlocks, getNodeRules } from "../../editing/permissions.js";
import { EDIT_OUTCOME_KIND, type GraphClipboard } from "../../editing/types.js";
import { layoutNodes, removeSelection } from "../commands.js";
import { GRAPH_DOM_ATTRIBUTES, closestGraphAttribute } from "../dom-hooks.js";
import { selectedNodeIds } from "./selection.js";
import { SelectionController } from "./selection-controller.js";
import type { GraphWorkspace } from "./workspace.js";

const PASTE_OFFSET_STEP = 48;

type Owner = { readonly kind: typeof ELEMENT_KIND.node | typeof ELEMENT_KIND.connection; readonly id: string };
interface Location {
  owner: Owner;
  slot: string;
  blocks: readonly BlockDocument[];
  index: number;
}

interface DocumentActionHooks {
  readonly cancelGesture: () => void;
  readonly retireReconnect: () => void;
  readonly render: () => void;
  readonly invalidateCommands: () => void;
  readonly onChange: () => void;
  readonly isActive: () => boolean;
}

/** Applies selection and authored edits while retaining instance clipboard state. */
export class GraphDocumentActions {
  /** Tracks group selection and reconciles external changes. */
  readonly selectionController = new SelectionController();
  /** Node marks shared by selection and navigation. */
  readonly marks = this.selectionController.marks;
  /** Whether this instance is publishing its own edit or selection. */
  localMutation = false;
  private clipboard: GraphClipboard | null = null;
  private pasteCount = 0;

  /** Binds mutations to the mounted workspace and its view lifecycle. */
  constructor(
    private readonly model: DocumentModel,
    private readonly workspace: GraphWorkspace,
    private readonly hooks: DocumentActionHooks,
  ) {}

  /** Reports whether paste has captured content in this instance. */
  get hasClipboard(): boolean {
    return this.clipboard !== null;
  }

  /** Commits an edit, renders its outcome and returns whether it was accepted. */
  perform(label: string, edit: (draft: DocumentDraft) => void): boolean {
    const tree = this.workspace.root.getRootNode() as Document | ShadowRoot;
    const ownedFocus = tree.activeElement !== null && this.workspace.root.contains(tree.activeElement);

    this.hooks.cancelGesture();
    this.workspace.menuView.hide();
    this.workspace.status.textContent = "";

    try {
      const selection = this.model.selection;
      // This edit renders its own outcome, so the model subscription can skip its notification.
      this.localMutation = true;
      const outcome = this.model.transact(label, edit);
      this.localMutation = false;
      if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
        this.workspace.status.textContent =
          outcome.diagnostics.map((issue) => issue.message).join(" ") || "The edit was rejected.";
      }

      this.selectionController.acceptEdit(selection, this.model.selection);
      this.hooks.render();
      this.hooks.onChange?.();
      return outcome.kind === EDIT_OUTCOME_KIND.accepted;
    } catch (error) {
      this.workspace.status.textContent = error instanceof Error ? error.message : "The edit failed.";
      this.hooks.render();
      return false;
    } finally {
      this.localMutation = false;
      if (
        ownedFocus &&
        this.hooks.isActive() &&
        this.workspace.root.isConnected &&
        !this.workspace.root.contains(tree.activeElement)
      ) {
        this.workspace.root.focus({ preventScroll: true });
      }
    }
  }

  /** Removes marked nodes or explicitly selected authored elements. */
  deleteSelection(): void {
    this.hooks.retireReconnect();
    const targets: Exclude<ElementTarget, { kind: typeof ELEMENT_KIND.document }>[] = this.marks.size
      ? [...this.marks].map((id) => ({ kind: ELEMENT_KIND.node, id }))
      : this.model.snapshot.selection.targets.filter(
          (target): target is Exclude<ElementTarget, { kind: typeof ELEMENT_KIND.document }> =>
            target.kind !== ELEMENT_KIND.document,
        );
    if (!targets.length) {
      return;
    }

    this.perform("Delete selection", (draft) => removeSelection(draft, targets));
  }

  /** Captures the current authored selection as a detached clipboard. */
  copy(): void {
    this.hooks.retireReconnect();
    const selection = this.model.snapshot.selection;
    const targets: ElementTarget[] =
      selection.primary?.kind !== ELEMENT_KIND.block && this.marks.size
        ? [...this.marks].map((id) => ({ kind: ELEMENT_KIND.node, id }))
        : selection.targets.filter((target) => target.kind === ELEMENT_KIND.node || target.kind === ELEMENT_KIND.block);
    if (!targets.length) {
      this.workspace.status.textContent = "Select nodes or blocks to copy.";
      return;
    }

    this.clipboard = this.model.copy({ targets });
    this.pasteCount = 0;
    this.workspace.status.textContent = "Selection copied.";
    this.hooks.invalidateCommands();
    this.hooks.onChange?.();
  }

  /** Pastes captured content using the current compatible owner and slot. */
  paste(): void {
    this.hooks.retireReconnect();
    if (!this.clipboard) {
      return;
    }

    const clipboard = this.clipboard;
    let owner: Owner | undefined, slot: string | undefined;
    if (clipboard.blocks.length) {
      const primary = this.model.snapshot.selection.primary;
      if (primary?.kind === ELEMENT_KIND.block) {
        const location = this.blockLocation(primary.id);
        owner = location?.owner;
        slot = location?.slot;
      } else if (primary?.kind === ELEMENT_KIND.node || primary?.kind === ELEMENT_KIND.connection) {
        owner = { kind: primary.kind, id: primary.id };
      }

      if (owner && slot === undefined) {
        const snapshot = this.model.snapshot;
        slot = this.slots(owner).find((candidate) =>
          canPasteBlocks(snapshot.schema, snapshot.document, owner!, candidate.id, clipboard.blocks),
        )?.id;
      }

      if (!owner || slot === undefined) {
        this.workspace.status.textContent = "Select a compatible node or connection slot before pasting blocks.";
        return;
      }
    }

    // Each successful paste steps farther from the copied position.
    const offset = PASTE_OFFSET_STEP * (this.pasteCount + 1);
    if (
      this.perform("Paste selection", (draft) => {
        draft.paste(clipboard, { offset: { x: offset, y: offset }, owner, slot });
      })
    ) {
      this.pasteCount++;
    }
  }

  /** Resolves the marked or selected nodes used for navigation. */
  selectedNodeIds(): string[] {
    const snapshot = this.model.snapshot;
    return this.marks.size ? [...this.marks] : selectedNodeIds(snapshot.document, snapshot.selection);
  }

  /** Resolves only directly selected or marked nodes for authoring. */
  authoringNodeIds(): string[] {
    return this.marks.size
      ? [...this.marks]
      : this.model.snapshot.selection.targets.flatMap((target) => (target.kind === ELEMENT_KIND.node ? [target.id] : []));
  }

  /** Resolves declared block slots for an authored owner. */
  slots(owner: Owner): readonly BlockSlotSchema[] {
    const snapshot = this.model.snapshot;
    if (owner.kind === ELEMENT_KIND.node) {
      return getNodeRules(snapshot.schema, snapshot.document, owner.id)?.blockSlots ?? [];
    }

    const connection = snapshot.document.connections.find((item) => item.id === owner.id);
    return snapshot.schema.connections.find((item) => item.type === connection?.type)?.blockSlots ?? [];
  }

  /** Resolves the owner, slot and sibling list of a block. */
  blockLocation(id: string): Location | undefined {
    const index = getDocumentIndex(this.model.schema, this.model.document);
    const location = index.blockLocation(id);
    if (!location) {
      return undefined;
    }

    const entity = index.entity(location.owner) as {
      readonly blocks: Readonly<Record<string, readonly BlockDocument[]>>;
    };
    return { ...location, blocks: entity.blocks[location.slot]! };
  }

  /** Publishes selection and clears any armed reconnection. */
  select(selection: EditorSelection): void {
    this.hooks.retireReconnect();
    this.selectionController.select(selection);
    this.setSelection(selection);
    this.hooks.onChange?.();
  }

  private setSelection(selection: EditorSelection): void {
    this.localMutation = true;
    try {
      this.model.select(selection);
      this.selectionController.acceptLocal(this.model.selection);
    } finally {
      this.localMutation = false;
    }
  }

  /** Selects the authored element represented by a DOM target. */
  selectTarget(target: Element, additive: boolean): void {
    const block = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.blockId);
    const node = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.nodeId);
    const connection = closestGraphAttribute(target, GRAPH_DOM_ATTRIBUTES.connectionId);

    if (block) {
      this.select({ targets: [{ kind: ELEMENT_KIND.block, id: block }], primary: { kind: ELEMENT_KIND.block, id: block } });
    } else if (node) {
      this.selectNode(node, additive);
    } else if (connection) {
      this.select({
        targets: [{ kind: ELEMENT_KIND.connection, id: connection }],
        primary: { kind: ELEMENT_KIND.connection, id: connection },
      });
    }
  }

  /** Applies node selection and mark rules. */
  selectNode(id: string, additive: boolean, preserveGroup = false): void {
    this.select(this.selectionController.click(this.model.selection, id, additive, preserveGroup));
  }

  /** Toggles the primary node's mark while retaining primary selection. */
  toggleMark(): void {
    const selection = this.selectionController.toggle(this.model.selection);
    if (!selection) {
      return;
    }

    this.setSelection(selection);
    this.hooks.render();
    this.hooks.onChange?.();
  }

  /** Clears group marks without changing the selected inspector target. */
  clearMarks(): void {
    this.setSelection(this.selectionController.clear(this.model.selection));
    this.hooks.render();
    this.hooks.onChange?.();
  }

  /** Applies a stable route-layer layout as one undoable document transaction. */
  layoutGraph(): void {
    this.perform("Grid layout", (draft) => layoutNodes(draft, this.model.document));
  }
}

export type { Owner };
