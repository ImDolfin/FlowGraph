import { ELEMENT_KIND, type EditorDocument, type EditorSelection, type ElementTarget } from "../../../contracts/index.js";

/** Owns group marks and their synchronization with external model selection changes. */
export class SelectionController {
  readonly marks = new Set<string>();
  private observed: EditorSelection | undefined;

  /** Local mark changes may deliberately retain the same primary inspector target. */
  acceptLocal(selection: EditorSelection): void {
    this.observed = selection;
  }

  /** Applies a node click without losing an existing group at drag start. */
  click(current: EditorSelection, id: string, additive: boolean, preserveGroup = false): EditorSelection {
    let primaryId = id;
    if (additive) {
      if (this.marks.has(id)) {
        this.marks.delete(id);
        // The set keeps click order. Prefer the most recently marked node as the new primary.
        primaryId = [...this.marks].at(-1) ?? id;
      } else {
        this.marks.add(id);
      }
    } else if (!preserveGroup || !this.marks.has(id)) {
      this.marks.clear();
      this.marks.add(id);
    }

    const targets: ElementTarget[] = [
      ...(additive
        ? current.targets.filter((target) => target.kind !== ELEMENT_KIND.node && target.kind !== ELEMENT_KIND.document)
        : []),
      ...[...this.marks].map((id) => ({ kind: ELEMENT_KIND.node, id })),
    ];
    // A primary inspector target must still appear in the selection after the last mark is removed.
    if (!targets.some((target) => target.kind === ELEMENT_KIND.node && target.id === primaryId)) {
      targets.push({ kind: ELEMENT_KIND.node, id: primaryId });
    }

    return { targets, primary: { kind: ELEMENT_KIND.node, id: primaryId } };
  }

  /** Toggles group membership while retaining the primary inspector target. */
  toggle(selection: EditorSelection): EditorSelection | undefined {
    const primary = selection.primary;
    if (primary?.kind !== ELEMENT_KIND.node) {
      return undefined;
    }

    if (this.marks.has(primary.id)) {
      this.marks.delete(primary.id);
    } else {
      this.marks.add(primary.id);
    }

    const ids = [...this.marks];
    // The inspector can keep its primary node even after the node leaves the move group.
    if (!ids.includes(primary.id)) {
      ids.push(primary.id);
    }

    return { targets: ids.map((id) => ({ kind: ELEMENT_KIND.node, id })), primary };
  }

  clear(selection: EditorSelection): EditorSelection {
    this.marks.clear();
    return selection.primary ? { targets: [selection.primary], primary: selection.primary } : selection;
  }

  /** Accepted edits that move primary selection replace group marks as one transition. */
  acceptEdit(before: EditorSelection, after: EditorSelection): void {
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      this.marks.clear();
      for (const target of after.targets) {
        if (target.kind === ELEMENT_KIND.node) {
          this.marks.add(target.id);
        }
      }
    }

    this.acceptLocal(after);
  }

  /** External selection/history changes replace marks, while unrelated authored edits retain them. */
  synchronize(selection: EditorSelection, document: EditorDocument): void {
    if (selection !== this.observed) {
      // Replacing an equivalent selection object should preserve the locally marked move group.
      if (JSON.stringify(selection) !== JSON.stringify(this.observed)) {
        this.marks.clear();
        for (const target of selection.targets) {
          if (target.kind === ELEMENT_KIND.node) {
            this.marks.add(target.id);
          }
        }
      }

      this.observed = selection;
    }

    // Authored edits may remove nodes without replacing the inspector selection.
    const ids = new Set(document.nodes.map((node) => node.id));
    for (const id of this.marks) {
      if (!ids.has(id)) {
        this.marks.delete(id);
      }
    }
  }

  select(selection: EditorSelection): void {
    if (!selection.targets.length || selection.primary?.kind !== ELEMENT_KIND.node) {
      this.marks.clear();
    }
  }
}
