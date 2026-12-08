import type { DockSide } from "../../contracts/panels.js";

/** The four layout edges; floating panels have no edge attachment. */
export type DockEdge = Exclude<DockSide, "floating">;

/** Schema-owned panel identity; layout does not require a fixed panel catalog. */
export type PanelKey = string;

/** Dimension along a panel or strip. */
export type PanelDimension = "width" | "height";

/** A resize handle on one side or the floating bottom-right corner. */
export type ResizeEdge = DockEdge | "corner";

/** Available edge attachments in compass order. */
export const DOCK_SIDES: readonly DockEdge[] = ["top", "left", "right", "bottom"];

/** An attachment guide or insertion position beside a docked panel. */
export type PanelDropTarget =
  | { kind: "dock"; dockTo: DockEdge }
  | { kind: "panel"; panelKey: PanelKey; dockTo: DockEdge; placement: "before" | "after" };

/** Instance-local panel geometry and preferred attachment. */
export interface PanelLayoutState {
  left: number;
  top: number;
  width: number | null;
  height: number | null;
  dockSpan: number | null;
  autoPosition: boolean;
  dockTo: DockEdge | null;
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
  return side === "left" || side === "right";
}

/** Resolves the dimension split between same-edge panels. */
export function getDockSpanDimension(side: DockEdge): PanelDimension {
  return isVerticalDock(side) ? "height" : "width";
}

/** Resolves the shared thickness dimension of an edge strip. */
export function getDockThicknessDimension(side: DockEdge): PanelDimension {
  return isVerticalDock(side) ? "width" : "height";
}

/** Returns whether a handle changes the split between same-edge panels. */
export function isDockSpanResizeEdge(side: DockEdge, edge: ResizeEdge): boolean {
  return isVerticalDock(side) ? edge === "top" || edge === "bottom" : edge === "left" || edge === "right";
}
