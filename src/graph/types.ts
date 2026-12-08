/** Connection geometry used by one graph view. */
export type GraphConnectionStyle = "orthogonal" | "curved";

/** Instance canvas transform; authored coordinates remain independent of pan and zoom. */
export interface GraphViewport {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** Detached graph navigation state, outside authored history and stored documents. */
export interface GraphViewSnapshot {
  readonly viewport: GraphViewport;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  /** Independently marked nodes used by group movement, copying, deletion and fitting. */
  readonly markedNodeIds: readonly string[];
}
