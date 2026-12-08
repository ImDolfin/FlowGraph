import type { PanelSchema } from "../contracts/panels.js";
import { isDockSide, type PanelLayoutState } from "./layout/types.js";
import { restoreWorkbenchPreferences } from "./preferences.js";
import type { WorkbenchOptions, WorkbenchPreferences } from "./types.js";

export interface MutablePanelState {
  visible: boolean;
  layout: PanelLayoutState;
}

export interface MutableUiState {
  panels: Map<string, MutablePanelState>;
  panelOrder: string[];
  preferences: WorkbenchPreferences;
  compact: boolean;
  toolbarCollapsed: boolean;
  activeTabs: Record<string, string>;
}

export function initialPanel(definition: PanelSchema): MutablePanelState {
  const dockTo = isDockSide(definition.dock) ? definition.dock : null;
  return {
    visible: definition.visible !== false,
    layout: {
      left: 16,
      top: 38,
      width: definition.kind === "builtin" && definition.role === "inspector" ? 302 : 256,
      height: 250,
      dockSpan: null,
      autoPosition: true,
      dockTo,
      preferredDockTo: dockTo,
    },
  };
}

export function initialUi(panels: readonly PanelSchema[], preferences: unknown): MutableUiState {
  return {
    panels: new Map(panels.map((panel) => [panel.id, initialPanel(panel)])),
    panelOrder: panels.map((panel) => panel.id),
    preferences: restoreWorkbenchPreferences(preferences),
    compact: false,
    toolbarCollapsed: false,
    activeTabs: {},
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function restoreUi(state: MutableUiState, options: WorkbenchOptions): void {
  restoreSavedUi(state, options.initialUi);

  if (!options.storage || !options.storageKey) {
    return;
  }

  try {
    const raw = options.storage.getItem(`flowgraph.workbench.v1:${options.storageKey}`);
    const saved: unknown = raw === null ? null : JSON.parse(raw);
    restoreSavedUi(state, saved);
  } catch {
    // UI preferences are optional; unavailable or malformed storage leaves usable defaults.
  }
}

function restoreSavedUi(state: MutableUiState, saved: unknown): void {
  if (!object(saved)) {
    return;
  }

  state.preferences = restoreWorkbenchPreferences(saved.preferences, state.preferences);
  if (typeof saved.toolbarCollapsed === "boolean") {
    state.toolbarCollapsed = saved.toolbarCollapsed;
  }

  if (object(saved.activeTabs)) {
    for (const [group, id] of Object.entries(saved.activeTabs)) {
      if (typeof id === "string" && state.panels.has(id)) {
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
    state.panelOrder.push(...[...state.panels.keys()].filter((id) => !state.panelOrder.includes(id)));
  }

  if (!object(saved.panels)) {
    return;
  }

  restorePanels(state, saved.panels);
}

function restorePanels(state: MutableUiState, panels: Record<string, unknown>): void {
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

    if (!object(entry.layout)) {
      continue;
    }

    const layout = entry.layout;
    for (const key of ["left", "top"] as const) {
      if (typeof layout[key] === "number" && Number.isFinite(layout[key])) {
        panel.layout[key] = layout[key];
      }
    }

    for (const key of ["width", "height", "dockSpan"] as const) {
      if (
        layout[key] === null ||
        (typeof layout[key] === "number" && Number.isFinite(layout[key]) && layout[key] > 0)
      ) {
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

export function saveUi(state: MutableUiState, options: WorkbenchOptions): void {
  if (!options.storage || !options.storageKey) {
    return;
  }

  try {
    options.storage.setItem(
      `flowgraph.workbench.v1:${options.storageKey}`,
      JSON.stringify({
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
