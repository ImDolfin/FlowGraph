import {
  isVerticalDock,
  type DockEdge,
  type PanelLayoutState,
  type PanelResizeState,
  type ResizeEdge
} from "./types.js";
import { assertFiniteGeometry } from "./numbers.js";

const PANEL_LAYOUT_MARGIN = 16;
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

interface Placement {
  left: number;
  top: number;
  dockTo?: null;
}

type BlockingBandMode = "max-right" | "min-left" | "max-bottom" | "min-top";

/** Builds the layout changes for an in-progress panel resize. */
export function buildPanelResizeChanges(
  layout: Pick<PanelLayoutState, "dockTo">,
  edge: ResizeEdge,
  deltaX: number,
  deltaY: number,
  resizeState: Pick<PanelResizeState, "startLeft" | "startTop" | "startWidth" | "startHeight">
): Partial<Pick<PanelLayoutState, "left" | "top" | "width" | "height">> {
  assertFiniteGeometry(deltaX, deltaY, resizeState.startLeft, resizeState.startTop, resizeState.startWidth, resizeState.startHeight);
  const changes: { left?: number; top?: number; width?: number; height?: number } = {};
  const dockTo = layout.dockTo ?? null;
  const isFloating = !dockTo;
  const isLeftOrRightDocked = dockTo !== null && isVerticalDock(dockTo);
  const isTopOrBottomDocked = dockTo !== null && !isLeftOrRightDocked;

  if (edge === "left") {
    if (dockTo === "right") {
      changes.width = resizeState.startWidth - deltaX;
    } else if (isFloating || isTopOrBottomDocked) {
      changes.width = resizeState.startWidth - deltaX;
      changes.left = resizeState.startLeft + deltaX;
    }
  } else if (edge === "right" || edge === "corner") {
    if (dockTo === "left") {
      changes.width = resizeState.startWidth + deltaX;
    } else if (isFloating || isTopOrBottomDocked) {
      changes.width = resizeState.startWidth + deltaX;
    }
  }

  if (edge === "top") {
    if (dockTo === "bottom") {
      changes.height = resizeState.startHeight - deltaY;
    } else if (isFloating || isLeftOrRightDocked) {
      changes.height = resizeState.startHeight - deltaY;
      changes.top = resizeState.startTop + deltaY;
    }
  } else if (edge === "bottom" || edge === "corner") {
    if (dockTo === "top" || isFloating || isLeftOrRightDocked) {
      changes.height = resizeState.startHeight + deltaY;
    }
  }

  return changes;
}

/** Resolves a shown-panel placement from viewport size and existing occupied rects. */
export function resolveShownPanelPlacement(
  dockTo: DockEdge | null | undefined,
  size: Size,
  viewportSize: Size,
  occupiedRects: Rect[]
): Placement {
  assertFiniteGeometry(size.width, size.height, viewportSize.width, viewportSize.height);
  for (const rect of occupiedRects) assertFiniteGeometry(rect.left, rect.top, rect.width, rect.height);
  if (dockTo === "left") {
    const top = findFirstAvailableDockOffset(
      getDockBlockingSegments(occupiedRects, dockTo, size, viewportSize),
      size.height,
      viewportSize.height,
      PANEL_LAYOUT_MARGIN,
      PANEL_LAYOUT_GAP
    );

    if (top === null) {
      return resolveDockFallbackFloatingPlacement(size, viewportSize, occupiedRects, {
        left: findBlockingBandExtent(occupiedRects, dockTo, size, viewportSize, "max-right") + PANEL_LAYOUT_GAP,
        top: PANEL_LAYOUT_MARGIN
      }, dockTo);
    }

    return { left: PANEL_LAYOUT_MARGIN, top };
  }

  if (dockTo === "right") {
    const top = findFirstAvailableDockOffset(
      getDockBlockingSegments(occupiedRects, dockTo, size, viewportSize),
      size.height,
      viewportSize.height,
      PANEL_LAYOUT_MARGIN,
      PANEL_LAYOUT_GAP
    );

    if (top === null) {
      return resolveDockFallbackFloatingPlacement(size, viewportSize, occupiedRects, {
        left: findBlockingBandExtent(occupiedRects, dockTo, size, viewportSize, "min-left") - size.width - PANEL_LAYOUT_GAP,
        top: PANEL_LAYOUT_MARGIN
      }, dockTo);
    }

    return {
      left: Math.max(viewportSize.width - size.width - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN),
      top
    };
  }

  if (dockTo === "top") {
    const left = findFirstAvailableDockOffset(
      getDockBlockingSegments(occupiedRects, dockTo, size, viewportSize),
      size.width,
      viewportSize.width,
      Math.max(Math.round((viewportSize.width - size.width) / 2), PANEL_LAYOUT_MARGIN),
      PANEL_LAYOUT_GAP
    );

    if (left === null) {
      return resolveDockFallbackFloatingPlacement(size, viewportSize, occupiedRects, {
        left: Math.max(Math.round((viewportSize.width - size.width) / 2), PANEL_LAYOUT_MARGIN),
        top: findBlockingBandExtent(occupiedRects, dockTo, size, viewportSize, "max-bottom") + PANEL_LAYOUT_GAP
      }, dockTo);
    }

    return { left, top: PANEL_LAYOUT_MARGIN };
  }

  if (dockTo === "bottom") {
    const left = findFirstAvailableDockOffset(
      getDockBlockingSegments(occupiedRects, dockTo, size, viewportSize),
      size.width,
      viewportSize.width,
      Math.max(Math.round((viewportSize.width - size.width) / 2), PANEL_LAYOUT_MARGIN),
      PANEL_LAYOUT_GAP
    );

    if (left === null) {
      return resolveDockFallbackFloatingPlacement(size, viewportSize, occupiedRects, {
        left: Math.max(Math.round((viewportSize.width - size.width) / 2), PANEL_LAYOUT_MARGIN),
        top: findBlockingBandExtent(occupiedRects, dockTo, size, viewportSize, "min-top") - size.height - PANEL_LAYOUT_GAP
      }, dockTo);
    }

    return {
      left,
      top: Math.max(viewportSize.height - size.height - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN)
    };
  }

  return resolveFloatingPanelPlacement(size, viewportSize, occupiedRects, {
    left: Math.max(Math.round((viewportSize.width - size.width) / 2), PANEL_LAYOUT_MARGIN),
    top: Math.max(Math.round((viewportSize.height - size.height) / 2), PANEL_LAYOUT_MARGIN)
  });
}

function getDockBlockingSegments(
  occupiedRects: Rect[],
  dockTo: DockEdge,
  size: Size,
  viewportSize: Size
): Segment[] {
  return occupiedRects
    .filter(panel => doesRectBlockDockPlacement(panel, dockTo, size, viewportSize))
    .map(panel => {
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
  mode: BlockingBandMode
): number {
  const blockers = occupiedRects.filter(panel => doesRectBlockDockPlacement(panel, dockTo, size, viewportSize));
  if (blockers.length === 0) {
    return PANEL_LAYOUT_MARGIN;
  }

  if (mode === "max-right") {
    return blockers.reduce((maximum, panel) => Math.max(maximum, panel.left + panel.width), PANEL_LAYOUT_MARGIN);
  }

  if (mode === "min-left") {
    return blockers.reduce((minimum, panel) => Math.min(minimum, panel.left), viewportSize.width - PANEL_LAYOUT_MARGIN);
  }

  if (mode === "max-bottom") {
    return blockers.reduce((maximum, panel) => Math.max(maximum, panel.top + panel.height), PANEL_LAYOUT_MARGIN);
  }

  if (mode === "min-top") {
    return blockers.reduce((minimum, panel) => Math.min(minimum, panel.top), viewportSize.height - PANEL_LAYOUT_MARGIN);
  }

  return PANEL_LAYOUT_MARGIN;
}

function doesRectBlockDockPlacement(panel: Rect, dockTo: DockEdge, size: Size, viewportSize: Size): boolean {
  if (dockTo === "left") {
    return panel.left < PANEL_LAYOUT_MARGIN + size.width
      && panel.left + panel.width > PANEL_LAYOUT_MARGIN;
  }

  if (dockTo === "right") {
    const dockLeft = Math.max(viewportSize.width - size.width - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN);
    return panel.left < dockLeft + size.width
      && panel.left + panel.width > dockLeft;
  }

  if (dockTo === "top") {
    return panel.top < PANEL_LAYOUT_MARGIN + size.height
      && panel.top + panel.height > PANEL_LAYOUT_MARGIN;
  }

  if (dockTo === "bottom") {
    const dockTop = Math.max(viewportSize.height - size.height - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN);
    return panel.top < dockTop + size.height
      && panel.top + panel.height > dockTop;
  }

  return false;
}

function findFirstAvailableDockOffset(
  segments: Segment[],
  size: number,
  axisLength: number,
  preferredOffset: number,
  gap: number
): number | null {
  const maxOffset = Math.max(axisLength - size - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN);
  const clampedPreferredOffset = clamp(preferredOffset, PANEL_LAYOUT_MARGIN, maxOffset);
  const sortedSegments = segments
    .map(segment => ({
      start: clamp(segment.start, PANEL_LAYOUT_MARGIN, Math.max(axisLength - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN)),
      end: clamp(segment.end, PANEL_LAYOUT_MARGIN, Math.max(axisLength - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN))
    }))
    .sort((left, right) => left.start - right.start);
  const preferredPlacement = findSegmentGap(sortedSegments, size, clampedPreferredOffset, maxOffset, gap);

  if (preferredPlacement !== null) {
    return preferredPlacement;
  }

  return findSegmentGap(sortedSegments, size, PANEL_LAYOUT_MARGIN, maxOffset, gap);
}

function findSegmentGap(
  segments: Segment[],
  size: number,
  startOffset: number,
  maxOffset: number,
  gap: number
): number | null {
  // Segments are sorted: skip covered positions and advance past blockers until the requested span fits, or the axis is exhausted.
  let candidate = startOffset;

  for (const segment of segments) {
    if (segment.end <= candidate) {
      continue;
    }

    if (candidate + size <= segment.start - gap) {
      return candidate;
    }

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
  preferredPosition: { left: number; top: number }
): Placement {
  const maxLeft = Math.max(viewportSize.width - size.width - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN);
  const maxTop = Math.max(viewportSize.height - size.height - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN);
  const startLeft = clamp(preferredPosition.left, PANEL_LAYOUT_MARGIN, maxLeft);
  const startTop = clamp(preferredPosition.top, PANEL_LAYOUT_MARGIN, maxTop);
  const candidates: Array<{ left: number; top: number; distance: number }> = [];

  for (let top = PANEL_LAYOUT_MARGIN; top <= maxTop; top += FLOATING_PLACEMENT_STEP) {
    for (let left = PANEL_LAYOUT_MARGIN; left <= maxLeft; left += FLOATING_PLACEMENT_STEP) {
      candidates.push({
        left,
        top,
        distance: Math.abs(left - startLeft) + Math.abs(top - startTop)
      });
    }
  }

  // Search the finite grid nearest the preferred position first; when no free rectangle exists, retain a visible clamped fallback.
  candidates.sort((leftCandidate, rightCandidate) => leftCandidate.distance - rightCandidate.distance);
  for (const candidate of candidates) {
    if (!findOverlappingRect(candidate.left, candidate.top, size.width, size.height, occupiedRects)) {
      return { left: candidate.left, top: candidate.top, dockTo: null };
    }
  }

  return { left: startLeft, top: startTop, dockTo: null };
}

function resolveDockFallbackFloatingPlacement(
  size: Size,
  viewportSize: Size,
  occupiedRects: Rect[],
  preferredPosition: { left: number; top: number },
  dockTo: DockEdge
): Placement {
  const maxLeft = Math.max(viewportSize.width - size.width - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN);
  const maxTop = Math.max(viewportSize.height - size.height - PANEL_LAYOUT_MARGIN, PANEL_LAYOUT_MARGIN);
  const startLeft = clamp(preferredPosition.left, PANEL_LAYOUT_MARGIN, maxLeft);
  const startTop = clamp(preferredPosition.top, PANEL_LAYOUT_MARGIN, maxTop);
  const candidates: Array<{ left: number; top: number }> = [];

  if (isVerticalDock(dockTo)) {
    for (let distance = 0; distance <= maxTop - PANEL_LAYOUT_MARGIN; distance += FLOATING_PLACEMENT_STEP) {
      const offsets = distance === 0 ? [0] : [distance, -distance];
      for (const offset of offsets) {
        const top = clamp(startTop + offset, PANEL_LAYOUT_MARGIN, maxTop);
        candidates.push({ left: startLeft, top });
      }
    }

    for (let xDistance = FLOATING_PLACEMENT_STEP; xDistance <= maxLeft - PANEL_LAYOUT_MARGIN; xDistance += FLOATING_PLACEMENT_STEP) {
      const horizontalOffset = dockTo === "left" ? xDistance : -xDistance;
      const left = clamp(startLeft + horizontalOffset, PANEL_LAYOUT_MARGIN, maxLeft);
      for (let yDistance = 0; yDistance <= maxTop - PANEL_LAYOUT_MARGIN; yDistance += FLOATING_PLACEMENT_STEP) {
        const offsets = yDistance === 0 ? [0] : [yDistance, -yDistance];
        for (const offset of offsets) {
          const top = clamp(startTop + offset, PANEL_LAYOUT_MARGIN, maxTop);
          candidates.push({ left, top });
        }
      }
    }
  } else {
    for (let distance = 0; distance <= maxLeft - PANEL_LAYOUT_MARGIN; distance += FLOATING_PLACEMENT_STEP) {
      const offsets = distance === 0 ? [0] : [distance, -distance];
      for (const offset of offsets) {
        const left = clamp(startLeft + offset, PANEL_LAYOUT_MARGIN, maxLeft);
        candidates.push({ left, top: startTop });
      }
    }

    for (let yDistance = FLOATING_PLACEMENT_STEP; yDistance <= maxTop - PANEL_LAYOUT_MARGIN; yDistance += FLOATING_PLACEMENT_STEP) {
      const verticalOffset = dockTo === "top" ? yDistance : -yDistance;
      const top = clamp(startTop + verticalOffset, PANEL_LAYOUT_MARGIN, maxTop);
      for (let xDistance = 0; xDistance <= maxLeft - PANEL_LAYOUT_MARGIN; xDistance += FLOATING_PLACEMENT_STEP) {
        const offsets = xDistance === 0 ? [0] : [xDistance, -xDistance];
        for (const offset of offsets) {
          const left = clamp(startLeft + offset, PANEL_LAYOUT_MARGIN, maxLeft);
          candidates.push({ left, top });
        }
      }
    }
  }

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

function findOverlappingRect(
  left: number,
  top: number,
  width: number,
  height: number,
  occupiedRects: Rect[]
): Rect | null {
  return occupiedRects.find(other => rectanglesIntersect({ left, top, width, height }, other)) ?? null;
}

function rectanglesIntersect(leftRect: Rect, rightRect: Rect): boolean {
  return leftRect.left < rightRect.left + rightRect.width
    && leftRect.left + leftRect.width > rightRect.left
    && leftRect.top < rightRect.top + rightRect.height
    && leftRect.top + leftRect.height > rightRect.top;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
