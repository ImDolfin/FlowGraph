import { createEditor, type EditorSession } from "../application/index.js";
import { SLOT_ATTRIBUTE } from "./ui/runtime-values.js";
import { TOOLBAR_START_SLOT } from "./dom-hooks.js";
import type { WorkbenchOptions } from "./types.js";

/** Creates the mount-owned editor. Observation delivery starts after the panel views are attached. */
export function createWorkbenchEditor(options: WorkbenchOptions): EditorSession {
  const { schema, document, documentOptions, actions, operations, dataOptions, metadataHints } = options;
  return createEditor({ schema, document, documentOptions, actions, operations, dataOptions, metadataHints });
}

/** Mounts the shell, restoring the caller's toolbar element if initialization fails. */
export function attachWorkbench(
  container: HTMLElement,
  root: HTMLElement,
  options: Pick<WorkbenchOptions, "toolbarStart">,
  initialize: () => void,
  dispose: () => void,
): void {
  const toolbarSource = options.toolbarStart
    ? {
        element: options.toolbarStart,
        parent: options.toolbarStart.parentNode,
        next: options.toolbarStart.nextSibling,
        slot: options.toolbarStart.getAttribute(SLOT_ATTRIBUTE),
      }
    : null;

  try {
    container.append(root);
    // Connect the shell before initialization so its layout can measure it.
    initialize();
    if (toolbarSource) {
      toolbarSource.element.slot = TOOLBAR_START_SLOT;
      root.append(toolbarSource.element);
    }
  } catch (error) {
    dispose();
    if (toolbarSource) {
      const { element, parent, next, slot } = toolbarSource;
      if (parent) {
        parent.insertBefore(element, next?.parentNode === parent ? next : null);
      } else {
        element.remove();
      }
      if (slot === null) {
        element.removeAttribute(SLOT_ATTRIBUTE);
      } else {
        element.setAttribute(SLOT_ATTRIBUTE, slot);
      }
    }
    throw error;
  }
}
