import { ELEMENT_KIND, type ConnectionDocument, type Point } from "../../../contracts/index.js";
import type { DocumentSnapshot } from "../../../application/index.js";
import { getSchemaIndex, getNodeRules } from "../../../model/index.js";
import { ARIA_ATTRIBUTE, ARIA_ROLE, CSS_VALUE, DOM_EVENT, HTML_TAG, TAB_INDEX } from "../../ui/runtime-values.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES } from "../dom-hooks.js";
import { GRAPH_CAPTION_MAX_WIDTH, type GraphRect } from "../geometry.js";
import { connectionCaption, feedbackFor, fitGraphText, selected } from "../presentation.js";
import type { RoutedConnection } from "../routing.js";
import { BlockSlots } from "./block-slots.js";
import { setText } from "./dom.js";
import type { RouteGeometry } from "./routes.js";
import type { GraphScene } from "./scene.js";
import { SVG_ATTRIBUTE, SVG_ELEMENT } from "./svg-values.js";
import type { GraphRenderView } from "./types.js";

const CONNECTION_MARKER_BLOCK_ICON = "M -3.8 -2.7 H 3.8 V -1.1 H -3.8 Z M -2.6 1.1 H 2.6 V 2.7 H -2.6 Z";
const CONNECTION_TEXT_OFFSET = 10;
const CONNECTION_BLOCK_PANEL = { width: 220, height: 195, markerGap: 20, cardGap: 12 } as const;
const TEXT_WIDTH_ROUNDING_FACTOR = 100;
const SVG_TEXT_ALIGNMENT = "middle";

interface TextLayout {
  readonly value: string;
  readonly width: number;
  readonly offset: number;
  readonly verticalExtent: number;
}
/** Retained SVG controls, labels and geometry for one connection. */
export interface ConnectionElements {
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

/** Creates and updates the retained DOM of a connection. */
export class ConnectionPainter {
  /**
   * Connects retained SVG controls to graph presentation.
   * @param scene Owning graph scene.
   * @param invalidateContentBounds Retires bounds when hover changes caption visibility.
   * @param captionWidth Finds text capacity around the marker and measured card bounds.
   */
  constructor(
    private readonly scene: GraphScene,
    private readonly invalidateContentBounds: () => void,
    private readonly captionWidth: (route: RoutedConnection, verticalExtent: number) => number,
  ) {}

  /** Creates stable hit targets and display elements before they enter the canvas. */
  create(connection: ConnectionDocument): ConnectionElements {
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
    return { ...group, ...visuals };
  }

  private createConnectionGroup(connection: ConnectionDocument) {
    const element = this.scene.svg(SVG_ELEMENT.group);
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

    const hit = this.scene.svg(SVG_ELEMENT.path);
    hit.classList.add(GRAPH_DOM_CLASSES.connectionHit);
    const hitGroup = this.scene.svg(SVG_ELEMENT.group);
    hitGroup.setAttribute(GRAPH_DOM_ATTRIBUTES.connectionId, connection.id);
    hitGroup.append(hit);
    const markerHit = this.scene.svg(SVG_ELEMENT.circle);
    markerHit.classList.add(GRAPH_DOM_CLASSES.connectionMarkerHit);
    markerHit.setAttribute(GRAPH_DOM_ATTRIBUTES.connectionId, connection.id);

    for (const target of [hit, markerHit]) {
      target.addEventListener(DOM_EVENT.pointerEnter, () => this.setHovered(element, true));
      target.addEventListener(DOM_EVENT.pointerLeave, () => this.setHovered(element, false));
    }

    element.addEventListener(DOM_EVENT.pointerEnter, this.invalidateContentBounds);
    element.addEventListener(DOM_EVENT.pointerLeave, this.invalidateContentBounds);
    return { element, hitGroup, hit, markerHit };
  }

  private setHovered(element: SVGGElement, hovered: boolean): void {
    const classes = element.classList;
    if (classes.contains(GRAPH_DOM_CLASSES.connectionHovered) !== hovered) {
      classes.toggle(GRAPH_DOM_CLASSES.connectionHovered, hovered);
      this.invalidateContentBounds();
    }
  }

  private createConnectionVisuals(id: string) {
    const path = this.scene.svg(SVG_ELEMENT.path);
    path.classList.add(GRAPH_DOM_CLASSES.connectionPath);
    path.dataset.connectionPath = "";
    path.dataset.edgePath = "";
    const ring = this.scene.svg(SVG_ELEMENT.circle);
    ring.classList.add(GRAPH_DOM_CLASSES.connectionRing);
    const markerIcon = this.scene.svg(SVG_ELEMENT.path);
    markerIcon.classList.add(GRAPH_DOM_CLASSES.connectionMarkerIcon);
    markerIcon.setAttribute(SVG_ATTRIBUTE.pathData, CONNECTION_MARKER_BLOCK_ICON);

    const title = this.scene.svg(SVG_ELEMENT.title);
    const caption = this.scene.svg(SVG_ELEMENT.text);
    caption.classList.add(GRAPH_DOM_CLASSES.connectionCaption);
    caption.dataset.connectionCaption = "";
    const feedback = this.scene.svg(SVG_ELEMENT.text);
    feedback.classList.add(GRAPH_DOM_CLASSES.connectionFeedback);

    const blockObject = this.scene.svg(SVG_ELEMENT.foreignObject);
    blockObject.classList.add(GRAPH_DOM_CLASSES.edgeBlocks);
    blockObject.setAttribute(SVG_ATTRIBUTE.width, String(CONNECTION_BLOCK_PANEL.width));
    blockObject.setAttribute(SVG_ATTRIBUTE.height, String(CONNECTION_BLOCK_PANEL.height));
    const body = this.scene.document.createElement(HTML_TAG.div);
    body.className = GRAPH_DOM_CLASSES.edgeBlockBody;
    const slots = new BlockSlots(this.scene.document, { kind: ELEMENT_KIND.connection, id: id });
    body.append(slots.element);
    blockObject.append(body);

    return { path, ring, markerIcon, title, caption, feedback, blockObject, slots };
  }

  /** Writes route geometry and marker position to visible and hit elements. */
  paintConnectionRoute(elements: ConnectionElements, route: RoutedConnection, hasBlocks: boolean, markerRadius: number): void {
    const midpoint = route.midpoint;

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

  /** Projects captions and annotations within available route space. */
  updateConnectionText(
    connection: ConnectionDocument,
    snapshot: DocumentSnapshot,
    view: GraphRenderView,
    elements: ConnectionElements,
    route: RoutedConnection,
  ): void {
    const sourceLabel = getNodeRules(snapshot.schema, snapshot.document, connection.source.nodeId)?.ports.find(
      (port) => port.id === connection.source.portId,
    )?.label;
    const caption = connectionCaption(connection, snapshot.schema, sourceLabel);

    elements.captionLayout = this.fitText(elements.caption, caption, route, false, elements.captionLayout);
    this.updateConnectionFeedback(connection.id, elements, view, route, caption);
  }

  /** Refits retained labels against current card bounds without moving the route or marker. */
  refitConnectionText(elements: ConnectionElements, route: RoutedConnection): void {
    const { caption, captionLayout, feedback, feedbackLayout } = elements;
    if (captionLayout) {
      elements.captionLayout = this.fitText(caption, captionLayout.value, route, false, captionLayout);
    }

    if (feedbackLayout) {
      elements.feedbackLayout = this.fitText(feedback, feedbackLayout.value, route, true, feedbackLayout);
    }
  }

  private updateConnectionFeedback(
    id: string,
    elements: ConnectionElements,
    view: GraphRenderView,
    route: RoutedConnection,
    caption: string,
  ): void {
    const feedback = feedbackFor({ kind: ELEMENT_KIND.connection, id: id }, view.annotations, view.diagnostics, view.feedback);
    elements.element.setAttribute(GRAPH_DOM_ATTRIBUTES.tone, feedback.tone);
    elements.element.setAttribute(
      ARIA_ATTRIBUTE.label,
      `Connection ${caption}${feedback.labels.length ? ": " + feedback.labels.join(" · ") : ""}`,
    );
    setText(elements.title, [caption, ...feedback.labels].join(" · "));

    elements.feedback.style.display = feedback.labels.length ? "" : CSS_VALUE.none;
    elements.feedbackLayout = this.fitText(elements.feedback, feedback.labels.join(" · "), route, true, elements.feedbackLayout);
  }

  /** Keeps selected connection blocks interactive in their current panel. */
  updateConnectionBlocks(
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

    // Place the panel below both endpoint cards and the link marker.
    const bodyTop = Math.max(
      midpoint.y + CONNECTION_BLOCK_PANEL.markerGap,
      sourceBounds ? sourceBounds.top + sourceBounds.height + CONNECTION_BLOCK_PANEL.cardGap : 0,
      targetBounds ? targetBounds.top + targetBounds.height + CONNECTION_BLOCK_PANEL.cardGap : 0,
    );
    elements.blockObject.setAttribute(SVG_ATTRIBUTE.x, String(midpoint.x - CONNECTION_BLOCK_PANEL.width / 2));
    elements.blockObject.setAttribute(SVG_ATTRIBUTE.y, String(bodyTop));
  }

  private fitText(
    element: SVGTextElement,
    value: string,
    route: RoutedConnection,
    belowMarker: boolean,
    previous?: TextLayout,
  ): TextLayout {
    const metrics = previous?.value === value ? previous : this.measureText(element, value, belowMarker);
    element.setAttribute(SVG_ATTRIBUTE.textAnchor, SVG_TEXT_ALIGNMENT);
    element.setAttribute(SVG_ATTRIBUTE.x, String(route.midpoint.x));
    element.setAttribute(SVG_ATTRIBUTE.y, String(route.midpoint.y + metrics.offset));

    // Round space down for a stable cache key that keeps text within the safe width.
    const maximumWidth = Math.min(GRAPH_CAPTION_MAX_WIDTH, this.captionWidth(route, metrics.verticalExtent));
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

    return { value, width, offset: metrics.offset, verticalExtent: metrics.verticalExtent };
  }

  private measureText(
    element: SVGTextElement,
    value: string,
    belowMarker: boolean,
  ): Pick<TextLayout, "offset" | "verticalExtent"> {
    const defaultOffset = belowMarker ? CONNECTION_TEXT_OFFSET : -CONNECTION_TEXT_OFFSET;
    if (!value) {
      return { offset: defaultOffset, verticalExtent: 0 };
    }

    element.setAttribute(SVG_ATTRIBUTE.y, "0");
    setText(element, value);
    const style = this.scene.document.defaultView?.getComputedStyle(element);
    const fontSize = Number.parseFloat(style?.fontSize ?? "");
    const offset = belowMarker ? Math.max(defaultOffset, fontSize || defaultOffset) : defaultOffset;
    const outlineRadius = (Number.parseFloat(style?.strokeWidth ?? "") || 0) / 2;
    const bounds = element.getBBox();
    const verticalExtent = Math.max(-bounds.y - offset, bounds.y + bounds.height + offset) + outlineRadius;
    return { offset, verticalExtent };
  }
}
