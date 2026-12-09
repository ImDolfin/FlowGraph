import { DOCK_SIDE } from "../../contracts/panels.js";
import type { DockEdge, PanelKey, PanelLayoutState, PanelResizeState } from "./types.js";
import { PANEL_EDGE_MARGIN, assertFiniteGeometry } from "./numbers.js";


/** Optional fixed edges while a docked panel is resized. */
export interface PanelAnchorEdges {
  anchorTop?: number;
  anchorBottom?: number;
  anchorLeft?: number;
  anchorRight?: number;
}

/** Measured dimensions in CSS pixels. */
export interface Size {
  width: number;
  height: number;
}

/** Creates anchor options for a docked panel while it is actively being resized. */
export function getDockedPanelNormalizeOptions(
  panelResize: PanelResizeState,
  panelKey: PanelKey,
  dockTo: DockEdge | null | undefined,
): PanelAnchorEdges | null {
  if (!panelResize?.isResizing || panelResize.panelKey !== panelKey || !dockTo) {
    return null;
  }

  // Capture both edges of each axis so the snapped edge stays fixed as the panel size changes.
  return {
    anchorTop: panelResize.startTop,
    anchorBottom: panelResize.startTop + panelResize.startHeight,
    anchorLeft: panelResize.startLeft,
    anchorRight: panelResize.startLeft + panelResize.startWidth,
  };
}

/** Normalizes a docked panel position inside the current viewport. */
export function normalizeDockedPanelPosition(
  layout: Pick<PanelLayoutState, "dockTo" | "left" | "top">,
  panelSize: Size,
  viewportSize: Size,
  options: PanelAnchorEdges | null = null,
): { left: number; top: number } | null {
  if (!layout?.dockTo) {
    return null;
  }

  assertFiniteGeometry(
    layout.left,
    layout.top,
    panelSize.width,
    panelSize.height,
    viewportSize.width,
    viewportSize.height,
  );
  if (options) {
    for (const anchor of Object.values(options)) {
      if (anchor !== undefined) {
        assertFiniteGeometry(anchor);
      }
    }
  }

  return (
    normalizeHorizontalDock(layout, panelSize, viewportSize, options) ??
    normalizeVerticalDock(layout, panelSize, viewportSize, options)
  );
}

function normalizeHorizontalDock(
  layout: Pick<PanelLayoutState, "dockTo" | "left" | "top">,
  panelSize: Size,
  viewportSize: Size,
  options: PanelAnchorEdges | null,
): { left: number; top: number } | null {
  const dockedMinLeft = PANEL_EDGE_MARGIN;
  const dockedMaxLeft = Math.max(viewportSize.width - panelSize.width - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
  const dockedMinTop = PANEL_EDGE_MARGIN;
  const dockedMaxTop = Math.max(viewportSize.height - panelSize.height - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);

  if (layout.dockTo === DOCK_SIDE.top) {
    return {
      left: clamp(layout.left, dockedMinLeft, dockedMaxLeft),
      top: clamp(options?.anchorTop ?? PANEL_EDGE_MARGIN, dockedMinTop, dockedMaxTop),
    };
  }

  if (layout.dockTo === DOCK_SIDE.bottom) {
    // The bottom anchor is an edge coordinate. Subtract the new height to recover the top.
    return {
      left: clamp(layout.left, dockedMinLeft, dockedMaxLeft),
      top: clamp(
        (options?.anchorBottom ?? viewportSize.height - PANEL_EDGE_MARGIN) - panelSize.height,
        dockedMinTop,
        dockedMaxTop,
      ),
    };
  }

  return null;
}

function normalizeVerticalDock(
  layout: Pick<PanelLayoutState, "dockTo" | "left" | "top">,
  panelSize: Size,
  viewportSize: Size,
  options: PanelAnchorEdges | null,
): { left: number; top: number } | null {
  const dockedMinLeft = PANEL_EDGE_MARGIN;
  const dockedMaxLeft = Math.max(viewportSize.width - panelSize.width - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
  const dockedMinTop = PANEL_EDGE_MARGIN;
  const dockedMaxTop = Math.max(viewportSize.height - panelSize.height - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);

  if (layout.dockTo === DOCK_SIDE.left) {
    return {
      left: clamp(options?.anchorLeft ?? PANEL_EDGE_MARGIN, dockedMinLeft, dockedMaxLeft),
      top: clamp(layout.top, dockedMinTop, dockedMaxTop),
    };
  }

  if (layout.dockTo === DOCK_SIDE.right) {
    // Right anchoring works from the far edge inward as the panel's width changes.
    return {
      left: clamp(
        (options?.anchorRight ?? viewportSize.width - PANEL_EDGE_MARGIN) - panelSize.width,
        dockedMinLeft,
        dockedMaxLeft,
      ),
      top: clamp(layout.top, dockedMinTop, dockedMaxTop),
    };
  }

  return null;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
