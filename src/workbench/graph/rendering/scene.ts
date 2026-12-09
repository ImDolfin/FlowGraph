import type { Point } from "../../../contracts/index.js";
import { ARIA_ATTRIBUTE, ARIA_ROLE, CSS_VALUE, CSS_VISIBILITY, HTML_TAG, TAB_INDEX } from "../../ui/runtime-values.js";
import { SVG_NAMESPACE, randomDomIdSuffix } from "../../ui/dom.js";
import { GRAPH_DOM_CLASSES, GRAPH_DOM_SELECTORS } from "../dom-hooks.js";
import { worldPoint } from "../geometry.js";
import { INITIAL_GRAPH_VIEWPORT, type GraphViewport } from "../types.js";
import type { NodeCard } from "./node-card.js";
import { GRAPH_CSS } from "./styles.js";
import { SVG_ATTRIBUTE, SVG_ELEMENT } from "./svg-values.js";

const LABEL_MASK_ID_PREFIX = "fg-port-labels-";
const LABEL_MASK_FEATHER_SUFFIX = "-feather";
const SVG_MASK_UNITS = "userSpaceOnUse";
const SVG_MASK_TYPE = "luminance";
const SVG_FILTER_UNITS = "objectBoundingBox";
const SVG_FILTER_COLOR_SPACE = "sRGB";
const SVG_MASK_BACKGROUND = "white";
const PORT_LABEL_MASK = {
  filterOrigin: "-25%",
  filterSize: "150%",
  blurDeviation: "0.8",
  plateFill: "#333",
  plateCornerRadius: "3",
} as const;
const PENDING_CONNECTION_RING_RADIUS = "5";

/** Owns the graph's DOM layers and the composite port-label mask. */
export class GraphScene {
  readonly surface: HTMLElement;
  readonly document: Document;
  readonly nodesElement: HTMLElement;
  readonly routesElement: SVGGElement;
  readonly hitSvgElement: SVGSVGElement;
  readonly markerHitsElement: SVGGElement;
  readonly empty: HTMLElement;
  readonly documentFeedback: HTMLElement;
  readonly pending: SVGGElement;
  readonly pendingPath: SVGPathElement;
  readonly pendingRing: SVGCircleElement;
  readonly pendingLabel: SVGTextElement;
  private readonly style: HTMLStyleElement;
  private readonly viewportElement: HTMLElement;
  private readonly svgElement: SVGSVGElement;
  private readonly definitions: SVGDefsElement;
  private readonly labelMask: SVGMaskElement;
  private readonly labelMaskBackground: SVGRectElement;
  private readonly labelMaskFeather: SVGFilterElement;
  private readonly labelMasks = new Map<string, SVGGElement>();
  viewport: GraphViewport = { ...INITIAL_GRAPH_VIEWPORT };
  private viewportTransform = "";
  private maskViewportKey = "";
  private maskWidth = 0;
  private maskHeight = 0;
  private maskSizeDirty = true;
  private disposed = false;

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

  private updateLabelMaskViewport(): void {
    if (this.maskSizeDirty) {
      // Surface size only needs a DOM read after a resize. Pan and zoom reuse the cached pixel dimensions.
      this.maskWidth = this.surface.clientWidth;
      this.maskHeight = this.surface.clientHeight;
      this.maskSizeDirty = false;
    }

    // Convert the visible surface to world coordinates before sizing the SVG mask.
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
  updateLabelMask(
    id: string,
    card: NodeCard | undefined,
    position: Point | undefined,
    surface = this.surface.getBoundingClientRect(),
  ): void {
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
        plate = this.createMaskPlate(group);
      }

      // Store plate coordinates relative to the card so moving it only updates the group transform.
      plate.setAttribute(SVG_ATTRIBUTE.x, String(point.x - position.x));
      plate.setAttribute(SVG_ATTRIBUTE.y, String(point.y - position.y));
      plate.setAttribute(SVG_ATTRIBUTE.width, String(rect.width / this.viewport.scale));
      plate.setAttribute(SVG_ATTRIBUTE.height, String(rect.height / this.viewport.scale));
    }

    while (group.children.length > count) {
      group.lastElementChild!.remove();
    }
  }

  private createMaskPlate(group: SVGGElement): SVGRectElement {
    const plate = this.svg(SVG_ELEMENT.rect);
    plate.setAttribute(SVG_ATTRIBUTE.fill, PORT_LABEL_MASK.plateFill);
    plate.setAttribute(SVG_ATTRIBUTE.cornerRadius, PORT_LABEL_MASK.plateCornerRadius);
    plate.setAttribute(SVG_ATTRIBUTE.filter, `url(#${this.labelMaskFeather.id})`);
    group.append(plate);
    return plate;
  }

  /** Creates an element in the SVG namespace. */
  svg<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] {
    return this.document.createElementNS(SVG_NAMESPACE, name);
  }

  /** Applies a viewport transform and refreshes the world-space label mask. */
  projectViewport(viewport: GraphViewport): void {
    this.viewport = { ...viewport };
    const transform = `translate(${this.viewport.x}px, ${this.viewport.y}px) scale(${this.viewport.scale})`;
    if (transform !== this.viewportTransform) {
      this.viewportElement.style.transform = transform;
      this.viewportTransform = transform;
    }

    this.updateLabelMaskViewport();
  }

  /** Marks the mask's viewport dimensions for remeasurement. */
  invalidateMaskSize(): void {
    this.maskSizeDirty = true;
  }

  /** Moves an existing label mask group alongside its node. */
  moveLabelMask(id: string, position: Point): void {
    this.labelMasks.get(id)?.setAttribute(SVG_ATTRIBUTE.transform, `translate(${position.x} ${position.y})`);
  }

  /** Removes the label mask for a retired node. */
  removeLabelMask(id: string): void {
    this.labelMasks.get(id)?.remove();
    this.labelMasks.delete(id);
  }

  /** Detaches the renderer's DOM and retires label masks. */
  dispose(): void {
    this.disposed = true;
    this.surface.remove();
    this.style.remove();
    this.container.classList.remove(GRAPH_DOM_CLASSES.host);
  }

  /** Drops detached label-mask references. */
  clearMasks(): void {
    this.labelMasks.clear();
  }
}
