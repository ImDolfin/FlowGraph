/** Connection geometry used by one graph view. */
export const GRAPH_CONNECTION_STYLE = Object.freeze({ orthogonal: "orthogonal", curved: "curved" } as const);

/** Supported graph connection geometry. */
export type GraphConnectionStyle = (typeof GRAPH_CONNECTION_STYLE)[keyof typeof GRAPH_CONNECTION_STYLE];

/** Instance canvas transform; authored coordinates remain independent of pan and zoom. */
export interface GraphViewport {
  /** Horizontal translation in surface pixels, applied after scaling world coordinates. */
  readonly x: number;
  /** Vertical translation in surface pixels, applied after scaling world coordinates. */
  readonly y: number;
  /** Surface pixels per world unit. */
  readonly scale: number;
}

/** Default canvas transform before panning or zooming. */
export const INITIAL_GRAPH_VIEWPORT: GraphViewport = Object.freeze({ x: 0, y: 0, scale: 1 });

/** Detached graph navigation state, outside authored history and stored documents. */
export interface GraphViewSnapshot {
  readonly viewport: GraphViewport;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  /** Independently marked nodes used by group movement, copying, deletion and fitting. */
  readonly markedNodeIds: readonly string[];
}
