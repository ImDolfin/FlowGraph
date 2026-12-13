import { createEditor, type EditorSession } from "../application/index.js";
import { SLOT_ATTRIBUTE } from "./ui/runtime-values.js";
import { TOOLBAR_START_SLOT } from "./dom-hooks.js";
import type { WorkbenchOptions } from "./types.js";
import { resolveGraphNavigation } from "./graph/interactions/navigation-options.js";
import { resolvePreferencePresets } from "./preferences.js";
import { prepareThemeOptions } from "./themes/index.js";

/** Validates and detaches host configuration before creating a workbench lifetime.
 * @param options Host capabilities, initial data and per-mount settings.
 * @returns Mount options with detached navigation, menu and theme configuration.
 * @throws {TypeError} If theme definitions are malformed.
 * @throws {RangeError} If settings, menu presets or theme selections are invalid.
 */
export function prepareWorkbenchOptions(options: WorkbenchOptions): WorkbenchOptions {
  const graphNavigation = resolveGraphNavigation(options.graphNavigation);
  const preferencePresets = resolvePreferencePresets(options.preferencePresets);
  const themes = prepareThemeOptions(options.themes, options.defaultThemeId);
  return {
    ...options,
    ...themes,
    schema: options.schema,
    document: options.document,
    documentOptions: options.documentOptions,
    dataOptions: options.dataOptions,
    actions: options.actions,
    operations: options.operations,
    observations: options.observations,
    panelRenderers: options.panelRenderers,
    metadataHints: options.metadataHints,
    preferences: options.preferences,
    storage: options.storage,
    storageKey: options.storageKey,
    toolbarStart: options.toolbarStart,
    viewport: options.viewport,
    initialUi: options.initialUi,
    graphNavigation,
    preferencePresets,
  };
}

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
