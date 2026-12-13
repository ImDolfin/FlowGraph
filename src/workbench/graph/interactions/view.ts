import { ELEMENT_KIND, cloneJson as clone, type Point, type Annotation, type Diagnostic } from "../../../contracts/index.js";
import type { DocumentModel, DocumentSnapshot } from "../../../application/index.js";
import type { GraphRect } from "../geometry.js";
import type { GraphRenderer } from "../rendering/graph-renderer.js";
import {
  GRAPH_CONNECTION_STYLE,
  INITIAL_GRAPH_VIEWPORT,
  type GraphConnectionStyle,
  type GraphNavigationOptions,
  type GraphViewport,
  type GraphViewSnapshot,
} from "../types.js";
import type { GraphDocumentActions } from "./document-actions.js";
import { clampViewport, canProjectViewport, fitBounds, parseGraphViewport, viewportScaleRange, zoomAt } from "./geometry.js";
import { NavigationHistory, type Navigation } from "./navigation-history.js";
import { graphRenderView, type GraphProjection } from "./view-projection.js";
export type { GraphProjection } from "./view-projection.js";

interface ViewHooks {
  readonly connectionStyle: () => GraphConnectionStyle | undefined;
  readonly projection: () => GraphProjection;
  readonly cancelGesture: () => void;
  readonly refreshControls: (snapshot: DocumentSnapshot) => void;
  readonly onViewportChange: (viewport: GraphViewport) => void;
  readonly isDisposed: () => boolean;
}

interface ViewportRestoration {
  readonly viewport: GraphViewport;
  readonly initial?: boolean;
  readonly commitHistory?: () => void;
}

/**
 * Validates and detaches a supplied viewport.
 * @param viewport Candidate transform.
 * @returns A detached viewport.
 * @throws TypeError If the viewport lacks finite coordinates or a finite positive scale.
 */
export function checkedViewport(viewport: GraphViewport): GraphViewport {
  const parsed = parseGraphViewport(viewport);
  if (!parsed) {
    throw new TypeError("Graph viewport needs finite coordinates and a positive scale.");
  }

  return parsed;
}

/** Owns viewport navigation, measured content fitting and render publication. */
export class GraphInteractionView {
  /** Current viewport, in surface pixels. */
  viewport: GraphViewport = { ...INITIAL_GRAPH_VIEWPORT };
  private pendingViewport: ViewportRestoration | null;
  private lastPublishedViewport: GraphViewport;
  private readonly history: NavigationHistory;
  private annotations: readonly Annotation[] = [];
  private diagnostics: readonly Diagnostic[] = [];
  private lastSize: { width: number; height: number } | null = null;

  /**
   * Initializes graph navigation and render publication.
   * @param model Authoritative editor model.
   * @param renderer Retained graph renderer.
   * @param edits Shared graph authoring operations.
   * @param viewport Transform to restore after measuring content.
   * @param navigationOptions Resolved navigation settings.
   * @param hooks Owning controller's view and lifecycle hooks.
   */
  constructor(
    private readonly model: DocumentModel,
    private readonly renderer: GraphRenderer,
    private readonly edits: GraphDocumentActions,
    viewport: GraphViewport,
    private readonly navigationOptions: Readonly<Required<GraphNavigationOptions>>,
    private readonly hooks: ViewHooks,
  ) {
    this.pendingViewport = { viewport, initial: true };
    this.lastPublishedViewport = { ...viewport };
    this.history = new NavigationHistory(navigationOptions.historyLimit);
  }

  /** Restores the preceding navigation snapshot. */
  goBack(): void {
    this.navigate(this.history.back, this.history.forward);
  }

  /** Advances to the following navigation snapshot. */
  goForward(): void {
    this.navigate(this.history.forward, this.history.back);
  }

  /** Whether a previous navigation snapshot can be restored. */
  get canGoBack(): boolean {
    return this.history.back.length > 0;
  }

  /** Whether a later navigation snapshot can be restored. */
  get canGoForward(): boolean {
    return this.history.forward.length > 0;
  }

  /** Returns detached navigation state with the requested viewport while restoration is deferred. */
  get snapshot(): GraphViewSnapshot {
    return {
      viewport: { ...(this.pendingViewport?.viewport ?? this.viewport) },
      canGoBack: this.canGoBack,
      canGoForward: this.canGoForward,
      markedNodeIds: this.edits.authoring.markedNodeIds,
    };
  }

  /** Recomputes measured anchors and applies any deferred viewport restoration. */
  resize(): void {
    if (this.hooks.isDisposed()) {
      return;
    }

    // A changed surface size invalidates the measurements behind any active gesture.
    const size = { width: this.renderer.surface.clientWidth, height: this.renderer.surface.clientHeight };
    if (
      this.hooks.projection().gesture &&
      this.lastSize &&
      (size.width !== this.lastSize.width || size.height !== this.lastSize.height)
    ) {
      this.hooks.cancelGesture();
    }

    if (!this.lastSize || size.width !== this.lastSize.width || size.height !== this.lastSize.height) {
      this.renderer.invalidateMeasurements();
    }

    this.lastSize = size;
    this.render();
  }

  /** Replaces detached annotations without changing authored content or history. */
  setAnnotations(annotations: readonly Annotation[]): void {
    this.annotations = clone(annotations);
    this.render();
  }

  /** Replaces detached validation messages without changing authored content or history. */
  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.diagnostics = clone(diagnostics);
    this.render();
  }

  /** Restores a finite canvas transform without changing authored coordinates or history. */
  setViewport(viewport: GraphViewport): void {
    const next = checkedViewport(viewport);
    this.hooks.cancelGesture();
    this.pendingViewport = { viewport: next };
    this.renderer.measureCanvasSize();
    this.render();
  }

  /**
   * Applies wheel zoom using the current scene's scale range.
   * @param point Canvas point kept fixed during zoom.
   * @param deltaY Wheel delta controlling the zoom direction.
   */
  zoom(point: Point, deltaY: number): void {
    const activeGesture = this.hooks.projection().gesture;
    this.hooks.cancelGesture();
    if (activeGesture) {
      this.renderScene();
    }

    if (this.pendingViewport) {
      this.render();
    }

    const size = this.renderer.canvasSize;
    if (size.width <= 0 || size.height <= 0) {
      return;
    }

    const bounds = this.renderer.wholeContentBounds;
    const range = viewportScaleRange(bounds, size, this.navigationOptions);
    const next = zoomAt(this.viewport, point, deltaY, range);
    if (canProjectViewport(next, size, bounds)) {
      this.viewport = next;
    }
  }

  /**
   * Fits visible content and records the previous navigation state.
   * @param selectionOnly Restricts fitting to selected elements and their owning nodes.
   */
  fit(selectionOnly = false): void {
    this.hooks.cancelGesture();
    const size = this.renderer.measureCanvasSize();
    if (size.width <= 0 || size.height <= 0) {
      this.render();
      return;
    }

    this.renderScene();
    const whole = this.renderer.contentBounds();
    const bounds = selectionOnly ? this.selectionBounds() : whole;
    const { fitPadding, fitSelectionPadding, maximumScale } = this.navigationOptions;
    const padding = selectionOnly ? fitSelectionPadding : fitPadding;
    const fitted = bounds && fitBounds(bounds, size, padding, maximumScale);
    if (fitted && canProjectViewport(fitted, size, whole)) {
      this.recordNavigation();
      this.pendingViewport = null;
      this.viewport = fitted;
    }

    this.render();
  }

  /** Projects the current view and publishes viewport changes. */
  render(viewOnly = false): void {
    if (this.hooks.isDisposed()) {
      return;
    }

    this.renderScene();
    if (this.applyPendingViewport()) {
      this.renderScene();
    }

    if (!viewOnly) {
      this.hooks.refreshControls(this.model.snapshot);
    }

    if (!this.pendingViewport) {
      this.publishViewport();
    }
  }

  private renderScene(): void {
    const size = this.renderer.canvasSize;
    // Resizing can make the current viewport's inverse canvas coordinates overflow.
    if (!canProjectViewport(this.viewport, size, null)) {
      const { minimumScale, maximumScale } = this.navigationOptions;
      const scale = Math.max(minimumScale, Math.min(INITIAL_GRAPH_VIEWPORT.scale, maximumScale));
      this.viewport = { ...INITIAL_GRAPH_VIEWPORT, scale };
    }

    const snapshot = this.model.snapshot;
    const view = graphRenderView(
      snapshot,
      {
        viewport: this.viewport,
        markedNodeIds: this.edits.authoring.markedNodeIds,
        annotations: this.annotations,
        diagnostics: this.diagnostics,
        connectionStyle: this.hooks.connectionStyle() ?? GRAPH_CONNECTION_STYLE.curved,
      },
      this.hooks.projection(),
    );
    this.renderer.render(snapshot, view);
  }

  private publishViewport(): void {
    if (
      this.viewport.x !== this.lastPublishedViewport.x ||
      this.viewport.y !== this.lastPublishedViewport.y ||
      this.viewport.scale !== this.lastPublishedViewport.scale
    ) {
      this.lastPublishedViewport = { ...this.viewport };
      this.hooks.onViewportChange?.({ ...this.viewport });
    }
  }

  private applyPendingViewport(): boolean {
    const restoration = this.pendingViewport;
    if (!restoration) {
      return false;
    }

    const size = this.renderer.canvasSize;
    if (size.width <= 0 || size.height <= 0) {
      return false;
    }

    const bounds = this.renderer.wholeContentBounds;
    // History restores the selection that originally determined the fitted scale.
    const range = restoration.commitHistory
      ? { minimumScale: Number.MIN_VALUE, maximumScale: this.navigationOptions.maximumScale }
      : viewportScaleRange(bounds, size, this.navigationOptions);
    let next = clampViewport(restoration.viewport, size, range);
    this.pendingViewport = null;
    if (!canProjectViewport(next, size, bounds)) {
      if (!restoration.initial) {
        return false;
      }

      next = clampViewport(INITIAL_GRAPH_VIEWPORT, size, range);
      if (!canProjectViewport(next, size, bounds)) {
        throw new RangeError("Graph navigation scales cannot project the current canvas and content.");
      }
    }

    const current = this.viewport;
    this.viewport = next;
    if (restoration.initial) {
      this.lastPublishedViewport = { ...next };
    }

    restoration.commitHistory?.();
    return !!restoration.commitHistory || current.x !== next.x || current.y !== next.y || current.scale !== next.scale;
  }

  private selectionBounds(): GraphRect | null {
    const connectionIds = new Set(
      this.model.selection.targets.flatMap((target) => {
        if (target.kind === ELEMENT_KIND.connection) {
          return [target.id];
        }

        if (target.kind === ELEMENT_KIND.block) {
          const owner = this.edits.authoring.blockLocation(target.id)?.owner;
          return owner?.kind === ELEMENT_KIND.connection ? [owner.id] : [];
        }

        return [];
      }),
    );
    return this.renderer.contentBounds(new Set(this.edits.selectedNodeIds()), connectionIds);
  }

  /** Centers and selects a node after recording navigation. */
  jump(id: string): void {
    const size = this.renderer.measureCanvasSize();
    const bounds = this.renderer.nodeBounds(id);
    if (!bounds || size.width <= 0 || size.height <= 0) {
      return;
    }

    const viewport = {
      ...this.viewport,
      x: size.width / 2 - (bounds.left + bounds.width / 2) * this.viewport.scale,
      y: size.height / 2 - (bounds.top + bounds.height / 2) * this.viewport.scale,
    };
    if (!canProjectViewport(viewport, size, this.renderer.wholeContentBounds)) {
      return;
    }

    this.recordNavigation();
    this.edits.select({ targets: [{ kind: ELEMENT_KIND.node, id }], primary: { kind: ELEMENT_KIND.node, id } });
    this.viewport = viewport;
    this.render();
  }

  private recordNavigation(): void {
    this.history.record(this.navigation());
  }

  private navigate(source: Navigation[], destination: Navigation[]): void {
    const saved = source.at(-1);
    if (!saved) {
      return;
    }

    this.hooks.cancelGesture();
    const current = this.navigation();
    this.pendingViewport = {
      viewport: saved.viewport,
      commitHistory: () => {
        this.history.navigate(source, destination, current);
        this.edits.select(saved.selection, saved.marks);
      },
    };
    this.renderer.measureCanvasSize();
    this.render();
  }

  private navigation(): Navigation {
    return {
      viewport: { ...(this.pendingViewport?.viewport ?? this.viewport) },
      selection: this.model.selection,
      marks: this.edits.authoring.markedNodeIds,
    };
  }
}
