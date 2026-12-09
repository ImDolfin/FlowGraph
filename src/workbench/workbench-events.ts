import { RUNTIME_EVENT } from "../contracts/runtime-values.js";
import type { WorkbenchEventMap } from "./types.js";

/** Tracks instance-owned event subscriptions and isolates observer failures. */
export class WorkbenchEvents {
  private readonly events = new Map<keyof WorkbenchEventMap, Set<(value: never) => void>>();
  private readonly eventSubscriptions = new Set<() => void>();

  /** Uses the workbench lifetime and browser realm for delivery. */
  constructor(
    private readonly window: Window & typeof globalThis,
    private readonly disposed: () => boolean,
  ) {}

  /** Subscribes one listener until removal, abort or workbench disposal. */
  on<K extends keyof WorkbenchEventMap>(
    event: K,
    listener: (value: WorkbenchEventMap[K]) => void,
    signal?: AbortSignal,
  ): () => void {
    if (this.disposed() || signal?.aborted) {
      return () => undefined;
    }

    let listeners = this.events.get(event);
    if (!listeners) {
      listeners = new Set();
      this.events.set(event, listeners);
    }

    // Give each subscription its own entry so removing one leaves other registrations of that callback active.
    const entry = ((value: WorkbenchEventMap[K]) => listener(value)) as (value: never) => void;
    listeners.add(entry);
    const remove = () => {
      listeners!.delete(entry);
      this.eventSubscriptions.delete(remove);
      signal?.removeEventListener(RUNTIME_EVENT.abort, remove);
    };
    this.eventSubscriptions.add(remove);
    signal?.addEventListener(RUNTIME_EVENT.abort, remove, { once: true });

    return remove;
  }

  /** Publishes to a snapshot while honoring removals during dispatch. */
  emit<K extends keyof WorkbenchEventMap>(event: K, value: WorkbenchEventMap[K]): void {
    for (const listener of [...(this.events.get(event) ?? [])]) {
      if (this.disposed() || !this.events.get(event)?.has(listener)) {
        continue;
      }

      try {
        listener(value as never);
      } catch (error) {
        this.window.reportError?.(error);
      }
    }
  }

  /** Removes every listener and associated abort handler. */
  dispose(): void {
    for (const remove of [...this.eventSubscriptions]) {
      remove();
    }

    this.events.clear();
  }
}
