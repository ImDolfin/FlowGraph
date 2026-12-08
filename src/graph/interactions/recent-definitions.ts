import type { KeyValueStorage } from "../../ui/dom.js";
import { recordRecent, restoreRecents, type RecentTypes } from "./menus.js";

/** Owns bounded recent definition keys and their optional instance storage. */
export class RecentDefinitions {
  readonly value: RecentTypes;
  constructor(
    private readonly storage?: KeyValueStorage,
    private readonly key?: string,
  ) {
    let restored: unknown;
    try {
      if (storage && key) {
        restored = JSON.parse(storage.getItem(`flowgraph.graph.v1:${key}`) ?? "null");
      }
    } catch {
      /* Optional storage may be unavailable. */
    }

    this.value = restoreRecents(restored);
  }

  record(kind: keyof RecentTypes, type: string): void {
    recordRecent(this.value, kind, type);
    this.save();
  }

  clear(): void {
    this.value.nodes.length = 0;
    this.value.blocks.length = 0;
    this.save();
  }

  private save(): void {
    try {
      if (this.storage && this.key) {
        this.storage.setItem(`flowgraph.graph.v1:${this.key}`, JSON.stringify(this.value));
      }
    } catch {
      /* Accepted edits do not depend on UI storage. */
    }
  }
}
