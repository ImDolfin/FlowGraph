import { ELEMENT_KIND, type Point } from "../../../contracts/index.js";
import type { DocumentSnapshot } from "../../../application/index.js";
import { CSS_VALUE, CSS_VISIBILITY } from "../../ui/runtime-values.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES, GRAPH_DOM_SELECTORS } from "../dom-hooks.js";
import { worldPoint, type GraphRect } from "../geometry.js";
import { feedbackFor, indexFeedback } from "../presentation.js";
import { GraphConnections } from "./connections.js";
import { setText } from "./dom.js";
import { GraphNodes } from "./nodes.js";
import { GraphRoutes } from "./routes.js";
import { GraphScene } from "./scene.js";
import type { GraphRenderView } from "./types.js";

const PORT_LABEL_BOUNDS_SELECTOR = `.${GRAPH_DOM_CLASSES.portLabel},${GRAPH_DOM_SELECTORS.portLabelText}`;

/** Instance-owned graph DOM projection; edits and gestures remain controller-owned. */
export class GraphRenderer {
  readonly surface: HTMLElement;
  private readonly scene: GraphScene;
  private readonly nodes: GraphNodes;
  private readonly routes: GraphRoutes;
  private readonly connections: GraphConnections;
  private disposed = false;
  private lastSnapshot: DocumentSnapshot | null = null;
  private lastView: GraphRenderView | null = null;
  private marksKey = "";
  private feedbackAnnotations: GraphRenderView["annotations"];
  private feedbackDiagnostics: GraphRenderView["diagnostics"];
  private feedback = indexFeedback();
  private wholeBounds: GraphRect | null | undefined;
  private lastMarkerPreview = false;
  private measuredCanvasSize: { readonly width: number; readonly height: number } | undefined;

  /**
   * Mounts the retained layers and begins observing card and surface geometry.
   * @param container Graph host for the retained layers.
   * @param onSurfaceResize Requests a render with navigation adapted to the new canvas size.
   */
  constructor(container: HTMLElement, onSurfaceResize: () => void) {
    this.scene = new GraphScene(container);
    this.surface = this.scene.surface;
    const invalidateContentBounds = () => {
      this.wholeBounds = undefined;
    };
    this.nodes = new GraphNodes(
      this.scene,
      (surfaceChanged) => {
        this.wholeBounds = undefined;
        if (surfaceChanged) {
          this.measuredCanvasSize = undefined;
          onSurfaceResize();
          return;
        }

        if (this.lastSnapshot && this.lastView) {
          this.render(this.lastSnapshot, this.lastView);
        }
      },
      invalidateContentBounds,
    );
    this.routes = new GraphRoutes(
      this.nodes,
      () => this.connections.connections,
      () => this.lastSnapshot,
    );
    this.connections = new GraphConnections(this.scene, this.nodes, this.routes, invalidateContentBounds);
    this.nodes.observeSizes();
  }

  /** Reconciles nodes before measuring ports so loaded routes are correct without further interaction. */
  render(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    if (this.disposed) {
      return;
    }

    this.prepareFrame(snapshot, view);
    view = { ...view, feedback: this.feedback };
    const document = snapshot.document;
    const marksKey = JSON.stringify(view.markedNodeIds ?? []);
    const previous = this.lastSnapshot,
      previousView = this.lastView;
    this.lastSnapshot = snapshot;
    this.lastView = view;

    const markerPreview = !!view.connectionPositions?.size;
    if (markerPreview || this.lastMarkerPreview || previousView?.connectionStyle !== view.connectionStyle) {
      this.wholeBounds = undefined;
    }

    this.lastMarkerPreview = markerPreview;
    // Reuse existing cards when only the viewport or transient geometry changes.
    if (this.canRenderPreview(previous, previousView, snapshot, view, marksKey)) {
      this.renderPreview(snapshot, view);
      return;
    }

    this.marksKey = marksKey;
    this.wholeBounds = undefined;
    this.reconcileNodes(snapshot, view);
    this.connections.reconcileConnections(snapshot, view);
    this.connections.renderPending(view);
    this.scene.empty.hidden = document.nodes.length > 0;
    this.updateDocumentFeedback(view);
  }

  private prepareFrame(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    this.nodes.invalidateUnobservedMask();

    if (![view.viewport.x, view.viewport.y, view.viewport.scale].every(Number.isFinite) || view.viewport.scale <= 0) {
      throw new TypeError("Graph viewport must contain finite coordinates and a positive scale.");
    }

    this.nodes.beginFrame();
    this.routes.beginFrame(snapshot, view);
    this.scene.projectViewport(view.viewport);

    if (view.annotations !== this.feedbackAnnotations || view.diagnostics !== this.feedbackDiagnostics) {
      this.feedbackAnnotations = view.annotations;
      this.feedbackDiagnostics = view.diagnostics;
      this.feedback = indexFeedback(view.annotations, view.diagnostics);
    }
  }

  private canRenderPreview(
    previous: DocumentSnapshot | null,
    previousView: GraphRenderView | null,
    snapshot: DocumentSnapshot,
    view: GraphRenderView,
    marksKey: string,
  ): boolean {
    const document = snapshot.document;
    const schema = snapshot.schema;
    return (
      previous?.document === document &&
      previous.schema === schema &&
      previous.selection === snapshot.selection &&
      previousView !== null &&
      previousView.annotations === view.annotations &&
      previousView.diagnostics === view.diagnostics &&
      this.marksKey === marksKey
    );
  }

  private updateDocumentFeedback(view: GraphRenderView): void {
    const feedback = feedbackFor({ kind: ELEMENT_KIND.document }, view.annotations, view.diagnostics, view.feedback);
    this.scene.documentFeedback.setAttribute(GRAPH_DOM_ATTRIBUTES.tone, feedback.tone);
    this.scene.documentFeedback.hidden = feedback.labels.length === 0;
    setText(this.scene.documentFeedback, feedback.labels.join(" · "));
  }

  /**
   * Measures enclosing visible bounds, including route detours and labels.
   * @param nodeIds Optional filter for cards and their labels.
   * @param connectionIds Included routes when filtering cards.
   * @returns World bounds for the requested content, or null when empty.
   */
  contentBounds(nodeIds?: ReadonlySet<string>, connectionIds?: ReadonlySet<string>): GraphRect | null {
    const bounds = enclosingBounds(this.measureContent(nodeIds, connectionIds));
    if (!nodeIds) {
      this.wholeBounds = bounds;
    }

    return bounds;
  }

  /** Cached enclosing visible bounds for zoom and viewport restoration. */
  get wholeContentBounds(): GraphRect | null {
    return this.wholeBounds === undefined ? this.contentBounds() : this.wholeBounds;
  }

  private measureContent(nodeIds?: ReadonlySet<string>, connectionIds?: ReadonlySet<string>): GraphRect[] {
    const bounds = [...this.nodes.bounds].filter(([id]) => !nodeIds || nodeIds.has(id)).map(([, rect]) => ({ ...rect }));
    const surface = this.surface.getBoundingClientRect();
    const add = (element: Element) => this.addElementBounds(bounds, element, surface);
    for (const [id, card] of this.nodes.nodes) {
      if (!nodeIds || nodeIds.has(id)) {
        for (const label of card.element.querySelectorAll(PORT_LABEL_BOUNDS_SELECTOR)) {
          add(label);
        }
      }
    }

    if (nodeIds && !connectionIds?.size) {
      return bounds;
    }

    for (const [id, connection] of this.connections.connections) {
      if (nodeIds && !connectionIds?.has(id)) {
        continue;
      }

      if (connection.element.style.display === CSS_VALUE.none) {
        continue;
      }

      if (connection.geometry) {
        bounds.push(connection.geometry.route.bounds);
      }

      for (const element of [connection.path, connection.ring, connection.caption, connection.feedback]) {
        add(element);
      }

      if (connection.blockObject.style.display !== CSS_VALUE.none && connection.blockObject.firstElementChild) {
        add(connection.blockObject.firstElementChild);
      }
    }

    return bounds;
  }

  private addElementBounds(bounds: GraphRect[], element: Element, surface: DOMRect): void {
    if (this.scene.document.defaultView?.getComputedStyle(element).visibility === CSS_VISIBILITY.hidden) {
      return;
    }

    const rect = element.getBoundingClientRect();
    if (!rect.width && !rect.height) {
      return;
    }

    const point = worldPoint({ x: rect.left - surface.left, y: rect.top - surface.top }, this.scene.viewport);
    const world = {
      left: point.x,
      top: point.y,
      width: rect.width / this.scene.viewport.scale,
      height: rect.height / this.scene.viewport.scale,
    };
    if (Object.values(world).every(Number.isFinite)) {
      bounds.push(world);
    }
  }

  /** Reads measured world bounds after the most recent render. */
  nodeBounds(id: string): GraphRect | null {
    return this.nodes.nodeBounds(id);
  }

  /** Reads a measured named endpoint without treating authored IDs as selectors. */
  portAnchor(nodeId: string, portId: string): Point | null {
    return this.nodes.portAnchor(nodeId, portId);
  }

  /** Reads the current automatic or authored link-marker position without measuring the DOM. */
  connectionPosition(id: string): Point | null {
    return this.connections.connectionPosition(id);
  }

  /** Canvas dimensions in surface pixels, cached until a size change. */
  get canvasSize(): { readonly width: number; readonly height: number } {
    return this.measuredCanvasSize ?? this.measureCanvasSize();
  }

  /** Measures current canvas dimensions and invalidates geometry when they change. */
  measureCanvasSize(): { readonly width: number; readonly height: number } {
    const size = { width: this.surface.clientWidth, height: this.surface.clientHeight };
    const previous = this.measuredCanvasSize;
    if (previous && (size.width !== previous.width || size.height !== previous.height)) {
      this.invalidateMeasurements();
    }

    this.measuredCanvasSize = size;
    return size;
  }

  /** Invalidates card geometry after an explicit container resize. */
  invalidateMeasurements(): void {
    this.wholeBounds = undefined;
    this.measuredCanvasSize = undefined;
    this.nodes.invalidateMeasurements();
  }

  /** Retires measured cards, port masks, captions and feedback after a font change. */
  invalidateTypography(): void {
    this.invalidateMeasurements();
    this.connections.invalidateTextMeasurements();
  }

  /** Releases only this renderer's owned nodes. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.nodes.disconnect();
    this.scene.dispose();
    this.nodes.clear();
    this.scene.clearMasks();
    this.connections.clear();
    this.routes.clear();
  }

  private reconcileNodes(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    this.nodes.reconcileNodes(snapshot, view);
    this.routes.capturePreviewConnections(view);
  }

  private renderPreview(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    const changed = this.nodes.movePreviewNodes(view);
    this.routes.capturePreviewConnections(view);
    // Refresh changed card bounds before projecting routes that depend on those obstacles and anchors.
    this.nodes.measurePreview(snapshot.document, changed);
    this.connections.renderPreview(snapshot, view, changed);
    if (changed.size) {
      this.wholeBounds = undefined;
    }
  }
}

function enclosingBounds(bounds: readonly GraphRect[]): GraphRect | null {
  if (!bounds.length) {
    return null;
  }

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of bounds) {
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.left + rect.width);
    bottom = Math.max(bottom, rect.top + rect.height);
  }

  return { left, top, width: right - left, height: bottom - top };
}
