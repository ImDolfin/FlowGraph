import { DockingGesture } from "./docking-gesture.js";
import { WorkbenchToolbarController } from "./workbench-toolbar-controller.js";
import type { createWorkbenchChrome } from "./workbench-chrome.js";
import type { WorkbenchLayout } from "./workbench-layout.js";
import type { WorkbenchPanelShells } from "./panel-shells.js";
import type { MutableUiState } from "./storage.js";
import type { Workbench } from "./types.js";

/** Owned shell controls and view containers. */
type Chrome = ReturnType<typeof createWorkbenchChrome>;

/** Wires docking gestures to this mount's public actions and measured layout.
 * @param workbench Owning mount and its actions.
 * @param chrome Owned shell controls.
 * @param ui Mutable instance UI state.
 * @param panels Owned panel shells.
 * @param layout Access to the measured layout after construction.
 * @param disposed Whether the mount has retired.
 * @param changed Publishes and saves instance UI changes.
 * @returns The mount's docking gesture adapter.
 */
export function createWorkbenchDocking(
  workbench: Workbench,
  chrome: Chrome,
  ui: MutableUiState,
  panels: WorkbenchPanelShells,
  layout: () => WorkbenchLayout,
  disposed: () => boolean,
  changed: (foreground?: string) => void,
): DockingGesture {
  return new DockingGesture({
    root: workbench.root,
    compass: chrome.compass,
    preview: chrome.preview,
    toolbarHeight: () => chrome.toolbar.toolbar.offsetHeight,
    ui: () => ui,
    geometry: () => layout().geometry,
    snapshot: () => workbench.uiSnapshot,
    disposed,
    groupLeader: (id) => panels.groupLeader(id),
    isCentral: (id) => panels.isCentral(id),
    canTransfer: (id) => panels.canTransfer(id),
    groupSize: (id) => panels.groupIds(id).length,
    detachTab: (id, rect) => panels.detach(id, rect),
    renderLayout: () => layout().render(),
    changed,
    dockPanel: (id, side, relativeTo, placement) => workbench.dockPanel(id, side, relativeTo, placement),
    mergePanels: (source, target) => workbench.mergePanels(source, target),
  });
}

/** Connects toolbar interactions to the owning workbench and layout lifetime.
 * @param workbench Owning mount and its actions.
 * @param chrome Owned shell controls.
 * @param ui Mutable instance UI state.
 * @param panels Owned panel shells.
 * @param docking The mount's panel gesture adapter.
 * @param layout Access to the measured layout after construction.
 * @param changed Publishes and saves instance UI changes.
 * @returns The mount's toolbar adapter.
 */
export function createWorkbenchControls(
  workbench: Workbench,
  chrome: Chrome,
  ui: MutableUiState,
  panels: WorkbenchPanelShells,
  docking: DockingGesture,
  layout: () => WorkbenchLayout,
  changed: () => void,
): WorkbenchToolbarController {
  const document = workbench.root.ownerDocument;
  return new WorkbenchToolbarController(
    document,
    document.defaultView!,
    workbench.root,
    chrome.shadow,
    chrome.toolbar,
    ui,
    panels,
    docking,
    workbench.commands,
    {
      setPanelVisible: (id, visible) => workbench.setPanelVisible(id, visible),
      setPreferences: (preferences) => workbench.setPreferences(preferences),
      setTheme: (id) => workbench.setTheme(id),
      changed,
      scheduleLayout: () => layout().schedule(),
    },
  );
}

/** Remeasures views when a host-provided font finishes loading.
 * @param root Owning workbench host.
 * @param signal Mount lifetime; abort removes the listener.
 * @param invalidate Retires cached font and graph measurements.
 */
export function bindThemeMeasurements(root: HTMLElement, signal: AbortSignal, invalidate: () => void): void {
  root.ownerDocument.fonts?.addEventListener("loadingdone", invalidate, { signal });
}
