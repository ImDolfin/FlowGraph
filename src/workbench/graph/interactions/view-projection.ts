import type { Point } from "../../../contracts/index.js";
import type { DocumentSnapshot } from "../../../application/index.js";
import { worldPoint } from "../geometry.js";
import type { GraphRenderView } from "../rendering/types.js";
import { GESTURE_KIND, type Gesture } from "./gesture-machine.js";

/** Transient inputs owned by pointer handling and consumed by the graph view. */
export interface GraphProjection {
  /** Current gesture, when one is active. */
  readonly gesture: Gesture | null;
  /** Preview node coordinates by identity. */
  readonly positions: ReadonlyMap<string, Point>;
  /** Preview connection marker coordinates by identity. */
  readonly connectionPositions: ReadonlyMap<string, Point>;
}

/**
 * Combines stable view settings with transient pointer input.
 * @param snapshot Current document and selection.
 * @param view Stable projection settings.
 * @param projection Pointer-owned preview state.
 * @returns View inputs for one render.
 */
export function graphRenderView(
  snapshot: DocumentSnapshot,
  view: GraphRenderView,
  projection: GraphProjection,
): GraphRenderView {
  const gesture = projection.gesture;
  const reconnecting =
    gesture?.kind === GESTURE_KIND.connection && gesture.connectionId
      ? snapshot.document.connections.find((connection) => connection.id === gesture.connectionId)
      : undefined;

  return {
    ...view,
    positions: projection.positions,
    connectionPositions: projection.connectionPositions,
    pendingConnection:
      gesture?.kind === GESTURE_KIND.connection && gesture.source
        ? {
            source: gesture.source,
            current: worldPoint(gesture.current, view.viewport),
            target: gesture.target,
            valid: gesture.valid,
            position: reconnecting?.position ?? undefined,
            connectionId: reconnecting?.id,
          }
        : undefined,
  };
}
