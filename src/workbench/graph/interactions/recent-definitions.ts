import type { KeyValueStorage } from "../../ui/dom.js";
import { recordRecent, restoreRecents, type RecentTypes } from "./menus.js";

// Scope optional storage to graph recents and their serialized format version.
const RECENT_DEFINITIONS_STORAGE_PREFIX = "flowgraph.graph.v1:";

/** Owns bounded recent definition keys and their optional instance storage. */
export class RecentDefinitions {
  /** Current recent lists, emptied when the limit is zero. */
  readonly value: RecentTypes;

  /** Whether this instance retains recent definitions. */
  get enabled(): boolean {
    return this.limit > 0;
  }

  /**
   * Restores the bounded recent lists for an instance.
   * @param limit Maximum retained keys per list.
   * @param storage Optional UI storage.
   * @param key Explicit instance storage scope.
   */
  constructor(
    private readonly limit: number,
    private readonly storage?: KeyValueStorage,
    private readonly key?: string,
  ) {
    let restored: unknown;
    try {
      if (limit && storage && key) {
        restored = JSON.parse(storage.getItem(`${RECENT_DEFINITIONS_STORAGE_PREFIX}${key}`) ?? "null");
      }
    } catch {
      /* Optional storage may be unavailable. */
    }

    this.value = restoreRecents(restored, limit);
  }

  /**
   * Records a created definition in its recent list.
   * @param kind List to update.
   * @param type Created definition's exact type key.
   */
  record(kind: keyof RecentTypes, type: string): void {
    if (!this.enabled) {
      return;
    }

    recordRecent(this.value, kind, type, this.limit);
    this.save();
  }

  /** Clears both lists and saves the empty state. */
  clear(): void {
    this.value.nodes.length = 0;
    this.value.blocks.length = 0;
    this.save();
  }

  private save(): void {
    try {
      if (this.storage && this.key) {
        this.storage.setItem(`${RECENT_DEFINITIONS_STORAGE_PREFIX}${this.key}`, JSON.stringify(this.value));
      }
    } catch {
      /* Accepted edits do not depend on UI storage. */
    }
  }
}
