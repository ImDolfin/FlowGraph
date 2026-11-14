import type { WorkbenchPreferences } from "./types.js";

/** Grid sizes supported by the workbench options control. */
export const GRAPH_GRID_SIZE_OPTIONS = [16, 24, 28, 32, 40] as const;

/** Creates independent default preferences. */
export function createWorkbenchPreferences(): WorkbenchPreferences {
  return { snapNodesToGrid: false, graphGridSize: 28, reduceMotion: false };
}

/** Restores supported values, retaining the supplied fallback for invalid entries. */
export function restoreWorkbenchPreferences(value: unknown, fallback: WorkbenchPreferences = createWorkbenchPreferences()): WorkbenchPreferences {
  const candidate = value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    snapNodesToGrid: Object.hasOwn(candidate, "snapNodesToGrid") && typeof candidate.snapNodesToGrid === "boolean" ? candidate.snapNodesToGrid : fallback.snapNodesToGrid,
    graphGridSize: Object.hasOwn(candidate, "graphGridSize") && GRAPH_GRID_SIZE_OPTIONS.includes(candidate.graphGridSize as typeof GRAPH_GRID_SIZE_OPTIONS[number]) ? candidate.graphGridSize as number : fallback.graphGridSize,
    reduceMotion: Object.hasOwn(candidate, "reduceMotion") && typeof candidate.reduceMotion === "boolean" ? candidate.reduceMotion : fallback.reduceMotion
  };
}
