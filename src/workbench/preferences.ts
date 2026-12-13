import { GRAPH_CONNECTION_STYLE } from "./graph/types.js";
import type { WorkbenchPreferencePresets, WorkbenchPreferences } from "./types.js";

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

/** Default grid-size menu presets. */
export const GRAPH_GRID_SIZE_OPTIONS = [16, 24, DEFAULT_GRAPH_GRID_SIZE, 32, 40] as const;

/** Default panel list row menu presets. */
export const LIST_VISIBLE_ROW_OPTIONS = [3, DEFAULT_LIST_VISIBLE_ROWS, 8, 12] as const;
/** @deprecated Use LIST_VISIBLE_ROW_OPTIONS. */
export const EXECUTION_TIMELINE_ROW_OPTIONS = LIST_VISIBLE_ROW_OPTIONS;

/**
 * Copies valid menu presets, retaining the first occurrence of each value.
 * @param presets Optional replacements for the default presets.
 * @returns Frozen presets for both numeric preference menus.
 * @throws {RangeError} The supplied configuration, preset list or preset value is invalid.
 */
export function resolvePreferencePresets(presets: WorkbenchPreferencePresets = {}): Required<WorkbenchPreferencePresets> {
  if (presets === null || typeof presets !== "object" || Array.isArray(presets)) {
    throw new RangeError("preferencePresets must be an object.");
  }

  const { graphGridSizes = GRAPH_GRID_SIZE_OPTIONS, listVisibleRows = LIST_VISIBLE_ROW_OPTIONS } = presets;

  return Object.freeze({
    graphGridSizes: validatePresets(
      graphGridSizes,
      isGraphGridSize,
      "graphGridSizes must be an array of positive finite numbers.",
    ),
    listVisibleRows: validatePresets(
      listVisibleRows,
      isListVisibleRows,
      "listVisibleRows must be an array of positive safe integers.",
    ),
  });
}

function validatePresets(
  values: readonly unknown[],
  isValid: (value: unknown) => value is number,
  message: string,
): readonly number[] {
  if (!Array.isArray(values)) {
    throw new RangeError(message);
  }

  const unique = new Set<number>();
  for (const value of values) {
    if (!isValid(value)) {
      throw new RangeError(message);
    }
    unique.add(value);
  }
  return Object.freeze([...unique]);
}

function isGraphGridSize(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isListVisibleRows(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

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

/**
 * Restores valid own preference values.
 * @param value Candidate preferences from a caller or storage.
 * @param fallback Preferences to retain for missing or invalid values.
 * @returns Independent preferences with synchronized list row keys.
 */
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
  const listVisibleRows = isListVisibleRows(rows) ? rows : (fallback.listVisibleRows ?? fallback.executionTimelineRows);
  const gridSize = Object.hasOwn(candidate, PREFERENCE_PROPERTY.graphGridSize) ? candidate.graphGridSize : undefined;

  return {
    snapNodesToGrid:
      Object.hasOwn(candidate, PREFERENCE_PROPERTY.snapNodesToGrid) && typeof candidate.snapNodesToGrid === "boolean"
        ? candidate.snapNodesToGrid
        : fallback.snapNodesToGrid,
    graphGridSize: isGraphGridSize(gridSize) ? gridSize : fallback.graphGridSize,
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
