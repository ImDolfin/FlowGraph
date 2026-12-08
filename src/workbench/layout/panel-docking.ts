import { DOCK_SIDE } from "../../contracts/panels.js";
import type { Rect } from "./panel-layout-placement.js";
import { assertFiniteGeometry } from "./numbers.js";
import {
  DOCK_PLACEMENT,
  PANEL_DROP_KIND,
  getDockSpanDimension,
  getDockThicknessDimension,
  isVerticalDock,
  type DockEdge,
  type DockPlacement,
  type PanelDimension,
  type PanelKey,
  type PanelDropTarget,
  type ResizeEdge,
} from "./types.js";

interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

/** Requested edge attachment and size for one schema-identified panel. */
export interface DockedPanel<TPanelKey extends string = string> {
  panelKey: TPanelKey;
  dockTo: DockEdge;
  preferredSize: Size;
  dockSpan?: number | null;
}

/** Resolved rectangle for a panel occupying an edge strip. */
export interface ResolvedDockedPanel<TPanelKey extends string = string> {
  panelKey: TPanelKey;
  dockTo: DockEdge;
  rect: Rect;
}

/** Edge panel rectangles and the exact remaining graph rectangle. */
export interface PanelDockLayout<TPanelKey extends string = string> {
  graphRect: Rect;
  panels: ResolvedDockedPanel<TPanelKey>[];
}

/** Minimum and optional maximum dimension for interactive resizing. */
export interface PanelSpanLimits {
  minimum: number;
  maximum: number | null;
}

/** Adjacent dimensions whose sum preserves the dock strip span. */
export interface SharedDockResize<TPanelKey extends string = string> {
  dimension: PanelDimension;
  resizedPanel: { panelKey: TPanelKey; size: number };
  adjacentPanel: { panelKey: TPanelKey; size: number };
}

/** A shared thickness update for every panel on one edge. */
export interface DockThicknessResize<TPanelKey extends string = string> {
  dimension: PanelDimension;
  panelKeys: TPanelKey[];
  size: number;
}

const MINIMUM_GRAPH_WIDTH = 240;
const MINIMUM_GRAPH_HEIGHT = 180;
const PANEL_DRAG_THRESHOLD = 5;

/** One compass guide's edge and hit rectangle. */
export interface PanelDockTarget {
  dockTo: DockEdge;
  rect: Rect;
}

/** Resolves only the compass guide containing the pointer. */
export function resolvePanelDockTarget(point: Point, targets: PanelDockTarget[]): DockEdge | null {
  assertFiniteGeometry(point.x, point.y);

  const target = targets.find(
    (candidate) =>
      point.x >= candidate.rect.left &&
      point.x <= candidate.rect.left + candidate.rect.width &&
      point.y >= candidate.rect.top &&
      point.y <= candidate.rect.top + candidate.rect.height,
  );
  return target?.dockTo ?? null;
}

/** Resolves insertion before or after a docked panel under the pointer. */
export function resolvePanelReorderTarget(
  point: Point,
  panels: ResolvedDockedPanel<PanelKey>[],
  draggedPanelKey: PanelKey,
): PanelDropTarget | null {
  const target = panels.find((panel) => panel.panelKey !== draggedPanelKey && containsPoint(panel.rect, point));
  if (!target) {
    return null;
  }

  const isVertical = isVerticalDock(target.dockTo);
  const pointerPosition = isVertical ? point.y : point.x;
  const targetStart = isVertical ? target.rect.top : target.rect.left;
  const targetSpan = isVertical ? target.rect.height : target.rect.width;

  return {
    kind: PANEL_DROP_KIND.panel,
    panelKey: target.panelKey,
    dockTo: target.dockTo,
    placement: pointerPosition < targetStart + targetSpan / 2 ? DOCK_PLACEMENT.before : DOCK_PLACEMENT.after,
  };
}

/** Inserts a dragged panel before or after another panel without duplicating either key. */
export function buildReorderedPanelKeys(
  panelOrder: PanelKey[],
  draggedPanelKey: PanelKey,
  targetPanelKey: PanelKey,
  placement: DockPlacement,
): PanelKey[] {
  const nextOrder = panelOrder.filter((panelKey) => panelKey !== draggedPanelKey);
  const targetIndex = nextOrder.indexOf(targetPanelKey);
  if (targetIndex < 0) {
    return [...nextOrder, draggedPanelKey];
  }

  nextOrder.splice(targetIndex + (placement === DOCK_PLACEMENT.after ? 1 : 0), 0, draggedPanelKey);
  return nextOrder;
}

/** Keeps dock slot spans in their original positions after panel content is reordered. */
export function remapDockSpansToPanelOrder(
  sourceOrder: PanelKey[],
  nextOrder: PanelKey[],
  sourceSpans: Partial<Record<PanelKey, number>>,
): Partial<Record<PanelKey, number>> {
  const sourceSlotSpans = sourceOrder.flatMap((panelKey) => {
    const span = Object.hasOwn(sourceSpans, panelKey) ? sourceSpans[panelKey] : undefined;
    return typeof span === "number" && Number.isFinite(span) && span > 0 ? [span] : [];
  });
  const nextPanelKeys = nextOrder.filter(
    (panelKey) => Object.hasOwn(sourceSpans, panelKey) && sourceSpans[panelKey] !== undefined,
  );
  if (sourceSlotSpans.length !== nextPanelKeys.length) {
    return {};
  }

  return Object.fromEntries(nextPanelKeys.map((panelKey, index) => [panelKey, sourceSlotSpans[index]]));
}

/** Leaves header clicks docked until the pointer has moved at least five pixels. */
export function hasPanelDragStarted(start: Point, current: Point): boolean {
  assertFiniteGeometry(start.x, start.y, current.x, current.y);
  return Math.hypot(current.x - start.x, current.y - start.y) >= PANEL_DRAG_THRESHOLD;
}

/** Resolves a resize at the boundary between two panels on the same dock strip. */
export function resolveSharedDockResize<TPanelKey extends string>(
  panels: ResolvedDockedPanel<TPanelKey>[],
  panelKey: TPanelKey,
  edge: ResizeEdge,
  deltaX: number,
  deltaY: number,
  getLimits: (panelKey: TPanelKey, dimension: PanelDimension) => PanelSpanLimits,
): SharedDockResize<TPanelKey> | null {
  assertFiniteGeometry(deltaX, deltaY);

  const panel = panels.find((candidate) => candidate.panelKey === panelKey);
  if (!panel) {
    return null;
  }

  const isVertical = isVerticalDock(panel.dockTo);
  const dimension = getDockSpanDimension(panel.dockTo);
  const isLeadingEdge = isVertical ? edge === DOCK_SIDE.top : edge === DOCK_SIDE.left;
  const isTrailingEdge = isVertical ? edge === DOCK_SIDE.bottom : edge === DOCK_SIDE.right;
  if (!isLeadingEdge && !isTrailingEdge) {
    return null;
  }

  const sidePanels = panels.filter((candidate) => candidate.dockTo === panel.dockTo);
  const panelIndex = sidePanels.findIndex((candidate) => candidate.panelKey === panelKey);
  const adjacentPanel = sidePanels[panelIndex + (isLeadingEdge ? -1 : 1)];
  if (!adjacentPanel) {
    return null;
  }

  const panelSpan = panel.rect[dimension];
  const adjacentSpan = adjacentPanel.rect[dimension];
  const totalSpan = panelSpan + adjacentSpan;
  const pointerDelta = isVertical ? deltaY : deltaX;
  const requestedPanelSpan = panelSpan + (isLeadingEdge ? -pointerDelta : pointerDelta);

  const panelLimits = getLimits(panel.panelKey, dimension);
  const adjacentLimits = getLimits(adjacentPanel.panelKey, dimension);
  const nextPanelSpan = resolveSharedPanelSpan(totalSpan, requestedPanelSpan, panelLimits, adjacentLimits);
  if (nextPanelSpan === null) {
    return null;
  }

  return {
    dimension,
    resizedPanel: { panelKey: panel.panelKey, size: nextPanelSpan },
    adjacentPanel: { panelKey: adjacentPanel.panelKey, size: totalSpan - nextPanelSpan },
  };
}

function resolveSharedPanelSpan(
  totalSpan: number,
  requestedPanelSpan: number,
  panelLimits: PanelSpanLimits,
  adjacentLimits: PanelSpanLimits,
): number | null {
  assertFiniteGeometry(panelLimits.minimum, adjacentLimits.minimum);
  if (panelLimits.maximum !== null) {
    assertFiniteGeometry(panelLimits.maximum);
  }

  if (adjacentLimits.maximum !== null) {
    assertFiniteGeometry(adjacentLimits.maximum);
  }

  const minimumPanelSpan = Math.max(panelLimits.minimum, totalSpan - (adjacentLimits.maximum ?? totalSpan));
  const maximumPanelSpan = Math.min(panelLimits.maximum ?? totalSpan, totalSpan - adjacentLimits.minimum);
  if (minimumPanelSpan > maximumPanelSpan) {
    return null;
  }

  return Math.round(clamp(requestedPanelSpan, minimumPanelSpan, maximumPanelSpan));
}

/** Resolves one shared thickness for every panel occupying the same dock strip. */
export function resolveDockThicknessResize<TPanelKey extends string>(
  panels: ResolvedDockedPanel<TPanelKey>[],
  dockSide: DockEdge,
  requestedSize: number,
  getLimits: (panelKey: TPanelKey, dimension: PanelDimension) => PanelSpanLimits,
): DockThicknessResize<TPanelKey> | null {
  assertFiniteGeometry(requestedSize);

  const dimension = getDockThicknessDimension(dockSide);
  const panelKeys = panels.filter((panel) => panel.dockTo === dockSide).map((panel) => panel.panelKey);
  if (panelKeys.length === 0) {
    return null;
  }

  const limits = panelKeys.map((panelKey) => getLimits(panelKey, dimension));
  for (const limit of limits) {
    assertFiniteGeometry(limit.minimum);
    if (limit.maximum !== null) {
      assertFiniteGeometry(limit.maximum);
    }
  }

  const minimum = Math.max(...limits.map((limit) => limit.minimum));
  const maximum = Math.min(...limits.map((limit) => limit.maximum ?? Number.POSITIVE_INFINITY));
  if (minimum > maximum) {
    return null;
  }

  return {
    dimension,
    panelKeys,
    size: Math.round(clamp(requestedSize, minimum, maximum)),
  };
}

/** Fits opposing dock strips around a minimum graph area, then partitions each strip in the supplied panel order. */
export function resolvePanelDockLayout<TPanelKey extends string>(
  viewportSize: Size,
  taskbarClearance: number,
  panels: DockedPanel<TPanelKey>[],
): PanelDockLayout<TPanelKey> {
  assertFiniteGeometry(viewportSize.width, viewportSize.height, taskbarClearance);
  assertFinitePanelSizes(panels);

  const viewportWidth = Math.max(Math.round(viewportSize.width), 0);
  const viewportHeight = Math.max(Math.round(viewportSize.height), 0);
  const protectedTop = clamp(Math.round(taskbarClearance), 0, Math.max(viewportHeight - MINIMUM_GRAPH_HEIGHT, 0));
  const leftPanels = panels.filter((panel) => panel.dockTo === DOCK_SIDE.left);
  const rightPanels = panels.filter((panel) => panel.dockTo === DOCK_SIDE.right);
  const topPanels = panels.filter((panel) => panel.dockTo === DOCK_SIDE.top);
  const bottomPanels = panels.filter((panel) => panel.dockTo === DOCK_SIDE.bottom);
  const [leftWidth, rightWidth] = fitDockPair(
    getStripSize(leftPanels, DOCK_SIDE.left),
    getStripSize(rightPanels, DOCK_SIDE.right),
    Math.max(viewportWidth - MINIMUM_GRAPH_WIDTH, 0),
  );
  const [topHeight, bottomHeight] = fitDockPair(
    getStripSize(topPanels, DOCK_SIDE.top),
    getStripSize(bottomPanels, DOCK_SIDE.bottom),
    Math.max(viewportHeight - protectedTop - MINIMUM_GRAPH_HEIGHT, 0),
  );
  const centerLeft = leftWidth;
  const centerTop = protectedTop + topHeight;
  const centerWidth = Math.max(viewportWidth - leftWidth - rightWidth, 0);
  const centerHeight = Math.max(viewportHeight - centerTop - bottomHeight, 0);
  const graphRect = { left: centerLeft, top: centerTop, width: centerWidth, height: centerHeight };
  const stripRects = dockStripRects(
    { width: viewportWidth, height: viewportHeight },
    graphRect,
    protectedTop,
    rightWidth,
    topHeight,
    bottomHeight,
  );
  return {
    graphRect,
    panels: [
      ...splitDockedPanels(leftPanels, stripRects.left, DOCK_SIDE.left),
      ...splitDockedPanels(rightPanels, stripRects.right, DOCK_SIDE.right),
      ...splitDockedPanels(topPanels, stripRects.top, DOCK_SIDE.top),
      ...splitDockedPanels(bottomPanels, stripRects.bottom, DOCK_SIDE.bottom),
    ],
  };
}

function assertFinitePanelSizes(panels: readonly DockedPanel[]): void {
  for (const panel of panels) {
    assertFiniteGeometry(panel.preferredSize.width, panel.preferredSize.height);
  }
}

function dockStripRects(
  viewport: Size,
  graph: Rect,
  protectedTop: number,
  rightWidth: number,
  topHeight: number,
  bottomHeight: number,
): Record<DockEdge, Rect> {
  const sideHeight = viewport.height - protectedTop;
  return {
    left: { left: 0, top: protectedTop, width: graph.left, height: sideHeight },
    right: { left: viewport.width - rightWidth, top: protectedTop, width: rightWidth, height: sideHeight },
    top: { left: graph.left, top: protectedTop, width: graph.width, height: topHeight },
    bottom: { left: graph.left, top: viewport.height - bottomHeight, width: graph.width, height: bottomHeight },
  };
}

function getStripSize<TPanelKey extends string>(panels: DockedPanel<TPanelKey>[], dockSide: DockEdge): number {
  const dimension = getDockThicknessDimension(dockSide);
  return panels.reduce((size, panel) => Math.max(size, Math.round(panel.preferredSize[dimension])), 0);
}

function fitDockPair(first: number, second: number, available: number): [number, number] {
  // Scale both strips proportionally when space is scarce; assign the remainder to the second strip so pixels are conserved.
  const firstSize = Math.max(first, 0);
  const secondSize = Math.max(second, 0);
  const availableSize = Math.max(Math.round(available), 0);
  const total = firstSize + secondSize;
  if (total <= availableSize) {
    return [firstSize, secondSize];
  }

  if (total === 0) {
    return [0, 0];
  }

  const scale = Math.max(firstSize, secondSize);
  const firstWeight = firstSize / scale;
  const secondWeight = secondSize / scale;
  const fittedFirst = Math.round(availableSize * (firstWeight / (firstWeight + secondWeight)));
  return [fittedFirst, availableSize - fittedFirst];
}

function splitDockedPanels<TPanelKey extends string>(
  panels: DockedPanel<TPanelKey>[],
  strip: Rect,
  dockSide: DockEdge,
): ResolvedDockedPanel<TPanelKey>[] {
  const count = panels.length;
  if (count === 0) {
    return [];
  }

  const isVertical = isVerticalDock(dockSide);
  const dimension = getDockSpanDimension(dockSide);
  const span = strip[dimension];

  // Use custom proportions only when every slot supplies a valid span; mixing saved and default proportions would
  // distort the strip.
  const hasExplicitSpans = panels.every(
    (panel) => typeof panel.dockSpan === "number" && Number.isFinite(panel.dockSpan) && panel.dockSpan > 0,
  );
  const preferredSpans = panels.map((panel) => (hasExplicitSpans ? (panel.dockSpan as number) : 1));
  let preferredTotal = preferredSpans.reduce((total, panelSpan) => total + panelSpan, 0);
  if (!Number.isFinite(preferredTotal)) {
    preferredSpans.fill(1);
    preferredTotal = count;
  }

  let preferredStart = 0;
  return panels.map((panel, index) => {
    const panelSpan = preferredSpans[index];
    const total = preferredTotal || count;
    const start = Math.round((preferredStart / total) * span);
    preferredStart += panelSpan;
    // Derive widths from cumulative rounded boundaries; the final slot consumes the remainder without gaps or overlap.
    const end = index === count - 1 ? span : Math.round((preferredStart / total) * span);
    return {
      panelKey: panel.panelKey,
      dockTo: panel.dockTo,
      rect: isVertical
        ? { left: strip.left, top: strip.top + start, width: strip.width, height: end - start }
        : { left: strip.left + start, top: strip.top, width: end - start, height: strip.height },
    };
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function containsPoint(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.left + rect.width &&
    point.y >= rect.top &&
    point.y <= rect.top + rect.height
  );
}
