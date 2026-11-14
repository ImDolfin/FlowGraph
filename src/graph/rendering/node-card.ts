import type { EditorSelection, NodeDocument, Point } from "../../contracts/document.js";
import type { BlockSlotSchema, EditorSchema } from "../../contracts/schema.js";
import { GRAPH_NODE_WIDTH } from "../geometry.js";
import { feedbackFor, nodePresentation, selected } from "../presentation.js";
import { BlockSlots } from "./block-slots.js";
import { orderChildren, setText } from "./dom.js";
import type { GraphRenderView, RenderPort } from "./types.js";

/** One keyed card; content updates retain its element and unchanged port controls. */
export class NodeCard {
  readonly element: HTMLElement;
  private readonly title: HTMLElement;
  private readonly identity: HTMLElement;
  private readonly subtitle: HTMLElement;
  private readonly badges: HTMLElement;
  private readonly feedback: HTMLElement;
  private readonly inputs: HTMLElement;
  private readonly outputs: HTMLElement;
  private readonly slots: BlockSlots;
  private readonly ports = new Map<string, HTMLButtonElement>();

  constructor(private readonly document: Document, id: string) {
    this.element = document.createElement("article"); this.element.className = "fg-node"; this.element.dataset.nodeId = id; this.element.dataset.graphNode = "";
    this.element.tabIndex = 0; this.element.setAttribute("role", "group"); this.element.style.width = `${GRAPH_NODE_WIDTH}px`;
    const header = document.createElement("header"); header.className = "fg-node-header";
    this.title = document.createElement("strong"); this.title.dataset.nodeTitle = "";
    this.identity = document.createElement("small"); this.identity.className = "fg-node-identity";
    this.subtitle = document.createElement("div"); this.subtitle.className = "fg-node-subtitle"; this.subtitle.dataset.nodeSubtitle = "";
    this.badges = document.createElement("div"); this.badges.className = "fg-node-badges";
    this.feedback = document.createElement("div"); this.feedback.className = "fg-node-feedback";
    header.append(this.title, this.identity);
    const ports = document.createElement("div"); ports.className = "fg-ports";
    this.inputs = document.createElement("div"); this.inputs.className = "fg-inputs";
    this.outputs = document.createElement("div"); this.outputs.className = "fg-outputs";
    ports.append(this.inputs, this.outputs);
    this.slots = new BlockSlots(document, { kind: "node", id });
    this.element.append(header, this.subtitle, this.badges, this.feedback, ports, this.slots.element);
  }

  update(node: NodeDocument, schema: EditorSchema, selection: EditorSelection, position: Point, ports: readonly RenderPort[], slots: readonly BlockSlotSchema[], view: GraphRenderView): void {
    const definition = schema.nodes.find(candidate => candidate.type === node.type);
    const display = nodePresentation(node, definition);
    const transform = `translate(${position.x}px, ${position.y}px)`;
    if (this.element.style.transform !== transform) this.element.style.transform = transform;
    setText(this.title, display.title); setText(this.identity, node.id); setText(this.subtitle, display.subtitle);
    this.subtitle.hidden = !display.subtitle;
    this.element.setAttribute("aria-label", `Node ${display.title}`);
    this.element.dataset.unsupported = String(!definition);
    this.element.classList.toggle("is-selected", selected(selection, { kind: "node", id: node.id }));
    this.element.style.setProperty("--fg-node-accent", display.color || "#607b99");
    const badgeLabels = display.badges.slice(0, 2);
    while (this.badges.childElementCount > badgeLabels.length + (display.badges.length > 2 ? 1 : 0)) this.badges.lastElementChild!.remove();
    badgeLabels.forEach((badge, index) => {
      let element = this.badges.children[index] as HTMLElement | undefined;
      if (!element) { element = this.document.createElement("span"); this.badges.append(element); }
      element.dataset.nodeBadge = ""; setText(element, badge.label); element.title = badge.description;
    });
    if (display.badges.length > 2) {
      let overflow = this.badges.children[2] as HTMLElement | undefined;
      if (!overflow) { overflow = this.document.createElement("span"); this.badges.append(overflow); }
      overflow.removeAttribute("data-node-badge"); setText(overflow, `+${display.badges.length - 2} more`); overflow.title = display.badges.map(badge => badge.description).join(", ");
    }
    this.badges.hidden = display.badges.length === 0;
    const feedback = feedbackFor({ kind: "node", id: node.id }, view.annotations, view.diagnostics);
    this.element.dataset.tone = feedback.tone; this.feedback.hidden = feedback.labels.length === 0;
    setText(this.feedback, feedback.labels.join(" · ")); this.feedback.title = feedback.labels.join(" · ");
    const portIds = new Set(ports.map(port => port.id));
    for (const [id, element] of this.ports) if (!portIds.has(id)) { element.remove(); this.ports.delete(id); }
    for (const port of ports) {
      let element = this.ports.get(port.id);
      if (!element) {
        element = this.document.createElement("button"); element.type = "button"; element.className = "fg-port";
        element.dataset.portId = port.id; this.ports.set(port.id, element);
        (port.direction === "input" ? this.inputs : this.outputs).append(element);
      }
      element.dataset.portDirection = port.direction; element.dataset.unsupported = String(Boolean(port.unsupported));
      element.disabled = Boolean(port.unsupported);
      setText(element, port.label); element.title = `${port.direction === "input" ? "Input" : "Output"}: ${port.label}`;
      element.setAttribute("aria-label", `${port.direction === "input" ? "Input" : "Output"} ${port.label} on ${display.title}`);
      element.classList.toggle("is-pending-source", view.pendingConnection?.source.nodeId === node.id && view.pendingConnection.source.portId === port.id);
    }
    orderChildren(this.inputs, ports.filter(port => port.direction === "input").map(port => this.ports.get(port.id)!));
    orderChildren(this.outputs, ports.filter(port => port.direction === "output").map(port => this.ports.get(port.id)!));
    this.slots.update(node.blocks, slots, schema, selection, view);
  }
}
