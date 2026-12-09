import { EDIT_OUTCOME_KIND, type DocumentModel, type EditOutcome, type GraphAuthoring } from "../../../application/index.js";
import { ELEMENT_KIND, type EditorSelection } from "../../../contracts/index.js";
import { GRAPH_DOM_ATTRIBUTES, closestGraphAttribute } from "../dom-hooks.js";
import { selectedNodeIds } from "./selection.js";
import type { GraphWorkspace } from "./workspace.js";

interface DocumentActionHooks {
  readonly cancelGesture: () => void;
  readonly retireReconnect: () => void;
  readonly render: () => void;
  readonly invalidateCommands: () => void;
  readonly onChange: () => void;
  readonly isActive: () => boolean;
}

/** Bridges graph authoring commands to this view's focus, feedback and rendering. */
export class GraphDocumentActions {
  /** Whether this instance is publishing its own edit or selection. */
  localMutation = false;

  /** Binds the shared authoring commands to the mounted workspace lifecycle. */
  constructor(
    private readonly model: DocumentModel,
    readonly authoring: GraphAuthoring,
    private readonly workspace: GraphWorkspace,
    private readonly hooks: DocumentActionHooks,
  ) {}

  /** Runs a command, renders its outcome and returns whether it changed the document. */
  perform(edit: () => EditOutcome): boolean {
    const tree = this.workspace.root.getRootNode() as Document | ShadowRoot;
    const ownedFocus = tree.activeElement !== null && this.workspace.root.contains(tree.activeElement);

    this.hooks.cancelGesture();
    this.workspace.menuView.hide();
    this.workspace.status.textContent = "";

    try {
      // This edit renders its own outcome, so the model subscription can skip its notification.
      this.localMutation = true;
      const outcome = edit();
      this.localMutation = false;
      if (outcome.kind === EDIT_OUTCOME_KIND.rejected) {
        this.workspace.status.textContent =
          outcome.diagnostics.map((issue) => issue.message).join(" ") || "The edit was rejected.";
      }

      this.hooks.render();
      this.hooks.onChange();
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
    if (
      this.authoring.markedNodeIds.length ||
      this.model.selection.targets.some((target) => target.kind !== ELEMENT_KIND.document)
    ) {
      this.perform(() => this.authoring.deleteSelection());
    }
  }

  /** Captures the authored selection and updates clipboard feedback. */
  copy(): void {
    this.hooks.retireReconnect();
    if (!this.authoring.copy()) {
      this.workspace.status.textContent = "Select nodes or blocks to copy.";
      return;
    }

    this.workspace.status.textContent = "Selection copied.";
    this.hooks.invalidateCommands();
    this.hooks.onChange();
  }

  /** Pastes copied content into the current selection. */
  paste(): void {
    this.hooks.retireReconnect();
    if (!this.authoring.hasClipboard) {
      return;
    }

    const issue = this.authoring.pasteIssue;
    if (issue) {
      this.workspace.status.textContent = issue.message;
      return;
    }

    this.perform(() => this.authoring.paste());
  }

  /** Resolves the marked or selected nodes used for navigation. */
  selectedNodeIds(): readonly string[] {
    const marks = this.authoring.markedNodeIds;
    const snapshot = this.model.snapshot;
    return marks.length ? marks : selectedNodeIds(snapshot.document, snapshot.selection);
  }

  /** Publishes selection and clears any armed reconnection. */
  select(selection: EditorSelection, markedNodeIds?: readonly string[]): void {
    this.hooks.retireReconnect();
    this.publishSelection(() => this.authoring.select(selection, markedNodeIds));
    this.hooks.onChange();
  }

  /** Selects and marks all nodes. */
  selectAllNodes(): void {
    this.hooks.retireReconnect();
    this.publishSelection(() => this.authoring.selectAllNodes());
    this.hooks.onChange();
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
    this.hooks.retireReconnect();
    this.publishSelection(() => this.authoring.selectNode(id, additive, preserveGroup));
    this.hooks.onChange();
  }

  /** Toggles the primary node's mark while retaining primary selection. */
  toggleMark(): void {
    if (this.publishSelection(() => this.authoring.toggleMark())) {
      this.hooks.render();
      this.hooks.onChange();
    }
  }

  /** Clears group marks and keeps the selected inspector target. */
  clearMarks(): void {
    this.publishSelection(() => this.authoring.clearMarks());
    this.hooks.render();
    this.hooks.onChange();
  }

  /** Applies a route-layer layout through the view's edit lifecycle. */
  layoutGraph(): void {
    this.perform(() => this.authoring.layout());
  }

  private publishSelection<T>(select: () => T): T {
    this.localMutation = true;
    try {
      return select();
    } finally {
      this.localMutation = false;
    }
  }
}
