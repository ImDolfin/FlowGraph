import type { ConnectionDocument, Point } from "../../contracts/document.js";
import type { EditorDocument } from "../../contracts/document.js";
import type { DocumentSnapshot } from "../../editing/types.js";
import { getNodeRules } from "../../editing/permissions.js";
import { connectionCaptionPlacement, connectionCurve, connectionMidpoint, connectionPreviewEnd, nodePosition, worldPoint, type GraphRect } from "../geometry.js";
import { connectionCaption, feedbackFor, fitGraphText, selected } from "../presentation.js";
import type { GraphViewport } from "../types.js";
import { BlockSlots } from "./block-slots.js";
import { orderChildren, setText } from "./dom.js";
import { NodeCard } from "./node-card.js";
import { GRAPH_CSS } from "./styles.js";
import type { GraphRenderView, RenderPort } from "./types.js";

const SVG = "http://www.w3.org/2000/svg";

interface TextLayout {
  readonly value: string;
  readonly width: number;
}

interface ConnectionElements {
  readonly element: SVGGElement;
  readonly hit: SVGPathElement;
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
}

/** Instance-owned graph DOM projection; edits and gestures remain controller-owned. */
export class GraphRenderer {
  readonly surface: HTMLElement;
  private readonly document: Document;
  private readonly style: HTMLStyleElement;
  private readonly viewportElement: HTMLElement;
  private readonly nodesElement: HTMLElement;
  private readonly svgElement: SVGSVGElement;
  private readonly empty: HTMLElement;
  private readonly documentFeedback: HTMLElement;
  private readonly pending: SVGGElement;
  private readonly pendingPath: SVGPathElement;
  private readonly pendingRing: SVGCircleElement;
  private readonly pendingLabel: SVGTextElement;
  private readonly nodes = new Map<string, NodeCard>();
  private readonly connections = new Map<string, ConnectionElements>();
  private readonly bounds = new Map<string, GraphRect>();
  private readonly anchors = new Map<string, Map<string, Point>>();
  private viewport: GraphViewport = { x: 0, y: 0, scale: 1 };
  private disposed = false;

  constructor(private readonly container: HTMLElement) {
    this.document = container.ownerDocument;
    this.container.classList.add("fg-graph-host");
    this.style = this.document.createElement("style"); this.style.textContent = GRAPH_CSS;
    this.surface = this.document.createElement("div"); this.surface.className = "fg-graph-surface"; this.surface.dataset.graphSurface = "";
    this.surface.tabIndex = 0; this.surface.setAttribute("role", "region"); this.surface.setAttribute("aria-label", "Graph canvas");
    this.viewportElement = this.document.createElement("div"); this.viewportElement.className = "fg-viewport"; this.viewportElement.dataset.graphViewport = "";
    this.nodesElement = this.document.createElement("div"); this.nodesElement.className = "fg-nodes";
    this.svgElement = this.svg("svg"); this.svgElement.classList.add("fg-connections"); this.svgElement.dataset.graphConnections = "";
    this.empty = this.document.createElement("div"); this.empty.className = "fg-graph-empty"; this.empty.textContent = "No nodes. Add a node to begin.";
    this.documentFeedback = this.document.createElement("div"); this.documentFeedback.className = "fg-document-feedback";
    this.pending = this.svg("g"); this.pending.classList.add("fg-pending-connection"); this.pending.dataset.graphPending = "";
    this.pendingPath = this.svg("path"); this.pendingPath.dataset.pendingConnection = ""; this.pendingRing = this.svg("circle"); this.pendingRing.setAttribute("r", "5"); this.pendingLabel = this.svg("text");
    this.pending.append(this.pendingPath, this.pendingRing, this.pendingLabel); this.pending.style.display = "none";
    this.svgElement.append(this.pending);
    this.viewportElement.append(this.svgElement, this.nodesElement);
    this.surface.append(this.viewportElement, this.empty, this.documentFeedback);
    this.container.append(this.style, this.surface);
  }

  /** Reconciles nodes before measuring ports so loaded routes are correct without further interaction. */
  render(snapshot: DocumentSnapshot, view: GraphRenderView): void {
    if (this.disposed) return;
    if (![view.viewport.x, view.viewport.y, view.viewport.scale].every(Number.isFinite) || view.viewport.scale <= 0) throw new TypeError("Graph viewport must contain finite coordinates and a positive scale.");
    this.viewport = { ...view.viewport };
    this.viewportElement.style.transform = `translate(${this.viewport.x}px, ${this.viewport.y}px) scale(${this.viewport.scale})`;
    const document = snapshot.document, schema = snapshot.schema;
    const nodeIds = new Set(document.nodes.map(node => node.id));
    for (const [id, card] of this.nodes) if (!nodeIds.has(id)) { card.element.remove(); this.nodes.delete(id); }
    document.nodes.forEach((node, index) => {
      let card = this.nodes.get(node.id);
      if (!card) { card = new NodeCard(this.document, node.id); this.nodes.set(node.id, card); this.nodesElement.append(card.element); }
      const rules = getNodeRules(schema, document, node.id);
      const ports = this.renderPorts(document, node.id, rules?.ports ?? []);
      card.update(node, schema, snapshot.selection, view.positions?.get(node.id) ?? nodePosition(document, index), ports, rules?.blockSlots ?? [], view);
    });
    orderChildren(this.nodesElement, document.nodes.map(node => this.nodes.get(node.id)!.element));
    this.measureNodes(document);
    const connectionIds = new Set(document.connections.map(connection => connection.id));
    for (const [id, element] of this.connections) if (!connectionIds.has(id)) { element.element.remove(); this.connections.delete(id); }
    for (const connection of document.connections) this.updateConnection(connection, snapshot, view);
    orderChildren(this.svgElement, [...document.connections.map(connection => this.connections.get(connection.id)!.element), this.pending]);
    this.renderPending(view);
    this.empty.hidden = document.nodes.length > 0;
    const feedback = feedbackFor({ kind: "document" }, view.annotations, view.diagnostics);
    this.documentFeedback.dataset.tone = feedback.tone; this.documentFeedback.hidden = feedback.labels.length === 0;
    setText(this.documentFeedback, feedback.labels.join(" · "));
  }

  /** Reads measured world bounds after the most recent render. */
  nodeBounds(id: string): GraphRect | null { return this.bounds.has(id) ? { ...this.bounds.get(id)! } : null; }

  /** Reads a measured named endpoint without treating authored IDs as selectors. */
  portAnchor(nodeId: string, portId: string): Point | null { const value = this.anchors.get(nodeId)?.get(portId); return value ? { ...value } : null; }

  /** Reads visible canvas content bounds, including route labels, loops and actual component-card content. */
  contentBounds(): readonly GraphRect[] {
    const bounds = [...this.bounds.values()].map(rect => ({ ...rect }));
    const surface = this.surface.getBoundingClientRect();
    const add = (element: Element) => {
      if (this.document.defaultView?.getComputedStyle(element).visibility === "hidden") return;
      const rect = element.getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      const point = worldPoint({ x: rect.left - surface.left, y: rect.top - surface.top }, this.viewport);
      const world = { left: point.x, top: point.y, width: rect.width / this.viewport.scale, height: rect.height / this.viewport.scale };
      if (Object.values(world).every(Number.isFinite)) bounds.push(world);
    };
    for (const connection of this.connections.values()) {
      if (connection.element.style.display === "none") continue;
      for (const element of [connection.path, connection.ring, connection.caption, connection.feedback]) add(element);
      if (connection.blockObject.style.display !== "none" && connection.blockObject.firstElementChild) add(connection.blockObject.firstElementChild);
    }
    return bounds;
  }

  /** Releases only this renderer's owned nodes. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.surface.remove(); this.style.remove(); this.container.classList.remove("fg-graph-host");
    this.nodes.clear(); this.connections.clear(); this.bounds.clear(); this.anchors.clear();
  }

  private renderPorts(document: EditorDocument, nodeId: string, declared: readonly RenderPort[]): RenderPort[] {
    const ports = new Map(declared.map(port => [port.id, port]));
    for (const connection of document.connections) {
      for (const [endpoint, direction] of [[connection.source, "output"], [connection.target, "input"]] as const) {
        if (endpoint.nodeId === nodeId && !ports.has(endpoint.portId)) ports.set(endpoint.portId, { id: endpoint.portId, label: endpoint.portId, direction, unsupported: true });
      }
    }
    return [...ports.values()];
  }

  private measureNodes(document: EditorDocument): void {
    this.bounds.clear(); this.anchors.clear();
    const surface = this.surface.getBoundingClientRect();
    for (const node of document.nodes) {
      const card = this.nodes.get(node.id)!;
      const rect = card.element.getBoundingClientRect();
      const point = worldPoint({ x: rect.left - surface.left, y: rect.top - surface.top }, this.viewport);
      this.bounds.set(node.id, { left: point.x, top: point.y, width: rect.width / this.viewport.scale, height: rect.height / this.viewport.scale });
      const anchors = new Map<string, Point>();
      const rules = cardPorts(card);
      for (const port of rules) {
        const portRect = port.getBoundingClientRect();
        anchors.set(port.dataset.portId!, worldPoint({ x: portRect.left + portRect.width / 2 - surface.left, y: portRect.top + portRect.height / 2 - surface.top }, this.viewport));
      }
      this.anchors.set(node.id, anchors);
    }
  }

  private updateConnection(connection: ConnectionDocument, snapshot: DocumentSnapshot, view: GraphRenderView): void {
    let elements = this.connections.get(connection.id);
    if (!elements) {
      const element = this.svg("g"); element.classList.add("fg-connection"); element.dataset.connectionId = connection.id; element.dataset.graphConnection = "";
      element.setAttribute("role", "group"); element.setAttribute("tabindex", "0");
      const hit = this.svg("path"); hit.classList.add("fg-connection-hit");
      const path = this.svg("path"); path.classList.add("fg-connection-path"); path.dataset.connectionPath = ""; path.dataset.edgePath = "";
      const ring = this.svg("circle"); ring.classList.add("fg-connection-ring");
      const markerIcon = this.svg("path"); markerIcon.classList.add("fg-connection-marker-icon");
      markerIcon.setAttribute("d", "M -3.8 -2.7 H 3.8 V -1.1 H -3.8 Z M -2.6 1.1 H 2.6 V 2.7 H -2.6 Z");
      const title = this.svg("title");
      const caption = this.svg("text"); caption.classList.add("fg-connection-caption"); caption.dataset.connectionCaption = "";
      const feedback = this.svg("text"); feedback.classList.add("fg-connection-feedback");
      const blockObject = this.svg("foreignObject"); blockObject.classList.add("fg-edge-blocks"); blockObject.setAttribute("width", "220"); blockObject.setAttribute("height", "195");
      const body = this.document.createElement("div"); body.className = "fg-edge-block-body";
      const slots = new BlockSlots(this.document, { kind: "connection", id: connection.id }); body.append(slots.element); blockObject.append(body);
      element.append(hit, path, ring, markerIcon, title, caption, feedback, blockObject);
      elements = { element, hit, path, ring, markerIcon, title, caption, feedback, blockObject, slots }; this.connections.set(connection.id, elements); this.svgElement.insertBefore(element, this.pending);
    }
    const start = this.portAnchor(connection.source.nodeId, connection.source.portId), end = this.portAnchor(connection.target.nodeId, connection.target.portId);
    elements.element.style.display = start && end ? "" : "none";
    if (!start || !end) return;
    const sourceBounds = this.nodeBounds(connection.source.nodeId), targetBounds = this.nodeBounds(connection.target.nodeId);
    const loopTop = connection.source.nodeId === connection.target.nodeId && sourceBounds ? sourceBounds.top - 60 : undefined;
    const curve = connectionCurve(start, end, loopTop), midpoint = connectionMidpoint(start, end, loopTop);
    elements.path.setAttribute("d", curve); elements.hit.setAttribute("d", curve);
    elements.ring.setAttribute("cx", String(midpoint.x)); elements.ring.setAttribute("cy", String(midpoint.y));
    const hasBlocks = Object.values(connection.blocks).some(blocks => blocks.length > 0);
    elements.markerIcon.setAttribute("transform", `translate(${midpoint.x} ${midpoint.y})`);
    elements.markerIcon.style.display = hasBlocks ? "" : "none";
    elements.ring.setAttribute("r", hasBlocks ? "8.5" : "8");
    const sourceLabel = getNodeRules(snapshot.schema, snapshot.document, connection.source.nodeId)?.ports.find(port => port.id === connection.source.portId)?.label;
    const caption = connectionCaption(connection, snapshot.schema, sourceLabel);
    const placement = connectionCaptionPlacement(midpoint, sourceBounds, targetBounds);
    elements.captionLayout = this.fitText(elements.caption, caption, placement.maxWidth, elements.captionLayout);
    elements.caption.setAttribute("text-anchor", "middle"); elements.caption.setAttribute("x", String(placement.x)); elements.caption.setAttribute("y", String(midpoint.y - 10));
    const feedback = feedbackFor({ kind: "connection", id: connection.id }, view.annotations, view.diagnostics);
    elements.element.dataset.tone = feedback.tone;
    elements.element.setAttribute("aria-label", `Connection ${caption}${feedback.labels.length ? ": " + feedback.labels.join(" · ") : ""}`);
    setText(elements.title, [caption, ...feedback.labels].join(" · "));
    elements.feedback.style.display = feedback.labels.length ? "" : "none";
    elements.feedbackLayout = this.fitText(elements.feedback, feedback.labels.join(" · "), placement.maxWidth, elements.feedbackLayout);
    elements.feedback.setAttribute("text-anchor", "middle"); elements.feedback.setAttribute("x", String(placement.x)); elements.feedback.setAttribute("y", String(midpoint.y + 10));
    const isSelected = selected(snapshot.selection, { kind: "connection", id: connection.id });
    elements.element.classList.toggle("is-selected", isSelected);
    elements.slots.update(connection.blocks, snapshot.schema.connections.find(definition => definition.type === connection.type)?.blockSlots ?? [], snapshot.schema, snapshot.selection, view);
    const containsSelectedBlock = Object.values(connection.blocks).flat().some(block => selected(snapshot.selection, { kind: "block", id: block.id }));
    elements.blockObject.style.display = !elements.slots.element.hidden && (isSelected || containsSelectedBlock) ? "" : "none";
    const bodyTop = Math.max(midpoint.y + 20, sourceBounds ? sourceBounds.top + sourceBounds.height + 12 : 0, targetBounds ? targetBounds.top + targetBounds.height + 12 : 0);
    elements.blockObject.setAttribute("x", String(midpoint.x - 110)); elements.blockObject.setAttribute("y", String(bodyTop));
  }

  private renderPending(view: GraphRenderView): void {
    const pending = view.pendingConnection;
    const start = pending ? this.portAnchor(pending.source.nodeId, pending.source.portId) : null;
    this.pending.style.display = pending && start ? "" : "none";
    if (!pending || !start) return;
    const end = connectionPreviewEnd(pending.current, pending.target, (nodeId, portId) => this.portAnchor(nodeId, portId));
    this.pending.dataset.valid = String(pending.valid !== false);
    this.pending.dataset.pendingState = pending.target ? pending.valid === false ? "invalid" : "valid" : "neutral";
    this.pendingPath.dataset.pendingState = this.pending.dataset.pendingState;
    this.pendingPath.setAttribute("d", connectionCurve(start, end));
    this.pendingRing.setAttribute("cx", String(end.x)); this.pendingRing.setAttribute("cy", String(end.y));
    this.pendingLabel.setAttribute("x", String(end.x + 12)); this.pendingLabel.setAttribute("y", String(end.y + 4));
    setText(this.pendingLabel, pending.target ? `${pending.target.nodeId}${pending.valid === false ? " unavailable" : ""}` : "");
  }

  private svg<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] { return this.document.createElementNS(SVG, name); }

  private fitText(element: SVGTextElement, value: string, maximumWidth: number, previous?: TextLayout): TextLayout {
    const width = Math.floor(maximumWidth * 100) / 100;
    if (previous?.value === value && previous.width === width) return previous;
    const display = fitGraphText(value, width, candidate => { setText(element, candidate); return element.getComputedTextLength(); });
    setText(element, display); element.setAttribute("aria-label", value); element.dataset.truncated = String(display !== value);
    return { value, width };
  }
}

function cardPorts(card: NodeCard): HTMLElement[] {
  return [...card.element.querySelectorAll<HTMLElement>("[data-port-id]")];
}
