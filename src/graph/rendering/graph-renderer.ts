import {
  ARIA_ATTRIBUTE,
  ARIA_ROLE,
  CSS_VALUE,
  CSS_VISIBILITY,
  DOM_EVENT,
  HTML_TAG,
  TAB_INDEX,
} from "../../ui/runtime-values.js";
import {
  ELEMENT_KIND,
  type ConnectionDocument,
  type EditorDocument,
  type NodeDocument,
  type Point,
} from "../../contracts/document.js";
import { PORT_DIRECTION } from "../../contracts/schema.js";
import type { DocumentSnapshot } from "../../editing/types.js";
import { getNodeRules } from "../../editing/permissions.js";
import {
  GRAPH_CAPTION_MAX_WIDTH,
  connectionPreviewEnd,
  intersects,
  nodePosition,
  worldPoint,
  type GraphRect,
} from "../geometry.js";
import {
  ROUTE_OBSTACLE_CLEARANCE,
  routeConnection,
  translateRoutedConnection,
  type RouteObstacle,
  type RoutedConnection,
} from "../routing.js";
import { connectionCaption, feedbackFor, fitGraphText, selected, indexFeedback } from "../presentation.js";
import { GRAPH_CONNECTION_STYLE, INITIAL_GRAPH_VIEWPORT, type GraphConnectionStyle, type GraphViewport } from "../types.js";
import { BlockSlots } from "./block-slots.js";
import { orderChildren, setText } from "./dom.js";
import { NodeCard } from "./node-card.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES, GRAPH_DOM_SELECTORS } from "../dom-hooks.js";
import { GRAPH_CSS } from "./styles.js";
import type { GraphRenderView, RenderPort } from "./types.js";
import { getDocumentIndex, getSchemaIndex } from "../../core/indexes.js";
import { SVG_NAMESPACE, randomDomIdSuffix } from "../../ui/dom.js";

const SVG_ELEMENT = {
  group: "g",
  svg: "svg",
  definitions: "defs",
  mask: "mask",
  filter: "filter",
  gaussianBlur: "feGaussianBlur",
  rect: "rect",
  path: "path",
  circle: "circle",
  text: "text",
  title: "title",
  foreignObject: "foreignObject",
} as const;
const SVG_ATTRIBUTE = {
  mask: "mask",
  maskUnits: "maskUnits",
  maskType: "mask-type",
  filterUnits: "filterUnits",
  x: "x",
  y: "y",
  width: "width",
  height: "height",
  filterColorSpace: "color-interpolation-filters",
  blurDeviation: "stdDeviation",
  fill: "fill",
  radius: "r",
  cornerRadius: "rx",
  filter: "filter",
  transform: "transform",
  tabIndex: "tabindex",
  pathData: "d",
  centerX: "cx",
  centerY: "cy",
  textAnchor: "text-anchor",
} as const;
const LABEL_MASK_ID_PREFIX = "fg-port-labels-";
const LABEL_MASK_FEATHER_SUFFIX = "-feather";
const SVG_MASK_UNITS = "userSpaceOnUse";
const SVG_MASK_TYPE = "luminance";
const SVG_FILTER_UNITS = "objectBoundingBox";
const SVG_FILTER_COLOR_SPACE = "sRGB";
const SVG_MASK_BACKGROUND = "white";
const SVG_TEXT_ALIGNMENT = "middle";
const PORT_LABEL_BOUNDS_SELECTOR = `.${GRAPH_DOM_CLASSES.portLabel},${GRAPH_DOM_SELECTORS.portLabelText}`;
const PORT_LABEL_MASK = {
  filterOrigin: "-25%",
  filterSize: "150%",
  blurDeviation: "0.8",
  plateFill: "#333",
  plateCornerRadius: "3",
} as const;
const CONNECTION_MARKER_RADIUS = { plain: 8, withBlocks: 8.5 } as const;
const CONNECTION_MARKER_BLOCK_ICON = "M -3.8 -2.7 H 3.8 V -1.1 H -3.8 Z M -2.6 1.1 H 2.6 V 2.7 H -2.6 Z";
const CONNECTION_TEXT_OFFSET = 10;
const CONNECTION_BLOCK_PANEL = { width: 220, height: 195, markerGap: 20, cardGap: 12 } as const;
const PENDING_CONNECTION_STATE = { invalid: "invalid", valid: "valid", neutral: "neutral" } as const;
const PENDING_CONNECTION_RING_RADIUS = "5";
const PENDING_CONNECTION_TEXT_OFFSET = { x: 12, y: 4 } as const;
const MEASUREMENT_TOLERANCE = 0.001;
const TEXT_WIDTH_ROUNDING_FACTOR = 100;

interface TextLayout {
  readonly value: string;
  readonly width: number;
}

/** Cached world-space route and the exact endpoint identities/coordinates that produced it. */
interface RouteGeometry {
  readonly start: Point;
  readonly end: Point;
  readonly sourceId: string;
  readonly targetId?: string;
  readonly style: GraphConnectionStyle;
  readonly waypoint?: Point;
  readonly route: RoutedConnection;
}

/** One frame's first and final card bounds, including card insertion and removal. */
interface ObstacleChange {
  readonly before?: GraphRect;
  readonly after?: GraphRect;
}

interface ConnectionElements {
  readonly element: SVGGElement;
  readonly hitGroup: SVGGElement;
  readonly hit: SVGPathElement;
  readonly markerHit: SVGCircleElement;
  readonly path: SVGPathElement;
  readonly ring: SVGCircleElement;
  readonly markerIcon: SVGPathElement;
  readonly title: SVGTitleElement;
  readonly caption: SVGTextElement;
  readonly feedback: SVGTextElement;
  readonly blockObject: SVGForeignObjectElement;
  readonly slots: BlockSlots;
  captionLayout?: TextLayout;
  feedbackLayout?: TextLayout;
  geometry?: RouteGeometry;
}

/** Instance-owned graph DOM projection; edits and gestures remain controller-owned. */
export class GraphRenderer {
  readonly surface: HTMLElement;
  private readonly document: Document;
  private readonly style: HTMLStyleElement;
  private readonly viewportElement: HTMLElement;
  private readonly nodesElement: HTMLElement;
  private readonly svgElement: SVGSVGElement;
  private readonly routesElement: SVGGElement;
  private readonly hitSvgElement: SVGSVGElement;
  private readonly markerHitsElement: SVGGElement;
  private readonly definitions: SVGDefsElement;
  private readonly labelMask: SVGMaskElement;
  private readonly labelMaskBackground: SVGRectElement;
  private readonly labelMaskFeather: SVGFilterElement;
  private readonly labelMasks = new Map<string, SVGGElement>();
  private readonly empty: HTMLElement;
  private readonly documentFeedback: HTMLElement;
  private readonly pending: SVGGElement;
  private readonly pendingPath: SVGPathElement;
  private readonly pendingRing: SVGCircleElement;
  private readonly pendingLabel: SVGTextElement;
  private readonly nodes = new Map<string, NodeCard>();
  private readonly expandedPorts = new Set<string>();
  private readonly connections = new Map<string, ConnectionElements>();
  private readonly bounds = new Map<string, GraphRect>();
  private readonly anchors = new Map<string, Map<string, Point>>();
  private readonly obstacleChanges = new Map<string, ObstacleChange>();
  private readonly routeReservations = new Map<string, RoutedConnection>();
  private readonly movingReservations = new Map<string, RoutedConnection>();
  private routingOrderSource: readonly ConnectionDocument[] | undefined;
  private routingOrder: readonly ConnectionDocument[] = [];
  private previewBaseline: ReadonlyMap<string, RouteGeometry | undefined> | undefined;
  private previewDocument: EditorDocument | undefined;
  private restoredPreviewRoutes = false;
  private geometryRevision = 0;
  private obstacleRevision = -1;
  private obstacles: readonly RouteObstacle[] = [];
  private pendingGeometry: RouteGeometry | undefined;
  private viewport: GraphViewport = { ...INITIAL_GRAPH_VIEWPORT };
  private viewportTransform = "";
  private maskViewportKey = "";
  private maskWidth = 0;
  private maskHeight = 0;
  private maskSizeDirty = true;
  private disposed = false;
  private lastSnapshot: DocumentSnapshot | null = null;
  private lastView: GraphRenderView | null = null;
  private marksKey = "";
  private readonly basePositions = new Map<string, Point>();
  private readonly currentPositions = new Map<string, Point>();
  private previewIds = new Set<string>();
  private previewConnections = new Map<string, Point>();
  private connectionStyle: GraphConnectionStyle = GRAPH_CONNECTION_STYLE.curved;
  private readonly measureKeys = new Map<string, string>();
  private readonly dirtyMeasurements = new Set<string>();
  private observer: ResizeObserver | null = null;
  private feedbackAnnotations: GraphRenderView["annotations"];
  private feedbackDiagnostics: GraphRenderView["diagnostics"];
  private feedback = indexFeedback();

  constructor(private readonly container: HTMLElement) {
    this.document = container.ownerDocument;
    this.container.classList.add(GRAPH_DOM_CLASSES.host);
    this.style = this.document.createElement(HTML_TAG.style);
    this.style.textContent = GRAPH_CSS;
    this.surface = this.document.createElement(HTML_TAG.div);
    this.surface.className = GRAPH_DOM_CLASSES.surface;
    this.surface.dataset.graphSurface = "";
    this.surface.tabIndex = TAB_INDEX.inOrder;
    this.surface.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.region);
    this.surface.setAttribute(ARIA_ATTRIBUTE.label, "Graph canvas");
    this.viewportElement = this.document.createElement(HTML_TAG.div);
    this.viewportElement.className = GRAPH_DOM_CLASSES.viewport;
    this.viewportElement.dataset.graphViewport = "";
    this.nodesElement = this.document.createElement(HTML_TAG.div);
    this.nodesElement.className = GRAPH_DOM_CLASSES.nodes;

    const layers = this.createConnectionLayers();
    this.svgElement = layers.svgElement;
    this.hitSvgElement = layers.hitSvgElement;
    this.markerHitsElement = layers.markerHitsElement;
    this.definitions = layers.definitions;
    const masks = this.createLabelMask();
    this.labelMask = masks.labelMask;
    this.labelMaskFeather = masks.labelMaskFeather;
    this.labelMaskBackground = masks.labelMaskBackground;
    this.routesElement = this.svg(SVG_ELEMENT.group);
    // Composite the label mask once; repeating its filtered plates per edge makes drag painting costly.
    this.routesElement.setAttribute(SVG_ATTRIBUTE.mask, `url(#${this.labelMask.id})`);
    this.svgElement.append(this.routesElement);

    const info = this.createInfoElements();
    this.empty = info.empty;
    this.documentFeedback = info.documentFeedback;
    const preview = this.createPendingElements();
    this.pending = preview.pending;
    this.pendingPath = preview.pendingPath;
    this.pendingRing = preview.pendingRing;
    this.pendingLabel = preview.pendingLabel;
    // Wide route hit areas stay behind cards; visible routes reach the exposed port edges above them.
    this.viewportElement.append(this.hitSvgElement, this.nodesElement, this.svgElement);
    this.surface.append(this.viewportElement, this.empty, this.documentFeedback);
    this.container.append(this.style, this.surface);
    this.observeSizes();
  }

  private createConnectionLayers() {
    const svgElement = this.svg(SVG_ELEMENT.svg);
    svgElement.classList.add(GRAPH_DOM_CLASSES.connections);
    svgElement.dataset.graphConnections = "";

    const hitSvgElement = this.svg(SVG_ELEMENT.svg);
    hitSvgElement.classList.add(GRAPH_DOM_CLASSES.connections, GRAPH_DOM_CLASSES.connectionHits);
    hitSvgElement.setAttribute(ARIA_ATTRIBUTE.hidden, "true");
    const markerHitsElement = this.svg(SVG_ELEMENT.group);
    markerHitsElement.classList.add(GRAPH_DOM_CLASSES.connectionMarkerHits);
    hitSvgElement.append(markerHitsElement);
    const definitions = this.svg(SVG_ELEMENT.definitions);
    return { svgElement, hitSvgElement, markerHitsElement, definitions };
  }

  private createLabelMask() {
    const labelMask = this.svg(SVG_ELEMENT.mask);
    labelMask.id = `${LABEL_MASK_ID_PREFIX}${randomDomIdSuffix()}`;
    labelMask.setAttribute(SVG_ATTRIBUTE.maskUnits, SVG_MASK_UNITS);
    labelMask.setAttribute(SVG_ATTRIBUTE.maskType, SVG_MASK_TYPE);

    const labelMaskFeather = this.svg(SVG_ELEMENT.filter);
    labelMaskFeather.id = `${labelMask.id}${LABEL_MASK_FEATHER_SUFFIX}`;
    labelMaskFeather.setAttribute(SVG_ATTRIBUTE.filterUnits, SVG_FILTER_UNITS);
    labelMaskFeather.setAttribute(SVG_ATTRIBUTE.x, PORT_LABEL_MASK.filterOrigin);
    labelMaskFeather.setAttribute(SVG_ATTRIBUTE.y, PORT_LABEL_MASK.filterOrigin);
    labelMaskFeather.setAttribute(SVG_ATTRIBUTE.width, PORT_LABEL_MASK.filterSize);
    labelMaskFeather.setAttribute(SVG_ATTRIBUTE.height, PORT_LABEL_MASK.filterSize);
    labelMaskFeather.setAttribute(SVG_ATTRIBUTE.filterColorSpace, SVG_FILTER_COLOR_SPACE);
    const feather = this.svg(SVG_ELEMENT.gaussianBlur);
    feather.setAttribute(SVG_ATTRIBUTE.blurDeviation, PORT_LABEL_MASK.blurDeviation);
    labelMaskFeather.append(feather);

    const labelMaskBackground = this.svg(SVG_ELEMENT.rect);
    labelMaskBackground.setAttribute(SVG_ATTRIBUTE.fill, SVG_MASK_BACKGROUND);
    labelMask.append(labelMaskBackground);
    this.definitions.append(labelMaskFeather, labelMask);
    this.svgElement.append(this.definitions);

    return { labelMask, labelMaskFeather, labelMaskBackground };
  }

  private createInfoElements() {
    const empty = this.document.createElement(HTML_TAG.div);
    empty.className = GRAPH_DOM_CLASSES.empty;
    empty.textContent = "No nodes. Add a node to begin.";
    const documentFeedback = this.document.createElement(HTML_TAG.div);
    documentFeedback.className = GRAPH_DOM_CLASSES.documentFeedback;
    return { empty, documentFeedback };
  }

  private createPendingElements() {
    const pending = this.svg(SVG_ELEMENT.group);
    pending.classList.add(GRAPH_DOM_CLASSES.pendingConnection);
    pending.dataset.graphPending = "";
    const pendingPath = this.svg(SVG_ELEMENT.path);
    pendingPath.dataset.pendingConnection = "";
    const pendingRing = this.svg(SVG_ELEMENT.circle);
    pendingRing.setAttribute(SVG_ATTRIBUTE.radius, PENDING_CONNECTION_RING_RADIUS);
    const pendingLabel = this.svg(SVG_ELEMENT.text);

    pending.append(pendingPath, pendingRing, pendingLabel);
    pending.style.display = CSS_VALUE.none;
    this.routesElement.append(pending);
    return { pending, pendingPath, pendingRing, pendingLabel };
  }

  private observeSizes(): void {
    const window = this.document.defaultView;
    if (window?.ResizeObserver) {
      this.observer = new window.ResizeObserver((entries) => {
        if (this.disposed) {
          return;
        }

        let surfaceChanged = false;
        for (const entry of entries) {
          if (entry.target === this.surface) {
            this.maskSizeDirty = true;
            surfaceChanged = true;
            continue;
          }

          const id = entry.target.getAttribute(GRAPH_DOM_ATTRIBUTES.nodeId);
          if (id !== null) {
            this.dirtyMeasurements.add(id);
          }
        }

        if (this.lastSnapshot && this.lastView && (surfaceChanged || this.dirtyMeasurements.size)) {
          this.render(this.lastSnapshot, this.lastView);
        }
      });
      this.observer.observe(this.surface);
    }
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

    if (this.canRenderPreview(previous, previousView, snapshot, view, marksKey)) {
      this.renderPreview(snapshot, view);
      return;
    }

    this.marksKey = marksKey;
    this.reconcileNodes(snapshot, view);
    this.reconcileConnections(snapshot, view);
    this.renderPending(view);
    this.empty.hidden = document.nodes.length > 0;
    this.updateDocumentFeedback(view);
  }

  private prepareFrame(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    if (!this.observer) {
      this.maskSizeDirty = true;
    }

    if (![view.viewport.x, view.viewport.y, view.viewport.scale].every(Number.isFinite) || view.viewport.scale <= 0) {
      throw new TypeError("Graph viewport must contain finite coordinates and a positive scale.");
    }

    this.obstacleChanges.clear();
    this.movingReservations.clear();
    this.trackPreviewState(snapshot, view);
    const connectionStyle = view.connectionStyle ?? GRAPH_CONNECTION_STYLE.curved;
    if (connectionStyle !== this.connectionStyle) {
      this.connectionStyle = connectionStyle;
      this.routeReservations.clear();
    }

    this.viewport = { ...view.viewport };
    const transform = `translate(${this.viewport.x}px, ${this.viewport.y}px) scale(${this.viewport.scale})`;
    if (transform !== this.viewportTransform) {
      this.viewportElement.style.transform = transform;
      this.viewportTransform = transform;
    }

    this.updateLabelMaskViewport();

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

  private pruneNodes(document: EditorDocument): void {
    const nodeIds = new Set(document.nodes.map((node) => node.id));
    for (const [id, card] of this.nodes) {
      if (!nodeIds.has(id)) {
        this.observer?.unobserve(card.element);
        card.element.remove();
        this.nodes.delete(id);
        this.setNodeBounds(id, undefined);
        this.anchors.delete(id);
        this.basePositions.delete(id);
        this.currentPositions.delete(id);
        this.measureKeys.delete(id);
        this.dirtyMeasurements.delete(id);
        this.labelMasks.get(id)?.remove();
        this.labelMasks.delete(id);
      }
    }
  }

  private updateNode(node: NodeDocument, index: number, snapshot: DocumentSnapshot, view: GraphRenderView): void {
    const { document, schema } = snapshot;
    let card = this.nodes.get(node.id);
    if (!card) {
      card = new NodeCard(
        this.document,
        node.id,
        () => this.cardLayoutChanged(node.id),
        this.expandedPorts.has(node.id),
        () => this.updateLabelMask(node.id),
      );
      this.nodes.set(node.id, card);
      this.nodesElement.append(card.element);
      this.observer?.observe(card.element);
    }

    const rules = getNodeRules(schema, document, node.id);
    const ports = this.renderPorts(document, node.id, rules?.ports ?? []);
    const base = nodePosition(document, index),
      position = view.positions?.get(node.id) ?? base;
    this.basePositions.set(node.id, base);
    this.moveNode(node.id, position);
    card.update(node, schema, snapshot.selection, position, ports, rules?.blockSlots ?? [], view);

    if (this.measureKeys.get(node.id) !== card.measureKey) {
      this.dirtyMeasurements.add(node.id);
    }

    this.measureKeys.set(node.id, card.measureKey);
  }

  private reconcileNodes(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    const document = snapshot.document;
    this.pruneNodes(document);
    document.nodes.forEach((node, index) => this.updateNode(node, index, snapshot, view));
    orderChildren(
      this.nodesElement,
      document.nodes.map((node) => this.nodes.get(node.id)!.element),
    );

    this.measureNodes(document, this.dirtyMeasurements);
    this.dirtyMeasurements.clear();
    const surface = this.surface.getBoundingClientRect();
    for (const id of this.nodes.keys()) {
      this.updateLabelMask(id, surface);
    }

    this.previewIds = new Set(view.positions?.keys());
    this.previewConnections = new Map(view.connectionPositions);
  }

  private reconcileConnections(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    const document = snapshot.document;
    const connectionIds = new Set(document.connections.map((connection) => connection.id));
    for (const [id, element] of this.connections) {
      if (!connectionIds.has(id)) {
        element.element.remove();
        element.hitGroup.remove();
        element.markerHit.remove();
        this.connections.delete(id);
        this.routeReservations.delete(id);
      }
    }

    for (const connection of this.orderedConnections(document)) {
      this.updateConnection(connection, snapshot, view);
    }

    this.restoredPreviewRoutes = false;

    orderChildren(this.routesElement, [
      ...document.connections.map((connection) => this.connections.get(connection.id)!.element),
      this.pending,
    ]);
    // Visible markers take priority over every wide wire target; cards and their labels remain above both.
    orderChildren(this.hitSvgElement, [
      ...document.connections.map((connection) => this.connections.get(connection.id)!.hitGroup),
      this.markerHitsElement,
    ]);
    orderChildren(
      this.markerHitsElement,
      document.connections.map((connection) => this.connections.get(connection.id)!.markerHit),
    );
  }

  private updateDocumentFeedback(view: GraphRenderView): void {
    const feedback = feedbackFor({ kind: ELEMENT_KIND.document }, view.annotations, view.diagnostics, view.feedback);
    this.documentFeedback.setAttribute(GRAPH_DOM_ATTRIBUTES.tone, feedback.tone);
    this.documentFeedback.hidden = feedback.labels.length === 0;
    setText(this.documentFeedback, feedback.labels.join(" · "));
  }

  /** Reads measured world bounds after the most recent render. */
  nodeBounds(id: string): GraphRect | null {
    return this.bounds.has(id) ? { ...this.bounds.get(id)! } : null;
  }

  /** Reads a measured named endpoint without treating authored IDs as selectors. */
  portAnchor(nodeId: string, portId: string): Point | null {
    const value = this.anchors.get(nodeId)?.get(portId);
    return value ? { ...value } : null;
  }

  /** Reads the current automatic or authored link-marker position without measuring the DOM. */
  connectionPosition(id: string): Point | null {
    const point = this.connections.get(id)?.geometry?.route.midpoint;
    return point ? { ...point } : null;
  }

  /** Reads visible bounds, optionally limiting cards/labels and including selected routes and their decorations. */
  contentBounds(nodeIds?: ReadonlySet<string>, connectionIds?: ReadonlySet<string>): readonly GraphRect[] {
    const bounds = [...this.bounds].filter(([id]) => !nodeIds || nodeIds.has(id)).map(([, rect]) => ({ ...rect }));
    const surface = this.surface.getBoundingClientRect();
    const add = (element: Element) => this.addElementBounds(bounds, element, surface);
    for (const [id, card] of this.nodes) {
      if (!nodeIds || nodeIds.has(id)) {
        for (const label of card.element.querySelectorAll(PORT_LABEL_BOUNDS_SELECTOR)) {
          add(label);
        }
      }
    }

    if (nodeIds && !connectionIds?.size) {
      return bounds;
    }

    for (const [id, connection] of this.connections) {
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

      if (connection.blockObject.style.display !== "none" && connection.blockObject.firstElementChild) {
        add(connection.blockObject.firstElementChild);
      }
    }

    return bounds;
  }

  private addElementBounds(bounds: GraphRect[], element: Element, surface: DOMRect): void {
    if (this.document.defaultView?.getComputedStyle(element).visibility === "hidden") {
      return;
    }

    const rect = element.getBoundingClientRect();
    if (!rect.width && !rect.height) {
      return;
    }

    const point = worldPoint({ x: rect.left - surface.left, y: rect.top - surface.top }, this.viewport);
    const world = {
      left: point.x,
      top: point.y,
      width: rect.width / this.viewport.scale,
      height: rect.height / this.viewport.scale,
    };
    if (Object.values(world).every(Number.isFinite)) {
      bounds.push(world);
    }
  }

  /** Releases only this renderer's owned nodes. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.observer?.disconnect();
    this.observer = null;
    this.surface.remove();
    this.style.remove();
    this.container.classList.remove(GRAPH_DOM_CLASSES.host);

    this.nodes.clear();
    this.expandedPorts.clear();
    this.labelMasks.clear();
    this.connections.clear();
    this.bounds.clear();
    this.anchors.clear();
    this.obstacleChanges.clear();
    this.obstacles = [];
    this.pendingGeometry = undefined;
    this.routeReservations.clear();
    this.previewBaseline = undefined;
    this.previewDocument = undefined;
    this.movingReservations.clear();
    this.previewConnections.clear();
    this.routingOrder = [];
    this.routingOrderSource = undefined;
  }

  /** Invalidates card geometry after an explicit container resize. */
  invalidateMeasurements(): void {
    this.maskSizeDirty = true;
    for (const id of this.nodes.keys()) {
      this.dirtyMeasurements.add(id);
    }
  }

  private cardLayoutChanged(id: string): void {
    if (this.disposed) {
      return;
    }

    if (this.nodes.get(id)?.portsExpanded) {
      this.expandedPorts.add(id);
    } else {
      this.expandedPorts.delete(id);
    }

    this.dirtyMeasurements.add(id);
    if (this.lastSnapshot && this.lastView) {
      this.render(this.lastSnapshot, this.lastView);
    }
  }

  private updateLabelMaskViewport(): void {
    if (this.maskSizeDirty) {
      this.maskWidth = this.surface.clientWidth;
      this.maskHeight = this.surface.clientHeight;
      this.maskSizeDirty = false;
    }

    const x = -this.viewport.x / this.viewport.scale,
      y = -this.viewport.y / this.viewport.scale;
    const width = this.maskWidth / this.viewport.scale,
      height = this.maskHeight / this.viewport.scale;
    const key = `${x},${y},${width},${height}`;
    if (key === this.maskViewportKey) {
      return;
    }

    this.maskViewportKey = key;
    for (const element of [this.labelMask, this.labelMaskBackground]) {
      element.setAttribute(SVG_ATTRIBUTE.x, String(x));
      element.setAttribute(SVG_ATTRIBUTE.y, String(y));
      element.setAttribute(SVG_ATTRIBUTE.width, String(width));
      element.setAttribute(SVG_ATTRIBUTE.height, String(height));
    }
  }

  /** Softens foreground routes beneath label plates; cached local groups move with their cards. */
  private updateLabelMask(id: string, surface = this.surface.getBoundingClientRect()): void {
    const card = this.nodes.get(id),
      position = this.currentPositions.get(id);
    if (this.disposed || !card || !position) {
      return;
    }

    let group = this.labelMasks.get(id);
    if (!group) {
      group = this.svg(SVG_ELEMENT.group);
      this.labelMasks.set(id, group);
      this.labelMask.append(group);
    }

    group.setAttribute(SVG_ATTRIBUTE.transform, `translate(${position.x} ${position.y})`);

    let count = 0;
    for (const label of card.element.querySelectorAll<HTMLElement>(GRAPH_DOM_SELECTORS.portLabelText)) {
      const style = this.document.defaultView?.getComputedStyle(label);
      if (style?.display === CSS_VALUE.none || style?.visibility === CSS_VISIBILITY.hidden) {
        continue;
      }

      const rect = label.getBoundingClientRect();
      if (!rect.width || !rect.height) {
        continue;
      }

      const point = worldPoint({ x: rect.left - surface.left, y: rect.top - surface.top }, this.viewport);
      let plate = group.children[count++] as SVGRectElement | undefined;
      if (!plate) {
        plate = this.svg(SVG_ELEMENT.rect);
        plate.setAttribute(SVG_ATTRIBUTE.fill, PORT_LABEL_MASK.plateFill);
        plate.setAttribute(SVG_ATTRIBUTE.cornerRadius, PORT_LABEL_MASK.plateCornerRadius);
        plate.setAttribute(SVG_ATTRIBUTE.filter, `url(#${this.labelMaskFeather.id})`);
        group.append(plate);
      }

      plate.setAttribute(SVG_ATTRIBUTE.x, String(point.x - position.x));
      plate.setAttribute(SVG_ATTRIBUTE.y, String(point.y - position.y));
      plate.setAttribute(SVG_ATTRIBUTE.width, String(rect.width / this.viewport.scale));
      plate.setAttribute(SVG_ATTRIBUTE.height, String(rect.height / this.viewport.scale));
    }

    while (group.children.length > count) {
      group.lastElementChild!.remove();
    }
  }

  private moveNode(id: string, position: Point): boolean {
    const previous = this.currentPositions.get(id);
    if (previous?.x === position.x && previous.y === position.y) {
      return false;
    }

    this.currentPositions.set(id, { ...position });
    const card = this.nodes.get(id);
    if (card) {
      card.element.style.transform = `translate(${position.x}px, ${position.y}px)`;
    }

    this.labelMasks.get(id)?.setAttribute(SVG_ATTRIBUTE.transform, `translate(${position.x} ${position.y})`);
    if (previous) {
      const dx = position.x - previous.x,
        dy = position.y - previous.y;
      const bounds = this.bounds.get(id);
      if (bounds) {
        this.setNodeBounds(id, { ...bounds, left: bounds.left + dx, top: bounds.top + dy });
      }

      const anchors = this.anchors.get(id);
      if (anchors) {
        for (const [key, anchor] of anchors) {
          anchors.set(key, { x: anchor.x + dx, y: anchor.y + dy });
        }
      }
    }

    return true;
  }

  private renderPreview(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    const changed = new Set<string>();
    for (const id of new Set([...this.previewIds, ...(view.positions?.keys() ?? [])])) {
      const position = view.positions?.get(id) ?? this.basePositions.get(id);
      if (position && this.moveNode(id, position)) {
        changed.add(id);
      }
    }

    this.previewIds = new Set(view.positions?.keys());
    this.previewConnections = new Map(view.connectionPositions);
    for (const id of this.dirtyMeasurements) {
      changed.add(id);
    }

    this.measureNodes(snapshot.document, this.dirtyMeasurements);
    if (this.dirtyMeasurements.size) {
      const surface = this.surface.getBoundingClientRect();
      for (const id of this.dirtyMeasurements) {
        this.updateLabelMask(id, surface);
      }
    }

    this.dirtyMeasurements.clear();

    for (const connection of this.orderedConnections(snapshot.document)) {
      const cached = this.connections.get(connection.id)?.geometry;
      const waypoint = view.connectionPositions?.get(connection.id) ?? connection.position ?? undefined;
      if (
        this.restoredPreviewRoutes ||
        changed.has(connection.source.nodeId) ||
        changed.has(connection.target.nodeId) ||
        (cached && (this.routeAffected(cached) || !sameOptionalPoint(cached.waypoint, waypoint)))
      ) {
        this.updateConnection(connection, snapshot, view, true);
      }
    }

    this.restoredPreviewRoutes = false;
    this.renderPendingSource(view);
    this.renderPending(view);
  }

  private renderPendingSource(view: GraphRenderView): void {
    const source = view.pendingConnection?.source;
    const priorSource = this.pending.dataset.sourceNode;
    if (priorSource) {
      const card = this.nodes.get(priorSource);
      for (const port of card?.element.querySelectorAll<HTMLElement>(GRAPH_DOM_SELECTORS.pendingSource) ?? []) {
        port.classList.remove(GRAPH_DOM_CLASSES.pendingSource);
      }
    }

    this.pending.dataset.sourceNode = source?.nodeId ?? "";
    if (source) {
      const card = this.nodes.get(source.nodeId);
      for (const port of card?.element.querySelectorAll<HTMLElement>(GRAPH_DOM_SELECTORS.port) ?? []) {
        port.classList.toggle(
          GRAPH_DOM_CLASSES.pendingSource,
          port.getAttribute(GRAPH_DOM_ATTRIBUTES.portId) === source.portId,
        );
      }
    }
  }

  private renderPorts(document: EditorDocument, nodeId: string, declared: readonly RenderPort[]): RenderPort[] {
    const ports = new Map(declared.map((port) => [port.id, port]));
    for (const connection of getDocumentIndex(this.lastSnapshot!.schema, document).incident(nodeId)) {
      for (const [endpoint, direction] of [
        [connection.source, PORT_DIRECTION.output],
        [connection.target, PORT_DIRECTION.input],
      ] as const) {
        if (endpoint.nodeId === nodeId && !ports.has(endpoint.portId)) {
          ports.set(endpoint.portId, { id: endpoint.portId, label: endpoint.portId, direction, unsupported: true });
        }
      }
    }

    return [...ports.values()];
  }

  private measureNodes(document: EditorDocument, dirty: ReadonlySet<string>): void {
    if (!dirty.size) {
      return;
    }

    const surface = this.surface.getBoundingClientRect();
    for (const node of document.nodes) {
      if (!dirty.has(node.id)) {
        continue;
      }

      const card = this.nodes.get(node.id)!;
      const rect = card.element.getBoundingClientRect();
      const point = worldPoint({ x: rect.left - surface.left, y: rect.top - surface.top }, this.viewport);
      this.setNodeBounds(node.id, {
        left: point.x,
        top: point.y,
        width: rect.width / this.viewport.scale,
        height: rect.height / this.viewport.scale,
      });
      const anchors = new Map<string, Point>();
      const rules = cardPorts(card);
      for (const port of rules) {
        const portRect = port.getBoundingClientRect();
        const x =
          port.getAttribute(GRAPH_DOM_ATTRIBUTES.portDirection) === PORT_DIRECTION.output ? portRect.right : portRect.left;
        anchors.set(
          port.getAttribute(GRAPH_DOM_ATTRIBUTES.portId)!,
          worldPoint({ x: x - surface.left, y: portRect.top + portRect.height / 2 - surface.top }, this.viewport),
        );
      }

      this.anchors.set(node.id, anchors);
    }
  }

  /** Records actual geometry changes while ignoring measurement rounding noise. */
  private setNodeBounds(id: string, next: GraphRect | undefined): void {
    const previous = this.bounds.get(id);
    if ((previous && next && nearlyEqualRect(previous, next)) || (!previous && !next)) {
      return;
    }

    const before = this.obstacleChanges.get(id)?.before ?? previous;
    this.obstacleChanges.set(id, { before, after: next });
    if (next) {
      this.bounds.set(id, next);
    } else {
      this.bounds.delete(id);
    }

    this.geometryRevision++;
  }

  /** Reuses one measured obstacle snapshot for every route in the current geometry revision. */
  private routingObstacles(): readonly RouteObstacle[] {
    if (this.obstacleRevision !== this.geometryRevision) {
      this.obstacles = [...this.bounds].map(([id, bounds]) => ({ id, ...bounds }));
      this.obstacleRevision = this.geometryRevision;
    }

    return this.obstacles;
  }

  /** Invalidates endpoint routes and routes near either position of a changed unrelated card. */
  private routeAffected(geometry: RouteGeometry): boolean {
    if (geometry.style !== this.connectionStyle) {
      return true;
    }

    for (const [id, change] of this.obstacleChanges) {
      if (id === geometry.sourceId || id === geometry.targetId) {
        return true;
      }

      for (const bounds of [change.before, change.after]) {
        if (
          bounds &&
          intersects(geometry.route.bounds, {
            left: bounds.left - ROUTE_OBSTACLE_CLEARANCE,
            top: bounds.top - ROUTE_OBSTACLE_CLEARANCE,
            width: bounds.width + 2 * ROUTE_OBSTACLE_CLEARANCE,
            height: bounds.height + 2 * ROUTE_OBSTACLE_CLEARANCE,
          })
        ) {
          return true;
        }
      }
    }

    return false;
  }

  /** Plans reservations in stable authored-identity order, independently of document array ordering. */
  private orderedConnections(document: EditorDocument): readonly ConnectionDocument[] {
    if (this.routingOrderSource !== document.connections) {
      this.routingOrderSource = document.connections;
      this.routingOrder = [...document.connections].sort((left, right) =>
        left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
      );
    }

    return this.routingOrder;
  }

  /** Restores all pre-drag lanes on cancellation while retaining the final preview on commit. */
  private trackPreviewState(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    if (view.positions?.size || view.connectionPositions?.size) {
      if (!this.previewBaseline) {
        this.previewBaseline = new Map([...this.connections].map(([id, elements]) => [id, elements.geometry]));
        this.previewDocument = this.lastSnapshot?.document ?? snapshot.document;
      }

      return;
    }

    if (!this.previewBaseline) {
      return;
    }

    const authoredPositions = new Map(
      snapshot.document.nodes.map((node, index) => [node.id, nodePosition(snapshot.document, index)]),
    );
    const connections = getDocumentIndex(snapshot.schema, snapshot.document);
    const committed =
      snapshot.document !== this.previewDocument &&
      [...this.previewIds].every((id) => {
        const authored = authoredPositions.get(id),
          preview = this.currentPositions.get(id);
        return authored !== undefined && preview !== undefined && nearlyEqualPoint(authored, preview);
      }) &&
      [...this.previewConnections].every(([id, preview]) =>
        sameOptionalPoint(connections.connection(id)?.position ?? undefined, preview),
      );

    if (!committed) {
      this.routeReservations.clear();
      for (const [id, elements] of this.connections) {
        elements.geometry = this.previewBaseline.get(id);
        if (elements.geometry && !elements.geometry.route.obstructed) {
          this.routeReservations.set(id, elements.geometry.route);
        }
      }

      this.restoredPreviewRoutes = true;
    }

    this.previewBaseline = undefined;
    this.previewDocument = undefined;
  }

  /** Transports common endpoint motion and excludes other stale reservations until their routes adapt. */
  private occupiedRoutes(laneKey?: string): readonly RoutedConnection[] {
    const snapshot = this.lastSnapshot;
    if (!snapshot) {
      return [];
    }

    const index = getDocumentIndex(snapshot.schema, snapshot.document);
    const occupied: RoutedConnection[] = [];
    for (const [id, route] of this.routeReservations) {
      if (id === laneKey) {
        continue;
      }

      const connection = index.connection(id),
        geometry = this.connections.get(id)?.geometry;
      if (!connection || !geometry) {
        continue;
      }

      const start = this.anchors.get(connection.source.nodeId)?.get(connection.source.portId);
      const end = this.anchors.get(connection.target.nodeId)?.get(connection.target.portId);
      if (start && end && nearlyEqualPoint(geometry.start, start) && nearlyEqualPoint(geometry.end, end)) {
        occupied.push(route);
      } else if (start && end) {
        const delta = { x: start.x - geometry.start.x, y: start.y - geometry.start.y };
        const endDelta = { x: end.x - geometry.end.x, y: end.y - geometry.end.y };
        if (!geometry.waypoint && nearlyEqualPoint(delta, endDelta)) {
          let translated = this.movingReservations.get(id);
          if (!translated) {
            translated = translateRoutedConnection(route, delta);
            this.movingReservations.set(id, translated);
          }

          occupied.push(translated);
        }
      }
    }

    return occupied;
  }

  /** Reuses unaffected route geometry without DOM measurements or another routing search. */
  private routeGeometry(
    previous: RouteGeometry | undefined,
    start: Point,
    end: Point,
    sourceId: string,
    targetId?: string,
    laneKey?: string,
    waypoint?: Point,
  ): RouteGeometry {
    if (
      previous &&
      previous.sourceId === sourceId &&
      previous.targetId === targetId &&
      previous.style === this.connectionStyle &&
      sameOptionalPoint(previous.waypoint, waypoint) &&
      nearlyEqualPoint(previous.start, start) &&
      nearlyEqualPoint(previous.end, end) &&
      !this.routeAffected(previous)
    ) {
      return previous;
    }

    const occupied = this.occupiedRoutes(laneKey);
    return {
      start,
      end,
      sourceId,
      targetId,
      style: this.connectionStyle,
      waypoint,
      route: routeConnection(start, end, this.routingObstacles(), sourceId, targetId, {
        previous:
          previous?.sourceId === sourceId &&
          previous.targetId === targetId &&
          previous.style === this.connectionStyle &&
          (sameOptionalPoint(previous.waypoint, waypoint) ||
            (previous.waypoint !== undefined && waypoint !== undefined))
            ? previous.route
            : undefined,
        occupied,
        laneKey,
        style: this.connectionStyle,
        waypoint,
      }),
    };
  }

  private updateConnection(
    connection: ConnectionDocument,
    snapshot: DocumentSnapshot,
    view: GraphRenderView,
    geometryOnly = false,
  ): void {
    const elements = this.connectionElements(connection);
    const start = this.portAnchor(connection.source.nodeId, connection.source.portId),
      end = this.portAnchor(connection.target.nodeId, connection.target.portId);
    elements.element.style.display = start && end ? "" : CSS_VALUE.none;
    elements.hitGroup.style.display = elements.element.style.display;
    elements.markerHit.style.display = elements.element.style.display;

    if (!start || !end) {
      elements.geometry = undefined;
      this.routeReservations.delete(connection.id);
      return;
    }

    const sourceBounds = this.nodeBounds(connection.source.nodeId);
    const targetBounds = this.nodeBounds(connection.target.nodeId);
    const waypoint = view.connectionPositions?.get(connection.id) ?? connection.position ?? undefined;
    const hasBlocks = Object.values(connection.blocks).some((blocks) => blocks.length > 0);
    const markerRadius = hasBlocks ? CONNECTION_MARKER_RADIUS.withBlocks : CONNECTION_MARKER_RADIUS.plain;
    elements.geometry = this.routeGeometry(
      elements.geometry,
      start,
      end,
      connection.source.nodeId,
      connection.target.nodeId,
      connection.id,
      waypoint,
    );

    const route = elements.geometry.route,
      midpoint = route.midpoint;
    this.paintConnectionRoute(connection.id, elements, route, hasBlocks, markerRadius);
    this.updateConnectionText(connection, snapshot, view, elements, route);
    this.updateConnectionBlocks(
      connection,
      snapshot,
      view,
      elements,
      geometryOnly,
      midpoint,
      sourceBounds,
      targetBounds,
    );
  }

  private createConnectionGroup(connection: ConnectionDocument) {
    const element = this.svg(SVG_ELEMENT.group);
    element.classList.add(GRAPH_DOM_CLASSES.connection);
    element.setAttribute(GRAPH_DOM_ATTRIBUTES.connectionId, connection.id);
    element.dataset.graphConnection = "";
    element.setAttribute(
      ARIA_ATTRIBUTE.description,
      "Drag the link marker or use Arrow keys to move it. " +
        "Shift moves farther. Reset link position restores automatic routing.",
    );
    element.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.group);
    element.setAttribute(SVG_ATTRIBUTE.tabIndex, String(TAB_INDEX.inOrder));

    const hit = this.svg(SVG_ELEMENT.path);
    hit.classList.add(GRAPH_DOM_CLASSES.connectionHit);
    const hitGroup = this.svg(SVG_ELEMENT.group);
    hitGroup.setAttribute(GRAPH_DOM_ATTRIBUTES.connectionId, connection.id);
    hitGroup.append(hit);
    const markerHit = this.svg(SVG_ELEMENT.circle);
    markerHit.classList.add(GRAPH_DOM_CLASSES.connectionMarkerHit);
    markerHit.setAttribute(GRAPH_DOM_ATTRIBUTES.connectionId, connection.id);

    for (const target of [hit, markerHit]) {
      target.addEventListener(DOM_EVENT.pointerEnter, () => element.classList.add(GRAPH_DOM_CLASSES.connectionHovered));
      target.addEventListener(DOM_EVENT.pointerLeave, () => element.classList.remove(GRAPH_DOM_CLASSES.connectionHovered));
    }

    return { element, hitGroup, hit, markerHit };
  }

  private createConnectionVisuals(id: string) {
    const path = this.svg(SVG_ELEMENT.path);
    path.classList.add(GRAPH_DOM_CLASSES.connectionPath);
    path.dataset.connectionPath = "";
    path.dataset.edgePath = "";
    const ring = this.svg(SVG_ELEMENT.circle);
    ring.classList.add(GRAPH_DOM_CLASSES.connectionRing);
    const markerIcon = this.svg(SVG_ELEMENT.path);
    markerIcon.classList.add(GRAPH_DOM_CLASSES.connectionMarkerIcon);
    markerIcon.setAttribute(SVG_ATTRIBUTE.pathData, CONNECTION_MARKER_BLOCK_ICON);

    const title = this.svg(SVG_ELEMENT.title);
    const caption = this.svg(SVG_ELEMENT.text);
    caption.classList.add(GRAPH_DOM_CLASSES.connectionCaption);
    caption.dataset.connectionCaption = "";
    const feedback = this.svg(SVG_ELEMENT.text);
    feedback.classList.add(GRAPH_DOM_CLASSES.connectionFeedback);

    const blockObject = this.svg(SVG_ELEMENT.foreignObject);
    blockObject.classList.add(GRAPH_DOM_CLASSES.edgeBlocks);
    blockObject.setAttribute(SVG_ATTRIBUTE.width, String(CONNECTION_BLOCK_PANEL.width));
    blockObject.setAttribute(SVG_ATTRIBUTE.height, String(CONNECTION_BLOCK_PANEL.height));
    const body = this.document.createElement(HTML_TAG.div);
    body.className = GRAPH_DOM_CLASSES.edgeBlockBody;
    const slots = new BlockSlots(this.document, { kind: ELEMENT_KIND.connection, id: id });
    body.append(slots.element);
    blockObject.append(body);

    return { path, ring, markerIcon, title, caption, feedback, blockObject, slots };
  }

  private connectionElements(connection: ConnectionDocument): ConnectionElements {
    const existing = this.connections.get(connection.id);
    if (existing) {
      return existing;
    }

    const group = this.createConnectionGroup(connection);
    const visuals = this.createConnectionVisuals(connection.id);
    group.element.append(
      visuals.path,
      visuals.ring,
      visuals.markerIcon,
      visuals.title,
      visuals.caption,
      visuals.feedback,
      visuals.blockObject,
    );

    const elements = { ...group, ...visuals };
    this.connections.set(connection.id, elements);
    this.hitSvgElement.insertBefore(group.hitGroup, this.markerHitsElement);
    this.markerHitsElement.append(group.markerHit);
    this.routesElement.insertBefore(group.element, this.pending);

    return elements;
  }

  private paintConnectionRoute(
    id: string,
    elements: ConnectionElements,
    route: RoutedConnection,
    hasBlocks: boolean,
    markerRadius: number,
  ): void {
    const midpoint = route.midpoint;
    if (route.obstructed) {
      this.routeReservations.delete(id);
    } else {
      this.routeReservations.set(id, route);
    }

    elements.path.setAttribute(SVG_ATTRIBUTE.pathData, route.path);
    elements.hit.setAttribute(SVG_ATTRIBUTE.pathData, route.path);

    for (const marker of [elements.ring, elements.markerHit]) {
      marker.setAttribute(SVG_ATTRIBUTE.centerX, String(midpoint.x));
      marker.setAttribute(SVG_ATTRIBUTE.centerY, String(midpoint.y));
    }

    elements.markerIcon.setAttribute(SVG_ATTRIBUTE.transform, `translate(${midpoint.x} ${midpoint.y})`);
    elements.markerIcon.style.display = hasBlocks ? "" : CSS_VALUE.none;
    for (const marker of [elements.ring, elements.markerHit]) {
      marker.setAttribute(SVG_ATTRIBUTE.radius, String(markerRadius));
    }
  }

  private updateConnectionText(
    connection: ConnectionDocument,
    snapshot: DocumentSnapshot,
    view: GraphRenderView,
    elements: ConnectionElements,
    route: RoutedConnection,
  ): void {
    const midpoint = route.midpoint;
    const sourceLabel = getNodeRules(snapshot.schema, snapshot.document, connection.source.nodeId)?.ports.find(
      (port) => port.id === connection.source.portId,
    )?.label;
    const caption = connectionCaption(connection, snapshot.schema, sourceLabel);
    const captionWidth = Math.min(GRAPH_CAPTION_MAX_WIDTH, route.captionMaxWidth);

    elements.captionLayout = this.fitText(elements.caption, caption, captionWidth, elements.captionLayout);
    elements.caption.setAttribute(SVG_ATTRIBUTE.textAnchor, SVG_TEXT_ALIGNMENT);
    elements.caption.setAttribute(SVG_ATTRIBUTE.x, String(midpoint.x));
    elements.caption.setAttribute(SVG_ATTRIBUTE.y, String(midpoint.y - CONNECTION_TEXT_OFFSET));
    this.updateConnectionFeedback(connection.id, elements, view, midpoint, caption, captionWidth);
  }

  private updateConnectionFeedback(
    id: string,
    elements: ConnectionElements,
    view: GraphRenderView,
    midpoint: Point,
    caption: string,
    captionWidth: number,
  ): void {
    const feedback = feedbackFor({ kind: ELEMENT_KIND.connection, id: id }, view.annotations, view.diagnostics, view.feedback);
    elements.element.setAttribute(GRAPH_DOM_ATTRIBUTES.tone, feedback.tone);
    elements.element.setAttribute(
      ARIA_ATTRIBUTE.label,
      `Connection ${caption}${feedback.labels.length ? ": " + feedback.labels.join(" · ") : ""}`,
    );
    setText(elements.title, [caption, ...feedback.labels].join(" · "));

    elements.feedback.style.display = feedback.labels.length ? "" : CSS_VALUE.none;
    elements.feedbackLayout = this.fitText(
      elements.feedback,
      feedback.labels.join(" · "),
      captionWidth,
      elements.feedbackLayout,
    );
    elements.feedback.setAttribute(SVG_ATTRIBUTE.textAnchor, SVG_TEXT_ALIGNMENT);
    elements.feedback.setAttribute(SVG_ATTRIBUTE.x, String(midpoint.x));
    elements.feedback.setAttribute(SVG_ATTRIBUTE.y, String(midpoint.y + CONNECTION_TEXT_OFFSET));
  }

  private updateConnectionBlocks(
    connection: ConnectionDocument,
    snapshot: DocumentSnapshot,
    view: GraphRenderView,
    elements: ConnectionElements,
    geometryOnly: boolean,
    midpoint: Point,
    sourceBounds: GraphRect | null,
    targetBounds: GraphRect | null,
  ): void {
    const isSelected = selected(snapshot.selection, { kind: ELEMENT_KIND.connection, id: connection.id });
    elements.element.classList.toggle(GRAPH_DOM_CLASSES.selected, isSelected);
    if (!geometryOnly) {
      elements.slots.update(
        connection.blocks,
        getSchemaIndex(snapshot.schema).connection(connection.type)?.blockSlots ?? [],
        snapshot.schema,
        snapshot.selection,
        view,
      );
    }

    const containsSelectedBlock = Object.values(connection.blocks)
      .flat()
      .some((block) => selected(snapshot.selection, { kind: ELEMENT_KIND.block, id: block.id }));
    elements.blockObject.style.display =
      !elements.slots.element.hidden && (isSelected || containsSelectedBlock) ? "" : CSS_VALUE.none;

    const bodyTop = Math.max(
      midpoint.y + CONNECTION_BLOCK_PANEL.markerGap,
      sourceBounds ? sourceBounds.top + sourceBounds.height + CONNECTION_BLOCK_PANEL.cardGap : 0,
      targetBounds ? targetBounds.top + targetBounds.height + CONNECTION_BLOCK_PANEL.cardGap : 0,
    );
    elements.blockObject.setAttribute(SVG_ATTRIBUTE.x, String(midpoint.x - CONNECTION_BLOCK_PANEL.width / 2));
    elements.blockObject.setAttribute(SVG_ATTRIBUTE.y, String(bodyTop));
  }

  private renderPending(view: GraphRenderView): void {
    const pending = view.pendingConnection;
    this.pending.dataset.sourceNode = pending?.source.nodeId ?? "";
    const start = pending ? this.portAnchor(pending.source.nodeId, pending.source.portId) : null;
    this.pending.style.display = pending && start ? "" : CSS_VALUE.none;
    if (!pending || !start) {
      this.pendingGeometry = undefined;
      return;
    }

    const end = connectionPreviewEnd(pending.current, pending.target, (nodeId, portId) =>
      this.portAnchor(nodeId, portId),
    );
    this.pending.setAttribute(GRAPH_DOM_ATTRIBUTES.pendingValid, String(pending.valid !== false));
    this.pending.dataset.pendingState = pending.target
      ? (pending.valid === false ? PENDING_CONNECTION_STATE.invalid : PENDING_CONNECTION_STATE.valid)
      : PENDING_CONNECTION_STATE.neutral;
    this.pendingPath.dataset.pendingState = this.pending.dataset.pendingState;

    this.pendingGeometry = this.routeGeometry(
      this.pendingGeometry,
      start,
      end,
      pending.source.nodeId,
      pending.target?.nodeId,
      pending.connectionId,
      pending.position,
    );

    this.pendingPath.setAttribute(SVG_ATTRIBUTE.pathData, this.pendingGeometry.route.path);
    this.pendingRing.setAttribute(SVG_ATTRIBUTE.centerX, String(end.x));
    this.pendingRing.setAttribute(SVG_ATTRIBUTE.centerY, String(end.y));
    this.pendingLabel.setAttribute(SVG_ATTRIBUTE.x, String(end.x + PENDING_CONNECTION_TEXT_OFFSET.x));
    this.pendingLabel.setAttribute(SVG_ATTRIBUTE.y, String(end.y + PENDING_CONNECTION_TEXT_OFFSET.y));
    setText(
      this.pendingLabel,
      pending.target ? `${pending.target.nodeId}${pending.valid === false ? " unavailable" : ""}` : "",
    );
  }

  private svg<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] {
    return this.document.createElementNS(SVG_NAMESPACE, name);
  }

  private fitText(element: SVGTextElement, value: string, maximumWidth: number, previous?: TextLayout): TextLayout {
    const width = Math.floor(maximumWidth * TEXT_WIDTH_ROUNDING_FACTOR) / TEXT_WIDTH_ROUNDING_FACTOR;
    if (previous?.value === value && previous.width === width) {
      return previous;
    }

    const display = fitGraphText(value, width, (candidate) => {
      setText(element, candidate);
      return element.getComputedTextLength();
    });

    setText(element, display);
    element.setAttribute(ARIA_ATTRIBUTE.label, value);
    element.dataset.truncated = String(display !== value);

    return { value, width };
  }
}

function cardPorts(card: NodeCard): HTMLElement[] {
  return [...card.element.querySelectorAll<HTMLElement>(GRAPH_DOM_SELECTORS.port)];
}

/** Treats subpixel measurement noise as the same cached world-space endpoint. */
function nearlyEqualPoint(left: Point, right: Point): boolean {
  return Math.abs(left.x - right.x) < MEASUREMENT_TOLERANCE && Math.abs(left.y - right.y) < MEASUREMENT_TOLERANCE;
}

/** Compares measured card bounds without invalidating routes for rounding alone. */
function nearlyEqualRect(left: GraphRect, right: GraphRect): boolean {
  return (
    Math.abs(left.left - right.left) < MEASUREMENT_TOLERANCE &&
    Math.abs(left.top - right.top) < MEASUREMENT_TOLERANCE &&
    Math.abs(left.width - right.width) < MEASUREMENT_TOLERANCE &&
    Math.abs(left.height - right.height) < MEASUREMENT_TOLERANCE
  );
}

/** Authored steering coordinates are exact, including subpixel edits and automatic placement. */
function sameOptionalPoint(left: Point | undefined, right: Point | undefined): boolean {
  return left === right || (left !== undefined && right !== undefined && left.x === right.x && left.y === right.y);
}
