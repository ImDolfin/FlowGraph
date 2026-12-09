import { ELEMENT_KIND } from "../../contracts/document.js";
import type { Point } from "../../contracts/document.js";
import type { DocumentSnapshot } from "../../editing/types.js";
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

  /** Mounts the retained layers and begins observing card and surface geometry. */
  constructor(container: HTMLElement) {
    this.scene = new GraphScene(container);
    this.surface = this.scene.surface;
    this.nodes = new GraphNodes(this.scene, () => {
      if (this.lastSnapshot && this.lastView) {
        this.render(this.lastSnapshot, this.lastView);
      }
    });
    this.routes = new GraphRoutes(
      this.nodes,
      () => this.connections.connections,
      () => this.lastSnapshot,
    );
    this.connections = new GraphConnections(this.scene, this.nodes, this.routes);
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

    // Reuse existing cards when only the viewport or transient geometry changes.
    if (this.canRenderPreview(previous, previousView, snapshot, view, marksKey)) {
      this.renderPreview(snapshot, view);
      return;
    }

    this.marksKey = marksKey;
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

  /** Reads visible bounds, optionally limiting cards/labels and including selected routes and their decorations. */
  contentBounds(nodeIds?: ReadonlySet<string>, connectionIds?: ReadonlySet<string>): readonly GraphRect[] {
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

  /** Invalidates card geometry after an explicit container resize. */
  invalidateMeasurements(): void {
    this.nodes.invalidateMeasurements();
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
  }
}
