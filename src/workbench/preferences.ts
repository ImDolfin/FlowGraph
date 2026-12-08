import type { WorkbenchPreferences } from "./types.js";

/** Grid sizes supported by the workbench options control. */
export const GRAPH_GRID_SIZE_OPTIONS = [16, 24, 28, 32, 40] as const;

/** Supported panel list row counts. */
export const LIST_VISIBLE_ROW_OPTIONS = [3, 5, 8, 12] as const;
/** @deprecated Use LIST_VISIBLE_ROW_OPTIONS. */
export const EXECUTION_TIMELINE_ROW_OPTIONS = LIST_VISIBLE_ROW_OPTIONS;

/** Creates independent default preferences. */
export function createWorkbenchPreferences(): WorkbenchPreferences {
  return {
    snapNodesToGrid: false,
    graphGridSize: 28,
    connectionStyle: "curved",
    reduceMotion: false,
    listVisibleRows: 5,
    executionTimelineRows: 5,
  };
}

/** Restores supported values, retaining the supplied fallback for invalid entries. */
export function restoreWorkbenchPreferences(
  value: unknown,
  fallback: WorkbenchPreferences = createWorkbenchPreferences(),
): WorkbenchPreferences {
  const candidate = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const rows = Object.hasOwn(candidate, "listVisibleRows")
    ? candidate.listVisibleRows
    : Object.hasOwn(candidate, "executionTimelineRows")
      ? candidate.executionTimelineRows
      : undefined;
  const listVisibleRows = LIST_VISIBLE_ROW_OPTIONS.includes(rows as (typeof LIST_VISIBLE_ROW_OPTIONS)[number])
    ? (rows as number)
    : (fallback.listVisibleRows ?? fallback.executionTimelineRows);

  return {
    snapNodesToGrid:
      Object.hasOwn(candidate, "snapNodesToGrid") && typeof candidate.snapNodesToGrid === "boolean"
        ? candidate.snapNodesToGrid
        : fallback.snapNodesToGrid,
    graphGridSize:
      Object.hasOwn(candidate, "graphGridSize") &&
      GRAPH_GRID_SIZE_OPTIONS.includes(candidate.graphGridSize as (typeof GRAPH_GRID_SIZE_OPTIONS)[number])
        ? (candidate.graphGridSize as number)
        : fallback.graphGridSize,
    connectionStyle:
      Object.hasOwn(candidate, "connectionStyle") &&
      (candidate.connectionStyle === "orthogonal" || candidate.connectionStyle === "curved")
        ? candidate.connectionStyle
        : (fallback.connectionStyle ?? "curved"),
    reduceMotion:
      Object.hasOwn(candidate, "reduceMotion") && typeof candidate.reduceMotion === "boolean"
        ? candidate.reduceMotion
        : fallback.reduceMotion,
    listVisibleRows,
    executionTimelineRows: listVisibleRows,
  };
}
