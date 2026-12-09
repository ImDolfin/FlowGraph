import { DOCK_SIDE } from "../../contracts/panels.js";
import { PANEL_GEOMETRY_FIELD, isVerticalDock, type DockEdge } from "./types.js";
import { PANEL_EDGE_MARGIN, assertFiniteGeometry } from "./numbers.js";

const PANEL_LAYOUT_GAP = 8;
const FLOATING_PLACEMENT_STEP = 24;

interface Size {
  width: number;
  height: number;
}

/** A rectangle relative to its owning layout container. */
export interface Rect extends Size {
  left: number;
  top: number;
}

interface Segment {
  start: number;
  end: number;
}

interface PanelPosition {
  left: number;
  top: number;
}

interface Placement extends PanelPosition {
  dockTo?: null;
}

// Fallback placement measures how far the blockers extend inward from the requested dock edge.
const BLOCKING_BAND_MODE = {
  maxRight: "max-right",
  minLeft: "min-left",
  maxBottom: "max-bottom",
  minTop: "min-top",
} as const;

type BlockingBandMode = (typeof BLOCKING_BAND_MODE)[keyof typeof BLOCKING_BAND_MODE];

export { buildPanelResizeChanges } from "./panel-resize.js";

/** Resolves a shown-panel placement from viewport size and existing occupied rects. */
export function resolveShownPanelPlacement(
  dockTo: DockEdge | null | undefined,
  size: Size,
  viewportSize: Size,
  occupiedRects: Rect[],
): Placement {
  assertFiniteGeometry(size.width, size.height, viewportSize.width, viewportSize.height);
  for (const rect of occupiedRects) {
    assertFiniteGeometry(rect.left, rect.top, rect.width, rect.height);
  }

  if (dockTo === DOCK_SIDE.left || dockTo === DOCK_SIDE.right) {
    return resolveVerticalDockPlacement(dockTo, size, viewportSize, occupiedRects);
  }

  if (dockTo === DOCK_SIDE.top || dockTo === DOCK_SIDE.bottom) {
    return resolveHorizontalDockPlacement(dockTo, size, viewportSize, occupiedRects);
  }

  return resolveFloatingPanelPlacement(size, viewportSize, occupiedRects, {
    left: Math.max(Math.round((viewportSize.width - size.width) / 2), PANEL_EDGE_MARGIN),
    top: Math.max(Math.round((viewportSize.height - size.height) / 2), PANEL_EDGE_MARGIN),
  });
}

function resolveVerticalDockPlacement(
  dockTo: typeof DOCK_SIDE.left | typeof DOCK_SIDE.right,
  size: Size,
  viewportSize: Size,
  occupiedRects: Rect[],
): Placement {
  const top = findFirstAvailableDockOffset(
    getDockBlockingSegments(occupiedRects, dockTo, size, viewportSize),
    size.height,
    viewportSize.height,
    PANEL_EDGE_MARGIN,
    PANEL_LAYOUT_GAP,
  );
  if (top !== null) {
    const left =
      dockTo === DOCK_SIDE.left
        ? PANEL_EDGE_MARGIN
        : Math.max(viewportSize.width - size.width - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
    return { left, top };
  }

  // When the dock band is full, start the floating search just inside its innermost blocker.
  const mode = dockTo === DOCK_SIDE.left ? BLOCKING_BAND_MODE.maxRight : BLOCKING_BAND_MODE.minLeft;
  const extent = findBlockingBandExtent(occupiedRects, dockTo, size, viewportSize, mode);
  const left = dockTo === DOCK_SIDE.left ? extent + PANEL_LAYOUT_GAP : extent - size.width - PANEL_LAYOUT_GAP;
  return resolveDockFallbackFloatingPlacement(size, viewportSize, occupiedRects, { left, top: PANEL_EDGE_MARGIN }, dockTo);
}

function resolveHorizontalDockPlacement(
  dockTo: typeof DOCK_SIDE.top | typeof DOCK_SIDE.bottom,
  size: Size,
  viewportSize: Size,
  occupiedRects: Rect[],
): Placement {
  // Horizontal docks try the center first. The gap search can wrap back to the left margin.
  const centeredLeft = Math.max(Math.round((viewportSize.width - size.width) / 2), PANEL_EDGE_MARGIN);
  const left = findFirstAvailableDockOffset(
    getDockBlockingSegments(occupiedRects, dockTo, size, viewportSize),
    size.width,
    viewportSize.width,
    centeredLeft,
    PANEL_LAYOUT_GAP,
  );
  if (left !== null) {
    const top =
      dockTo === DOCK_SIDE.top
        ? PANEL_EDGE_MARGIN
        : Math.max(viewportSize.height - size.height - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
    return { left, top };
  }

  const mode = dockTo === DOCK_SIDE.top ? BLOCKING_BAND_MODE.maxBottom : BLOCKING_BAND_MODE.minTop;
  const extent = findBlockingBandExtent(occupiedRects, dockTo, size, viewportSize, mode);
  const top = dockTo === DOCK_SIDE.top ? extent + PANEL_LAYOUT_GAP : extent - size.height - PANEL_LAYOUT_GAP;
  return resolveDockFallbackFloatingPlacement(size, viewportSize, occupiedRects, { left: centeredLeft, top }, dockTo);
}

function getDockBlockingSegments(occupiedRects: Rect[], dockTo: DockEdge, size: Size, viewportSize: Size): Segment[] {
  // Project only panels that cross the requested dock band. The remaining search needs just one axis.
  return occupiedRects
    .filter((panel) => doesRectBlockDockPlacement(panel, dockTo, size, viewportSize))
    .map((panel) => {
      if (isVerticalDock(dockTo)) {
        return { start: panel.top, end: panel.top + panel.height };
      }

      return { start: panel.left, end: panel.left + panel.width };
    });
}

function findBlockingBandExtent(
  occupiedRects: Rect[],
  dockTo: DockEdge,
  size: Size,
  viewportSize: Size,
  mode: BlockingBandMode,
): number {
  const blockers = occupiedRects.filter((panel) => doesRectBlockDockPlacement(panel, dockTo, size, viewportSize));
  if (blockers.length === 0) {
    return PANEL_EDGE_MARGIN;
  }

  if (mode === BLOCKING_BAND_MODE.maxRight) {
    return blockers.reduce((maximum, panel) => Math.max(maximum, panel.left + panel.width), PANEL_EDGE_MARGIN);
  }

  if (mode === BLOCKING_BAND_MODE.minLeft) {
    return blockers.reduce((minimum, panel) => Math.min(minimum, panel.left), viewportSize.width - PANEL_EDGE_MARGIN);
  }

  if (mode === BLOCKING_BAND_MODE.maxBottom) {
    return blockers.reduce((maximum, panel) => Math.max(maximum, panel.top + panel.height), PANEL_EDGE_MARGIN);
  }

  if (mode === BLOCKING_BAND_MODE.minTop) {
    return blockers.reduce((minimum, panel) => Math.min(minimum, panel.top), viewportSize.height - PANEL_EDGE_MARGIN);
  }

  return PANEL_EDGE_MARGIN;
}

function doesRectBlockDockPlacement(panel: Rect, dockTo: DockEdge, size: Size, viewportSize: Size): boolean {
  if (dockTo === DOCK_SIDE.left) {
    return panel.left < PANEL_EDGE_MARGIN + size.width && panel.left + panel.width > PANEL_EDGE_MARGIN;
  }

  if (dockTo === DOCK_SIDE.right) {
    const dockLeft = Math.max(viewportSize.width - size.width - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
    return panel.left < dockLeft + size.width && panel.left + panel.width > dockLeft;
  }

  if (dockTo === DOCK_SIDE.top) {
    return panel.top < PANEL_EDGE_MARGIN + size.height && panel.top + panel.height > PANEL_EDGE_MARGIN;
  }

  if (dockTo === DOCK_SIDE.bottom) {
    const dockTop = Math.max(viewportSize.height - size.height - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
    return panel.top < dockTop + size.height && panel.top + panel.height > dockTop;
  }

  return false;
}

function findFirstAvailableDockOffset(
  segments: Segment[],
  size: number,
  axisLength: number,
  preferredOffset: number,
  gap: number,
): number | null {
  const maxOffset = Math.max(axisLength - size - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
  const clampedPreferredOffset = clamp(preferredOffset, PANEL_EDGE_MARGIN, maxOffset);

  const sortedSegments = segments
    .map((segment) => ({
      start: clamp(segment.start, PANEL_EDGE_MARGIN, Math.max(axisLength - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN)),
      end: clamp(segment.end, PANEL_EDGE_MARGIN, Math.max(axisLength - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN)),
    }))
    .sort((left, right) => left.start - right.start);

  const preferredPlacement = findSegmentGap(sortedSegments, size, clampedPreferredOffset, maxOffset, gap);

  if (preferredPlacement !== null) {
    return preferredPlacement;
  }

  return findSegmentGap(sortedSegments, size, PANEL_EDGE_MARGIN, maxOffset, gap);
}

function findSegmentGap(segments: Segment[], size: number, startOffset: number, maxOffset: number, gap: number): number | null {
  // In start order, a gap before the next blocker cannot be crossed by any later blocker.
  let candidate = startOffset;

  for (const segment of segments) {
    if (segment.end <= candidate) {
      continue;
    }

    if (candidate + size <= segment.start - gap) {
      return candidate;
    }

    // Jump to the far edge of the blocker and keep the gap between panels.
    candidate = Math.max(candidate, segment.end + gap);
    if (candidate > maxOffset) {
      return null;
    }
  }

  return candidate <= maxOffset ? candidate : null;
}

function resolveFloatingPanelPlacement(
  size: Size,
  viewportSize: Size,
  occupiedRects: Rect[],
  preferredPosition: PanelPosition,
): Placement {
  const maxLeft = Math.max(viewportSize.width - size.width - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
  const maxTop = Math.max(viewportSize.height - size.height - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
  const startLeft = clamp(preferredPosition.left, PANEL_EDGE_MARGIN, maxLeft);
  const startTop = clamp(preferredPosition.top, PANEL_EDGE_MARGIN, maxTop);
  const candidates: Array<{ left: number; top: number; distance: number }> = [];

  // Score grid points by the combined horizontal and vertical travel from the preferred position.
  for (let top = PANEL_EDGE_MARGIN; top <= maxTop; top += FLOATING_PLACEMENT_STEP) {
    for (let left = PANEL_EDGE_MARGIN; left <= maxLeft; left += FLOATING_PLACEMENT_STEP) {
      candidates.push({
        left,
        top,
        distance: Math.abs(left - startLeft) + Math.abs(top - startTop),
      });
    }
  }

  candidates.sort((leftCandidate, rightCandidate) => leftCandidate.distance - rightCandidate.distance);
  for (const candidate of candidates) {
    if (!findOverlappingRect(candidate.left, candidate.top, size.width, size.height, occupiedRects)) {
      return { left: candidate.left, top: candidate.top, dockTo: null };
    }
  }

  // If every grid point overlaps, keep the preferred position clamped to the viewport.
  return { left: startLeft, top: startTop, dockTo: null };
}

function resolveDockFallbackFloatingPlacement(
  size: Size,
  viewportSize: Size,
  occupiedRects: Rect[],
  preferredPosition: PanelPosition,
  dockTo: DockEdge,
): Placement {
  const maxLeft = Math.max(viewportSize.width - size.width - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
  const maxTop = Math.max(viewportSize.height - size.height - PANEL_EDGE_MARGIN, PANEL_EDGE_MARGIN);
  const start = {
    left: clamp(preferredPosition.left, PANEL_EDGE_MARGIN, maxLeft),
    top: clamp(preferredPosition.top, PANEL_EDGE_MARGIN, maxTop),
  };

  const candidates = dockFallbackCandidates(start, { left: maxLeft, top: maxTop }, dockTo);
  // Clamping different offsets can produce the same rectangle at the viewport edge.
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = `${candidate.left}:${candidate.top}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    if (!findOverlappingRect(candidate.left, candidate.top, size.width, size.height, occupiedRects)) {
      return { left: candidate.left, top: candidate.top, dockTo: null };
    }
  }

  return resolveFloatingPanelPlacement(size, viewportSize, occupiedRects, preferredPosition);
}

function dockFallbackCandidates(start: PanelPosition, maximum: PanelPosition, dockTo: DockEdge): PanelPosition[] {
  const vertical = isVerticalDock(dockTo);
  const acrossAxis = vertical ? PANEL_GEOMETRY_FIELD.left : PANEL_GEOMETRY_FIELD.top;
  const alongAxis = vertical ? PANEL_GEOMETRY_FIELD.top : PANEL_GEOMETRY_FIELD.left;
  const direction = dockTo === DOCK_SIDE.left || dockTo === DOCK_SIDE.top ? 1 : -1;
  const candidates: PanelPosition[] = [];

  // Search both ways along the dock before stepping farther inward from it.
  for (let across = 0; across <= maximum[acrossAxis] - PANEL_EDGE_MARGIN; across += FLOATING_PLACEMENT_STEP) {
    const fixed =
      across === 0 ? start[acrossAxis] : clamp(start[acrossAxis] + direction * across, PANEL_EDGE_MARGIN, maximum[acrossAxis]);
    for (let along = 0; along <= maximum[alongAxis] - PANEL_EDGE_MARGIN; along += FLOATING_PLACEMENT_STEP) {
      const offsets = along === 0 ? [0] : [along, -along];
      for (const offset of offsets) {
        const moving = clamp(start[alongAxis] + offset, PANEL_EDGE_MARGIN, maximum[alongAxis]);
        candidates.push(vertical ? { left: fixed, top: moving } : { left: moving, top: fixed });
      }
    }
  }

  return candidates;
}

function findOverlappingRect(left: number, top: number, width: number, height: number, occupiedRects: Rect[]): Rect | null {
  return occupiedRects.find((other) => rectanglesIntersect({ left, top, width, height }, other)) ?? null;
}

function rectanglesIntersect(leftRect: Rect, rightRect: Rect): boolean {
  // Strict comparisons let rectangles touch at the edge without treating that as overlap.
  return (
    leftRect.left < rightRect.left + rightRect.width &&
    leftRect.left + leftRect.width > rightRect.left &&
    leftRect.top < rightRect.top + rightRect.height &&
    leftRect.top + leftRect.height > rightRect.top
  );
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
