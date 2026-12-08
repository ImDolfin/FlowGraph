import { isTextEditingTarget } from "./dom.js";

/** One command shared by menus, shortcuts and application integrations. */
export interface EditorCommand<Context> {
  readonly id: string;
  readonly label: string;
  readonly icon?: string;
  readonly shortcut?: readonly string[];
  readonly enabled?: (context: Context, args?: unknown) => boolean;
  readonly run: (context: Context, args?: unknown) => void;
}

/** Instance-owned command definitions with one enablement and execution boundary. */
export class CommandRegistry<Context> {
  private readonly entries = new Map<string, EditorCommand<Context>>();
  private readonly listeners = new Set<() => void>();
  private readonly subscriptions = new Set<() => void>();
  private disposed = false;

  constructor(private readonly context: () => Context) {}

  /** Registers a unique command and returns an idempotent removal function. */
  register(command: EditorCommand<Context>): () => void {
    if (this.disposed) {
      throw new Error("This command registry has been disposed.");
    }

    if (!command.id || this.entries.has(command.id)) {
      throw new TypeError("Command IDs must be nonempty and unique.");
    }

    const entry = Object.freeze({
      ...command,
      ...(command.shortcut ? { shortcut: Object.freeze([...command.shortcut]) } : {}),
    });
    this.entries.set(entry.id, entry);
    this.invalidate();

    return () => {
      if (this.entries.get(entry.id) === entry) {
        this.entries.delete(entry.id);
        this.invalidate();
      }
    };
  }

  /** Returns false for missing, disabled or disposed commands. */
  enabled(id: string, args?: unknown): boolean {
    const command = this.entries.get(id);

    return !this.disposed && !!command && (command.enabled?.(this.context(), args) ?? true);
  }

  /** Executes a currently enabled command. Handler errors propagate to the caller. */
  execute(id: string, args?: unknown): boolean {
    if (!this.enabled(id, args)) {
      return false;
    }

    this.entries.get(id)!.run(this.context(), args);
    this.invalidate();

    return true;
  }

  /** Dispatches declared shortcuts on the owning root, retaining native text editing. */
  handleKey(event: KeyboardEvent): boolean {
    if (
      event.defaultPrevented ||
      isTextEditingTarget((event.composedPath?.()[0] as EventTarget | undefined) ?? event.target)
    ) {
      return false;
    }

    for (const command of this.entries.values()) {
      if (command.shortcut?.some((shortcut) => matchesShortcut(shortcut, event)) && this.execute(command.id)) {
        event.preventDefault();
        return true;
      }
    }

    return false;
  }

  /** Definitions in registration order. */
  list(): readonly EditorCommand<Context>[] {
    return Object.freeze([...this.entries.values()]);
  }

  /** Observes definition or enablement invalidation; optionally tied to a lifetime signal. */
  subscribe(listener: () => void, signal?: AbortSignal): () => void {
    if (this.disposed || signal?.aborted) {
      return () => undefined;
    }

    const entry = () => listener();
    this.listeners.add(entry);
    const remove = () => {
      this.listeners.delete(entry);
      this.subscriptions.delete(remove);
      signal?.removeEventListener("abort", remove);
    };
    this.subscriptions.add(remove);
    signal?.addEventListener("abort", remove, { once: true });

    return remove;
  }

  /** Notifies UI consumers after context-dependent enablement changes. */
  invalidate(): void {
    for (const listener of [...this.listeners]) {
      if (this.listeners.has(listener)) {
        try {
          listener();
        } catch {
          /* Observer failure cannot interrupt command ownership or other consumers. */
        }
      }
    }
  }

  /** Retires registrations and listeners; safe to repeat. */
  dispose(): void {
    this.disposed = true;
    for (const remove of [...this.subscriptions]) {
      remove();
    }

    this.entries.clear();
    this.listeners.clear();
  }
}

function matchesShortcut(shortcut: string, event: KeyboardEvent): boolean {
  const parts = shortcut.toLowerCase().split("+");
  const key = parts.pop();
  const mod = parts.includes("mod");

  return (
    key === event.key.toLowerCase() &&
    parts.includes("shift") === event.shiftKey &&
    parts.includes("alt") === event.altKey &&
    (mod
      ? event.ctrlKey || event.metaKey
      : parts.includes("ctrl") === event.ctrlKey && parts.includes("meta") === event.metaKey)
  );
}
