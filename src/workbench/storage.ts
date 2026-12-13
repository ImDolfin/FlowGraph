import { PANEL_KIND, PANEL_ROLE, type PanelSchema } from "../contracts/index.js";
import { PANEL_GEOMETRY_FIELD, isDockSide, type PanelLayoutState } from "./layout/types.js";
import { restoreWorkbenchPreferences } from "./preferences.js";
import type { WorkbenchOptions, WorkbenchPreferences, WorkbenchUiSnapshot } from "./types.js";

const UI_STORAGE_PREFIX = "flowgraph.workbench.v1:";
const INITIAL_PANEL_RECT = { left: 16, top: 38, width: 256, height: 250 } as const;
const INITIAL_INSPECTOR_WIDTH = 302;

/** Panel presentation owned by the mounted workbench. */
export interface MutablePanelState {
  visible: boolean;
  layout: PanelLayoutState;
  tabGroupId: string | null;
}

/** Mutable presentation and preferences for one workbench mount. */
export interface MutableUiState {
  themeId: string;
  panels: Map<string, MutablePanelState>;
  panelOrder: string[];
  preferences: WorkbenchPreferences;
  compact: boolean;
  toolbarCollapsed: boolean;
  activeTabs: Record<string, string>;
}

/** Creates the presentation defaults for a panel declaration. */
export function initialPanel(definition: PanelSchema): MutablePanelState {
  const dockTo = isDockSide(definition.dock) ? definition.dock : null;
  return {
    visible: definition.visible !== false,
    tabGroupId: usesCentralCanvas(definition) ? null : (definition.tabGroup?.id ?? null),
    layout: {
      ...INITIAL_PANEL_RECT,
      width:
        definition.kind === PANEL_KIND.builtin && definition.role === PANEL_ROLE.inspector
          ? INITIAL_INSPECTOR_WIDTH
          : INITIAL_PANEL_RECT.width,
      dockSpan: null,
      autoPosition: true,
      dockTo,
      preferredDockTo: dockTo,
    },
  };
}

/** Identifies the graph declaration that defaults to the central canvas. */
export function usesCentralCanvas(definition: PanelSchema): boolean {
  return definition.kind === PANEL_KIND.builtin && definition.role === PANEL_ROLE.graph && definition.dock === undefined;
}

/** Creates the mount's UI state from declaration defaults. */
export function initialUi(panels: readonly PanelSchema[], preferences: unknown, themeId = "system"): MutableUiState {
  return {
    themeId,
    panels: new Map(panels.map((panel) => [panel.id, initialPanel(panel)])),
    panelOrder: panels.map((panel) => panel.id),
    preferences: restoreWorkbenchPreferences(preferences),
    compact: false,
    toolbarCollapsed: false,
    activeTabs: Object.create(null) as Record<string, string>,
  };
}

/** Returns a detached snapshot of the mount's UI state. */
export function snapshotUi(state: MutableUiState): WorkbenchUiSnapshot {
  return structuredClone({ ...state, panels: Object.fromEntries(state.panels) });
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Restores valid caller state, then saved instance state.
 * @param state Mutable defaults to refine.
 * @param options Initial state and optional storage scope.
 * @param hasTheme Whether a theme ID is registered in this mount.
 */
export function restoreUi(state: MutableUiState, options: WorkbenchOptions, hasTheme: (id: string) => boolean): void {
  // Apply the caller's initial layout first, then layer on any saved preferences.
  restoreSavedUi(state, options.initialUi, hasTheme);

  if (!options.storage || !options.storageKey) {
    return;
  }

  try {
    const raw = options.storage.getItem(`${UI_STORAGE_PREFIX}${options.storageKey}`);
    const saved: unknown = raw === null ? null : JSON.parse(raw);
    restoreSavedUi(state, saved, hasTheme);
  } catch {
    // UI preferences are optional; unavailable or malformed storage leaves usable defaults.
  }
}

function restoreSavedUi(state: MutableUiState, saved: unknown, hasTheme: (id: string) => boolean): void {
  if (!object(saved)) {
    return;
  }

  state.preferences = restoreWorkbenchPreferences(saved.preferences, state.preferences);
  if (typeof saved.themeId === "string" && hasTheme(saved.themeId)) {
    state.themeId = saved.themeId;
  }
  if (typeof saved.toolbarCollapsed === "boolean") {
    state.toolbarCollapsed = saved.toolbarCollapsed;
  }

  if (object(saved.activeTabs)) {
    for (const [group, id] of Object.entries(saved.activeTabs)) {
      if (typeof id === "string" && state.panels.has(id)) {
        // Group IDs are arbitrary strings. Define an own property even for names such as "__proto__".
        Object.defineProperty(state.activeTabs, group, {
          value: id,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      }
    }
  }

  if (Array.isArray(saved.panelOrder)) {
    state.panelOrder = [
      ...new Set(saved.panelOrder.filter((id): id is string => typeof id === "string" && state.panels.has(id))),
    ];
    // Append panels introduced by the current schema after the surviving saved order.
    state.panelOrder.push(...[...state.panels.keys()].filter((id) => !state.panelOrder.includes(id)));
  }

  if (!object(saved.panels)) {
    return;
  }

  restorePanels(state, saved.panels);
}

function restorePanels(state: MutableUiState, panels: Record<string, unknown>): void {
  // The current schema determines which panels exist. Saved entries only refine those panels' settings.
  for (const [id, panel] of state.panels) {
    if (!Object.hasOwn(panels, id)) {
      continue;
    }

    const entry = panels[id];
    if (!object(entry)) {
      continue;
    }

    if (typeof entry.visible === "boolean") {
      panel.visible = entry.visible;
    }
    if (entry.tabGroupId === null || (typeof entry.tabGroupId === "string" && entry.tabGroupId.length > 0)) {
      panel.tabGroupId = entry.tabGroupId;
    }

    if (!object(entry.layout)) {
      continue;
    }

    const layout = entry.layout;
    // Coordinates may be negative. Dimensions accept positive sizes, with null leaving sizing to the layout.
    for (const key of [PANEL_GEOMETRY_FIELD.left, PANEL_GEOMETRY_FIELD.top] as const) {
      if (typeof layout[key] === "number" && Number.isFinite(layout[key])) {
        panel.layout[key] = layout[key];
      }
    }

    for (const key of [PANEL_GEOMETRY_FIELD.width, PANEL_GEOMETRY_FIELD.height, PANEL_GEOMETRY_FIELD.dockSpan] as const) {
      if (layout[key] === null || (typeof layout[key] === "number" && Number.isFinite(layout[key]) && layout[key] > 0)) {
        panel.layout[key] = layout[key];
      }
    }

    if (typeof layout.autoPosition === "boolean") {
      panel.layout.autoPosition = layout.autoPosition;
    }

    if (layout.dockTo === null || isDockSide(layout.dockTo)) {
      panel.layout.dockTo = layout.dockTo;
    }

    if (layout.preferredDockTo === null || isDockSide(layout.preferredDockTo)) {
      panel.layout.preferredDockTo = layout.preferredDockTo;
    }
  }
}

/** Saves presentation and preferences when mount storage is configured. */
export function saveUi(state: MutableUiState, options: WorkbenchOptions): void {
  if (!options.storage || !options.storageKey) {
    return;
  }

  try {
    options.storage.setItem(
      `${UI_STORAGE_PREFIX}${options.storageKey}`,
      JSON.stringify({
        themeId: state.themeId,
        // Compact mode is derived from the host width and recalculated on each mount.
        panels: Object.fromEntries(state.panels),
        panelOrder: state.panelOrder,
        preferences: state.preferences,
        toolbarCollapsed: state.toolbarCollapsed,
        activeTabs: state.activeTabs,
      }),
    );
  } catch {
    // Storage failure cannot prevent editing or layout interaction.
  }
}
