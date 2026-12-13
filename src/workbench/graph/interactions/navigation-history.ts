import type { EditorSelection } from "../../../contracts/index.js";
import type { GraphViewport } from "../types.js";

/** View transform and selection retained for Back and Forward. */
export interface Navigation {
  /** Detached canvas transform. */
  readonly viewport: GraphViewport;
  /** Primary and explicit selection. */
  readonly selection: EditorSelection;
  /** Independently marked node identities. */
  readonly marks: readonly string[];
}

/** Bounded instance navigation, separate from authored undo/redo history. */
export class NavigationHistory {
  /** Snapshots available through Back. */
  readonly back: Navigation[] = [];
  /** Snapshots available through Forward. */
  readonly forward: Navigation[] = [];

  /**
   * Creates empty navigation stacks.
   * @param limit Maximum retained snapshots per direction.
   */
  constructor(private readonly limit: number) {}

  /**
   * Records the current state before navigating and retires the forward branch.
   * @param current Snapshot before navigation.
   */
  record(current: Navigation): void {
    if (!this.limit) {
      return;
    }

    if (JSON.stringify(this.back.at(-1)) !== JSON.stringify(current)) {
      this.push(this.back, current);
    }

    // Recording after going back starts a new branch even if the snapshot already matches.
    this.forward.length = 0;
  }

  /**
   * Moves through history in one direction.
   * @param source Stack for the requested direction.
   * @param destination Stack for returning to the current snapshot.
   * @param current Snapshot before navigation.
   * @returns The requested snapshot, when present.
   */
  navigate(source: Navigation[], destination: Navigation[], current: Navigation): Navigation | undefined {
    const saved = source.pop();
    if (saved) {
      this.push(destination, current);
    }

    return saved;
  }

  private push(list: Navigation[], value: Navigation): void {
    list.push({ viewport: { ...value.viewport }, selection: value.selection, marks: [...value.marks] });
    if (list.length > this.limit) {
      list.shift();
    }
  }
}
