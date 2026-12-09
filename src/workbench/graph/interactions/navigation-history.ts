import type { EditorSelection } from "../../../contracts/index.js";
import type { GraphViewport } from "../types.js";

const NAVIGATION_HISTORY_LIMIT = 30;

export interface Navigation {
  readonly viewport: GraphViewport;
  readonly selection: EditorSelection;
  readonly marks: readonly string[];
}

/** Bounded instance navigation, separate from authored undo/redo history. */
export class NavigationHistory {
  readonly back: Navigation[] = [];
  readonly forward: Navigation[] = [];
  constructor(private readonly limit: number = NAVIGATION_HISTORY_LIMIT) {}

  record(current: Navigation): void {
    if (JSON.stringify(this.back.at(-1)) !== JSON.stringify(current)) {
      this.push(this.back, current);
    }

    // Recording after going back starts a new branch even if the snapshot already matches.
    this.forward.length = 0;
  }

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
