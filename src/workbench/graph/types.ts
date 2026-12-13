/** Connection geometry used by one graph view. */
export const GRAPH_CONNECTION_STYLE = Object.freeze({ orthogonal: "orthogonal", curved: "curved" } as const);

/** Supported graph connection geometry. */
export type GraphConnectionStyle = (typeof GRAPH_CONNECTION_STYLE)[keyof typeof GRAPH_CONNECTION_STYLE];

/** Host-owned navigation settings, separate from authored data and persisted UI preferences. */
export interface GraphNavigationOptions {
  /** Ordinary zoom floor; large graphs extend it down to their fitted scale. Defaults to 0.45. */
  readonly minimumScale?: number;
  /** Strict upper zoom bound. Defaults to 1.8. */
  readonly maximumScale?: number;
  /** Canvas padding in pixels for fitting the whole graph. Defaults to 28. */
  readonly fitPadding?: number;
  /** Canvas padding in pixels for fitting selected elements. Defaults to 20. */
  readonly fitSelectionPadding?: number;
  /** Retained Back/Forward snapshots; zero disables navigation history. Defaults to 30. */
  readonly historyLimit?: number;
  /** Retained node and block definition keys per list; zero disables recents. Defaults to eight. */
  readonly recentDefinitionLimit?: number;
}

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
