import { GRAPH_CONNECTION_STYLE } from "../graph/types.js";
import type { WorkbenchPreferences } from "./types.js";

/** Default distance between grid lines and snap points in canvas pixels. */
export const DEFAULT_GRAPH_GRID_SIZE = 28;
const DEFAULT_LIST_VISIBLE_ROWS = 5;

/** Persisted preference member names inspected when restoring untrusted storage. */
export const PREFERENCE_PROPERTY = {
  listVisibleRows: "listVisibleRows",
  executionTimelineRows: "executionTimelineRows",
  snapNodesToGrid: "snapNodesToGrid",
  graphGridSize: "graphGridSize",
  connectionStyle: "connectionStyle",
  reduceMotion: "reduceMotion",
} as const;

/** Grid sizes supported by the workbench options control. */
export const GRAPH_GRID_SIZE_OPTIONS = [16, 24, DEFAULT_GRAPH_GRID_SIZE, 32, 40] as const;

/** Supported panel list row counts. */
export const LIST_VISIBLE_ROW_OPTIONS = [3, DEFAULT_LIST_VISIBLE_ROWS, 8, 12] as const;
/** @deprecated Use LIST_VISIBLE_ROW_OPTIONS. */
export const EXECUTION_TIMELINE_ROW_OPTIONS = LIST_VISIBLE_ROW_OPTIONS;

/** Creates independent default preferences. */
export function createWorkbenchPreferences(): WorkbenchPreferences {
  return {
    snapNodesToGrid: false,
    graphGridSize: DEFAULT_GRAPH_GRID_SIZE,
    connectionStyle: GRAPH_CONNECTION_STYLE.curved,
    reduceMotion: false,
    listVisibleRows: DEFAULT_LIST_VISIBLE_ROWS,
    executionTimelineRows: DEFAULT_LIST_VISIBLE_ROWS,
  };
}

/** Restores supported values, retaining the supplied fallback for invalid entries. */
export function restoreWorkbenchPreferences(
  value: unknown,
  fallback: WorkbenchPreferences = createWorkbenchPreferences(),
): WorkbenchPreferences {
  const candidate = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  // Older settings use the execution timeline key for the same row count. Prefer the current key when present.
  const rows = Object.hasOwn(candidate, PREFERENCE_PROPERTY.listVisibleRows)
    ? candidate.listVisibleRows
    : Object.hasOwn(candidate, PREFERENCE_PROPERTY.executionTimelineRows)
      ? candidate.executionTimelineRows
      : undefined;
  const listVisibleRows = LIST_VISIBLE_ROW_OPTIONS.includes(rows as (typeof LIST_VISIBLE_ROW_OPTIONS)[number])
    ? (rows as number)
    : (fallback.listVisibleRows ?? fallback.executionTimelineRows);

  return {
    snapNodesToGrid:
      Object.hasOwn(candidate, PREFERENCE_PROPERTY.snapNodesToGrid) && typeof candidate.snapNodesToGrid === "boolean"
        ? candidate.snapNodesToGrid
        : fallback.snapNodesToGrid,
    graphGridSize:
      Object.hasOwn(candidate, PREFERENCE_PROPERTY.graphGridSize) &&
      GRAPH_GRID_SIZE_OPTIONS.includes(candidate.graphGridSize as (typeof GRAPH_GRID_SIZE_OPTIONS)[number])
        ? (candidate.graphGridSize as number)
        : fallback.graphGridSize,
    connectionStyle:
      Object.hasOwn(candidate, PREFERENCE_PROPERTY.connectionStyle) &&
      (candidate.connectionStyle === GRAPH_CONNECTION_STYLE.orthogonal ||
        candidate.connectionStyle === GRAPH_CONNECTION_STYLE.curved)
        ? candidate.connectionStyle
        : (fallback.connectionStyle ?? GRAPH_CONNECTION_STYLE.curved),
    reduceMotion:
      Object.hasOwn(candidate, PREFERENCE_PROPERTY.reduceMotion) && typeof candidate.reduceMotion === "boolean"
        ? candidate.reduceMotion
        : fallback.reduceMotion,
    listVisibleRows,
    executionTimelineRows: listVisibleRows,
  };
}
