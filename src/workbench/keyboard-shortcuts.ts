/** Context for one root-scoped keyboard shortcut. */
export interface KeyboardShortcutContext {
  readonly isTextInput: boolean;
  readonly target: EventTarget | null;
}

/** Exact key/modifier matching with editable-control suppression by default. */
export interface KeyboardShortcut {
  readonly key?: string;
  readonly code?: string;
  readonly ctrlOrMeta?: boolean;
  readonly shift?: boolean;
  readonly alt?: boolean;
  readonly allowInTextInput?: boolean;
  readonly preventDefault?: boolean;
  readonly when?: (context: KeyboardShortcutContext, event: KeyboardEvent) => boolean;
  readonly execute: (event: KeyboardEvent, context: KeyboardShortcutContext) => void;
}

/** Recognizes text controls across document realms without ambient DOM constructors. */
export function isTextEditingTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== "object") return false;
  const element = target as HTMLElement;
  return element.isContentEditable === true || ["INPUT", "TEXTAREA", "SELECT"].includes(String(element.tagName).toUpperCase());
}

/** Builds a handler; attach it to the owning root instead of the global document. */
export function createKeyboardShortcutHandler(shortcuts: readonly KeyboardShortcut[]): (event: KeyboardEvent) => boolean {
  return event => {
    const target = event.composedPath?.()[0] as EventTarget | undefined ?? event.target;
    const context = { target, isTextInput: isTextEditingTarget(target) };
    for (const shortcut of shortcuts) {
      if ((shortcut.code !== undefined && shortcut.code !== event.code)
        || (shortcut.key !== undefined && shortcut.key.toLowerCase() !== event.key.toLowerCase())
        || Boolean(shortcut.ctrlOrMeta) !== Boolean(event.ctrlKey || event.metaKey)
        || Boolean(shortcut.shift) !== Boolean(event.shiftKey)
        || Boolean(shortcut.alt) !== Boolean(event.altKey)
        || (!shortcut.allowInTextInput && context.isTextInput)
        || (shortcut.when && !shortcut.when(context, event))) continue;
      if (shortcut.preventDefault !== false) event.preventDefault();
      shortcut.execute(event, context);
      return true;
    }
    return false;
  };
}
