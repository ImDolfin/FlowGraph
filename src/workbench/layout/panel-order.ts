import { DOCK_PLACEMENT, type DockPlacement, type PanelKey } from "./types.js";

/** Inserts a dragged panel before or after another panel without duplicating either key. */
export function buildReorderedPanelKeys(
  panelOrder: PanelKey[],
  draggedPanelKey: PanelKey,
  targetPanelKey: PanelKey,
  placement: DockPlacement,
): PanelKey[] {
  // Remove the dragged panel before finding the insertion index to account for the shifted positions.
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
  // Read sizes in the old order and assign them by index in the new order. The slots keep their sizes.
  const sourceSlotSpans = sourceOrder.flatMap((panelKey) => {
    const span = Object.hasOwn(sourceSpans, panelKey) ? sourceSpans[panelKey] : undefined;
    return typeof span === "number" && Number.isFinite(span) && span > 0 ? [span] : [];
  });
  const nextPanelKeys = nextOrder.filter(
    (panelKey) => Object.hasOwn(sourceSpans, panelKey) && sourceSpans[panelKey] !== undefined,
  );
  // If a span is invalid, let the strip use its default distribution.
  if (sourceSlotSpans.length !== nextPanelKeys.length) {
    return {};
  }

  return Object.fromEntries(nextPanelKeys.map((panelKey, index) => [panelKey, sourceSlotSpans[index]]));
}
