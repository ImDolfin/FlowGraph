import type { GraphViewport } from "../graph/types.js";
import { parseGraphViewport } from "../graph/interactions/geometry.js";
import type { WorkbenchOptions } from "./types.js";

const VIEWPORT_STORAGE_PREFIX = "flowgraph.viewport.v1:";
const VIEWPORT_STORAGE_FIELD = { documentId: "documentId", viewport: "viewport" } as const;

/** Restores only the last viewed document's valid transform within an explicit instance storage scope. */
export function restoreViewport(options: WorkbenchOptions, documentId: string): GraphViewport | null {
  if (!options.storage || !options.storageKey) {
    return null;
  }

  try {
    const raw = options.storage.getItem(`${VIEWPORT_STORAGE_PREFIX}${options.storageKey}`);
    const saved: unknown = raw === null ? null : JSON.parse(raw);
    if (
      !saved ||
      typeof saved !== "object" ||
      Array.isArray(saved) ||
      !Object.hasOwn(saved, VIEWPORT_STORAGE_FIELD.documentId) ||
      !Object.hasOwn(saved, VIEWPORT_STORAGE_FIELD.viewport)
    ) {
      return null;
    }

    // Each storage key holds one document's transform, replacing the previous one on save.
    const entry = saved as { documentId: unknown; viewport: unknown };
    return entry.documentId === documentId ? parseGraphViewport(entry.viewport) : null;
  } catch {
    return null;
  }
}

/** Saves one detached transform without retaining document content or accumulating document identities. */
export function saveViewport(options: WorkbenchOptions, documentId: string, viewport: GraphViewport): void {
  if (!options.storage || !options.storageKey) {
    return;
  }

  try {
    options.storage.setItem(`${VIEWPORT_STORAGE_PREFIX}${options.storageKey}`, JSON.stringify({ documentId, viewport }));
  } catch {
    // Optional UI storage must not prevent navigation or authored edits.
  }
}
