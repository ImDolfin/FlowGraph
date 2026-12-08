const VIEWPORT_STORAGE_PREFIX = "flowgraph.viewport.v1:";

/** Returns the workbench viewport key used by examples to detect a saved view. */
export function getExampleViewportKey(storageKey) {
  return `${VIEWPORT_STORAGE_PREFIX}${storageKey}`;
}
