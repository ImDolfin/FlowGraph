import { DOCK_SIDE } from "../../contracts/panels.js";
import { CORNER_RESIZE_EDGE, isVerticalDock, type DockEdge, type PanelLayoutState } from "./types.js";
import type { PanelResizeState, ResizeEdge } from "./types.js";
import { assertFiniteGeometry } from "./numbers.js";

/** Builds the layout changes for an in-progress panel resize. */
export function buildPanelResizeChanges(
  layout: Pick<PanelLayoutState, "dockTo">,
  edge: ResizeEdge,
  deltaX: number,
  deltaY: number,
  resizeState: Pick<PanelResizeState, "startLeft" | "startTop" | "startWidth" | "startHeight">,
): Partial<Pick<PanelLayoutState, "left" | "top" | "width" | "height">> {
  assertFiniteGeometry(
    deltaX,
    deltaY,
    resizeState.startLeft,
    resizeState.startTop,
    resizeState.startWidth,
    resizeState.startHeight,
  );

  const dockTo = layout.dockTo ?? null;
  // A corner handle supplies both deltas. Each axis uses the original rectangle as its reference.
  return {
    ...horizontalResizeChanges(dockTo, edge, deltaX, resizeState),
    ...verticalResizeChanges(dockTo, edge, deltaY, resizeState),
  };
}

function horizontalResizeChanges(
  dockTo: DockEdge | null,
  edge: ResizeEdge,
  deltaX: number,
  resizeState: Pick<PanelResizeState, "startLeft" | "startWidth">,
): Partial<Pick<PanelLayoutState, "left" | "width">> {
  const changes: { left?: number; width?: number } = {};
  const isFloating = !dockTo;
  const isTopOrBottomDocked = dockTo !== null && !isVerticalDock(dockTo);

  // A left-edge drag subtracts from the width. Moving the origin by the same delta keeps the right edge fixed.
  if (edge === DOCK_SIDE.left) {
    if (dockTo === DOCK_SIDE.right) {
      // The dock already determines the right edge, so only the width changes.
      changes.width = resizeState.startWidth - deltaX;
    } else if (isFloating || isTopOrBottomDocked) {
      changes.width = resizeState.startWidth - deltaX;
      changes.left = resizeState.startLeft + deltaX;
    }
  } else if (edge === DOCK_SIDE.right || edge === CORNER_RESIZE_EDGE) {
    if (dockTo === DOCK_SIDE.left) {
      changes.width = resizeState.startWidth + deltaX;
    } else if (isFloating || isTopOrBottomDocked) {
      changes.width = resizeState.startWidth + deltaX;
    }
  }

  return changes;
}

function verticalResizeChanges(
  dockTo: DockEdge | null,
  edge: ResizeEdge,
  deltaY: number,
  resizeState: Pick<PanelResizeState, "startTop" | "startHeight">,
): Partial<Pick<PanelLayoutState, "top" | "height">> {
  const changes: { top?: number; height?: number } = {};
  const isFloating = !dockTo;
  const isLeftOrRightDocked = dockTo !== null && isVerticalDock(dockTo);

  // Moving the top down trades height for offset while keeping the bottom edge fixed.
  if (edge === DOCK_SIDE.top) {
    if (dockTo === DOCK_SIDE.bottom) {
      changes.height = resizeState.startHeight - deltaY;
    } else if (isFloating || isLeftOrRightDocked) {
      changes.height = resizeState.startHeight - deltaY;
      changes.top = resizeState.startTop + deltaY;
    }
  } else if (edge === DOCK_SIDE.bottom || edge === CORNER_RESIZE_EDGE) {
    if (dockTo === DOCK_SIDE.top || isFloating || isLeftOrRightDocked) {
      changes.height = resizeState.startHeight + deltaY;
    }
  }

  return changes;
}
