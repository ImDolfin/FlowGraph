import type { Point, PortReference } from "../../contracts/document.js";
import type { PortSchema } from "../../contracts/schema.js";
import type { Annotation, Diagnostic } from "../../contracts/providers.js";
import type { GraphConnectionStyle, GraphViewport } from "../types.js";
import type { GraphFeedback } from "../presentation.js";

/** Transient connection preview in canvas coordinates, separate from authored history. */
export interface GraphPendingConnection {
  readonly source: PortReference;
  readonly current: Point;
  readonly target?: PortReference;
  readonly valid?: boolean;
  /** Existing authored steering point retained while reconnecting a link. */
  readonly position?: Point;
  /** Existing connection whose own painted route must not reserve space against its preview. */
  readonly connectionId?: string;
}

/** Detached render inputs; the renderer never invokes edit or provider policy. */
export interface GraphRenderView {
  readonly viewport: GraphViewport;
  readonly markedNodeIds?: readonly string[];
  readonly positions?: ReadonlyMap<string, Point>;
  /** Previewed link-marker positions, separate from authored document values. */
  readonly connectionPositions?: ReadonlyMap<string, Point>;
  /** Workspace route presentation; omitted values use curved connections. */
  readonly connectionStyle?: GraphConnectionStyle;
  readonly annotations?: readonly Annotation[];
  readonly diagnostics?: readonly Diagnostic[];
  /** Prepared once per feedback frame by the renderer. */
  readonly feedback?: ReadonlyMap<string, GraphFeedback>;
  readonly pendingConnection?: GraphPendingConnection;
}

/** A declared port, or a display-only port retained for an unsupported authored endpoint. */
export interface RenderPort {
  readonly id: string;
  readonly label: string;
  readonly direction: PortSchema["direction"];
  readonly unsupported?: boolean;
}
