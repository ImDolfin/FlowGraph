import { DOCK_SIDE } from "../contracts/index.js";
import { WORKBENCH_ATTRIBUTE, WORKBENCH_CLASS } from "./dom-hooks.js";
import {
  DOCK_COMPASS_SIZE,
  DOCK_TARGET_CENTER_OFFSET,
  DOCK_TARGET_FAR_OFFSET,
  DOCK_TARGET_SIZE,
} from "./layout/dock-compass.js";
import { resolvePanelDockTarget, resolvePanelReorderTarget, type PanelDockLayout } from "./layout/panel-docking.js";
import type { Rect } from "./layout/panel-layout-placement.js";
import { DOCK_PLACEMENT, DOCK_SIDES, PANEL_DROP_KIND, type PanelDropTarget } from "./layout/types.js";

const EDGE_DROP_PREVIEW_MAX_SIZE = { width: 280, height: 240 } as const;
const DOCK_TARGET_OFFSETS = {
  [DOCK_SIDE.left]: { left: 0, top: DOCK_TARGET_CENTER_OFFSET },
  [DOCK_SIDE.right]: { left: DOCK_TARGET_FAR_OFFSET, top: DOCK_TARGET_CENTER_OFFSET },
  [DOCK_SIDE.top]: { left: DOCK_TARGET_CENTER_OFFSET, top: 0 },
  [DOCK_SIDE.bottom]: { left: DOCK_TARGET_CENTER_OFFSET, top: DOCK_TARGET_FAR_OFFSET },
} as const;

/** An edge attachment, insertion beside a dock, or merge into the hit panel header. */
export type DockingDrop = PanelDropTarget | { kind: "merge"; panelKey: string; rect: Rect };

/** Workbench controls and hit-testing needed to resolve and display a drop. */
export interface DockingTargetsHost {
  readonly root: HTMLElement;
  readonly compass: HTMLElement;
  readonly preview: HTMLElement;
  geometry(): PanelDockLayout;
  canTransfer(id: string): boolean;
  groupLeader(id: string): string;
}

/** Resolves the eligible drop under the pointer and draws its preview. */
export function updateDockingTargets(host: DockingTargetsHost, source: string, event: PointerEvent): DockingDrop | null {
  const root = host.root.getBoundingClientRect();
  const point = { x: event.clientX - root.left, y: event.clientY - root.top };
  const { graphRect, panels } = host.geometry();
  const left = graphRect.left + (graphRect.width - DOCK_COMPASS_SIZE) / 2;
  const top = graphRect.top + (graphRect.height - DOCK_COMPASS_SIZE) / 2;
  host.compass.style.left = `${left}px`;
  host.compass.style.top = `${top}px`;
  host.compass.hidden = false;
  const targets = DOCK_SIDES.map((side) => ({
    dockTo: side,
    rect: {
      left: left + DOCK_TARGET_OFFSETS[side].left,
      top: top + DOCK_TARGET_OFFSETS[side].top,
      width: DOCK_TARGET_SIZE,
      height: DOCK_TARGET_SIZE,
    },
  }));
  const dock = resolvePanelDockTarget(point, targets);
  const drop = dock
    ? { kind: PANEL_DROP_KIND.dock, dockTo: dock }
    : (resolveMergeTarget(host, source, event, root) ?? resolvePanelReorderTarget(point, panels, source));

  for (const target of host.compass.children) {
    target.classList.toggle(WORKBENCH_CLASS.dockTargetActive, target.getAttribute(WORKBENCH_ATTRIBUTE.dock) === dock);
  }

  host.preview.hidden = drop === null;
  host.preview.classList.toggle(WORKBENCH_CLASS.mergePreview, drop?.kind === "merge");
  if (drop) {
    const target =
      drop.kind === PANEL_DROP_KIND.panel ? panels.find((panel) => panel.panelKey === drop.panelKey)!.rect : graphRect;
    applyRect(host.preview, drop.kind === "merge" ? drop.rect : dockPreviewRect(drop, target));
  }
  return drop;
}

/** Clears the drop indicators at the end of a drag. */
export function hideDockingTargets(host: DockingTargetsHost): void {
  host.compass.hidden = true;
  host.preview.hidden = true;
  host.preview.classList.remove(WORKBENCH_CLASS.mergePreview);
}

function resolveMergeTarget(host: DockingTargetsHost, source: string, event: PointerEvent, root: Rect): DockingDrop | null {
  const target = host.root.shadowRoot?.elementFromPoint?.(event.clientX, event.clientY);
  const header = target?.closest<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.panelHeader}]`);
  const section = header?.closest<HTMLElement>(`[${WORKBENCH_ATTRIBUTE.panelId}]`);
  const id = section?.getAttribute(WORKBENCH_ATTRIBUTE.panelId);
  if (!header || !id || host.groupLeader(id) === source || !host.canTransfer(source) || !host.canTransfer(id)) {
    return null;
  }

  const rect = header.getBoundingClientRect();
  return {
    kind: "merge",
    panelKey: id,
    rect: { left: rect.left - root.left, top: rect.top - root.top, width: rect.width, height: rect.height },
  };
}

function dockPreviewRect(drop: PanelDropTarget, target: Rect): Rect {
  const vertical = drop.dockTo === DOCK_SIDE.left || drop.dockTo === DOCK_SIDE.right;
  const rect = { ...target };
  if (drop.kind === PANEL_DROP_KIND.panel) {
    const size = vertical ? "height" : "width";
    const start = vertical ? "top" : "left";
    rect[size] /= 2;
    if (drop.placement === DOCK_PLACEMENT.after) {
      rect[start] += rect[size];
    }
  } else if (vertical) {
    rect.width = Math.min(EDGE_DROP_PREVIEW_MAX_SIZE.width, rect.width / 2);
    if (drop.dockTo === DOCK_SIDE.right) {
      rect.left += target.width - rect.width;
    }
  } else {
    rect.height = Math.min(EDGE_DROP_PREVIEW_MAX_SIZE.height, rect.height / 2);
    if (drop.dockTo === DOCK_SIDE.bottom) {
      rect.top += target.height - rect.height;
    }
  }
  return rect;
}

function applyRect(element: HTMLElement, rect: Rect): void {
  element.style.left = `${rect.left}px`;
  element.style.top = `${rect.top}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
}
