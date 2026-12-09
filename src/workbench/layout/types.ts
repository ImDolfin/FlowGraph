import { DOCK_SIDE, type DockSide } from "../../contracts/panels.js";

/** Identifies relative insertion around a target panel. */
export const DOCK_PLACEMENT = Object.freeze({ before: "before", after: "after" } as const);

/** Placement relative to a target panel on the destination edge. */
export type DockPlacement = (typeof DOCK_PLACEMENT)[keyof typeof DOCK_PLACEMENT];

/** Identifies a drop on a compass guide or beside another panel. */
export const PANEL_DROP_KIND = Object.freeze({ dock: "dock", panel: "panel" } as const);

/** Resize handle that changes both dimensions of a floating panel. */
export const CORNER_RESIZE_EDGE = "corner";

/** The four layout edges; floating panels have no edge attachment. */
export type DockEdge = Exclude<DockSide, typeof DOCK_SIDE.floating>;

/** Schema-owned panel identity; layout does not require a fixed panel catalog. */
export type PanelKey = string;

/** Dimension along a panel or strip. */
export type PanelDimension = typeof PANEL_GEOMETRY_FIELD.width | typeof PANEL_GEOMETRY_FIELD.height;

/** Geometry property keys used for axis-dependent layout and preference restoration. */
export const PANEL_GEOMETRY_FIELD = Object.freeze({
  left: "left",
  top: "top",
  width: "width",
  height: "height",
  dockSpan: "dockSpan",
} as const);

/** A resize handle on one side or the floating bottom-right corner. */
export type ResizeEdge = DockEdge | typeof CORNER_RESIZE_EDGE;

/** Available edge attachments in compass order. */
export const DOCK_SIDES: readonly DockEdge[] = [DOCK_SIDE.top, DOCK_SIDE.left, DOCK_SIDE.right, DOCK_SIDE.bottom];

/** An attachment guide or insertion position beside a docked panel. */
export type PanelDropTarget =
  | { kind: typeof PANEL_DROP_KIND.dock; dockTo: DockEdge }
  | { kind: typeof PANEL_DROP_KIND.panel; panelKey: PanelKey; dockTo: DockEdge; placement: DockPlacement };

/** Instance-local panel geometry and preferred attachment. */
export interface PanelLayoutState {
  left: number;
  top: number;
  width: number | null;
  height: number | null;
  /** Preferred panel size along the stacking axis; null uses the default. */
  dockSpan: number | null;
  autoPosition: boolean;
  dockTo: DockEdge | null;
  /** Edge preference saved alongside the current attachment. */
  preferredDockTo: DockEdge | null;
}

/** Resize anchors captured at the beginning of a pointer gesture. */
export interface PanelResizeState {
  isResizing: boolean;
  pointerId: number | null;
  panelKey: PanelKey | null;
  edge: ResizeEdge | null;
  startPointerX: number;
  startPointerY: number;
  startLeft: number;
  startTop: number;
  startWidth: number;
  startHeight: number;
}

/** Returns whether a value is one of the four attachment edges. */
export function isDockSide(value: unknown): value is DockEdge {
  return typeof value === "string" && DOCK_SIDES.some((side) => side === value);
}

/** Returns whether panels on this edge stack vertically. */
export function isVerticalDock(side: DockEdge): boolean {
  return side === DOCK_SIDE.left || side === DOCK_SIDE.right;
}

/** Resolves the dimension split between same-edge panels. */
export function getDockSpanDimension(side: DockEdge): PanelDimension {
  return isVerticalDock(side) ? PANEL_GEOMETRY_FIELD.height : PANEL_GEOMETRY_FIELD.width;
}

/** Resolves the shared thickness dimension of an edge strip. */
export function getDockThicknessDimension(side: DockEdge): PanelDimension {
  return isVerticalDock(side) ? PANEL_GEOMETRY_FIELD.width : PANEL_GEOMETRY_FIELD.height;
}

/** Returns whether a handle changes the split between same-edge panels. */
export function isDockSpanResizeEdge(side: DockEdge, edge: ResizeEdge): boolean {
  return isVerticalDock(side)
    ? edge === DOCK_SIDE.top || edge === DOCK_SIDE.bottom
    : edge === DOCK_SIDE.left || edge === DOCK_SIDE.right;
}
