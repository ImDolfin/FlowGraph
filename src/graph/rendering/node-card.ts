import type { EditorSelection, NodeDocument, Point } from "../../contracts/document.js";
import type { BlockSlotSchema, EditorSchema } from "../../contracts/schema.js";
import { feedbackFor, nodePresentation, presentationValue, selected } from "../presentation.js";
import { BlockSlots } from "./block-slots.js";
import { orderChildren, setText } from "./dom.js";
import type { GraphRenderView, RenderPort } from "./types.js";
import { getSchemaIndex } from "../../core/indexes.js";

/** One keyed card; content updates retain its element and unchanged port controls. */
export class NodeCard {
  readonly element: HTMLElement;
  /** Content signature used to retire cached measurements when card geometry can change. */
  measureKey = "";
  private readonly title: HTMLElement;
  private readonly identity: HTMLElement;
  private readonly subtitle: HTMLElement;
  private readonly badges: HTMLElement;
  private readonly blockOverflow: HTMLElement;
  private readonly feedback: HTMLElement;
  private readonly feedbackDot: HTMLElement;
  private readonly body: HTMLElement;
  private readonly main: HTMLElement;
  private readonly inputs: HTMLElement;
  private readonly outputs: HTMLElement;
  private readonly slots: BlockSlots;
  private readonly ports = new Map<string, HTMLButtonElement>();

  constructor(private readonly document: Document, id: string) {
    this.element = document.createElement("article"); this.element.className = "fg-node"; this.element.dataset.nodeId = id; this.element.dataset.graphNode = "";
    this.element.tabIndex = 0; this.element.setAttribute("role", "group");
    const header = document.createElement("header"); header.className = "fg-node-header";
    const titleStack = document.createElement("div"); titleStack.className = "fg-node-title";
    const titleLine = document.createElement("div"); titleLine.className = "fg-node-title-line";
    this.title = document.createElement("strong"); this.title.dataset.nodeTitle = "";
    this.identity = document.createElement("span"); this.identity.className = "fg-node-identity";
    this.feedbackDot = document.createElement("span"); this.feedbackDot.className = "fg-node-feedback-dot"; this.feedbackDot.hidden = true;
    this.subtitle = document.createElement("div"); this.subtitle.className = "fg-node-subtitle"; this.subtitle.dataset.nodeSubtitle = "";
    this.badges = document.createElement("div"); this.badges.className = "fg-node-badges";
    this.blockOverflow = document.createElement("small"); this.blockOverflow.className = "fg-node-block-overflow"; this.blockOverflow.dataset.blockOverflow = "";
    this.feedback = document.createElement("div"); this.feedback.className = "fg-node-feedback";
    this.inputs = document.createElement("div"); this.inputs.className = "fg-inputs";
    this.outputs = document.createElement("div"); this.outputs.className = "fg-outputs";
    titleLine.append(this.inputs, this.feedbackDot, this.title); titleStack.append(titleLine, this.identity); header.append(titleStack);
    this.body = document.createElement("div"); this.body.className = "fg-node-body";
    this.slots = new BlockSlots(document, { kind: "node", id });
    this.main = document.createElement("div"); this.main.className = "fg-node-main";
    this.main.append(this.badges, this.slots.element, this.blockOverflow, this.subtitle);
    this.body.append(this.main, this.outputs);
    this.element.append(header, this.body, this.feedback);
  }

  update(node: NodeDocument, schema: EditorSchema, selection: EditorSelection, position: Point, ports: readonly RenderPort[], slots: readonly BlockSlotSchema[], view: GraphRenderView): void {
    const definition = getSchemaIndex(schema).node(node.type);
    const display = nodePresentation(node, definition);
    const transform = `translate(${position.x}px, ${position.y}px)`;
    if (this.element.style.transform !== transform) this.element.style.transform = transform;
    const displayedId = definition?.appearance?.identity ? presentationValue(node, definition.appearance.identity) : undefined;
    setText(this.title, display.title); setText(this.identity, typeof displayedId === "string" && displayedId ? displayedId : node.id); setText(this.subtitle, display.subtitle);
    this.subtitle.hidden = !display.subtitle;
    const hasContent = Boolean(display.subtitle) || Object.values(node.blocks).some(blocks => blocks.length > 0);
    this.main.hidden = !hasContent && display.badges.length === 0;
    const outputCount = ports.filter(port => port.direction === "output").length;
    this.element.classList.toggle("fg-node--compact", !hasContent);
    this.element.classList.toggle("fg-node--terminal", !hasContent && outputCount === 0);
    this.body.classList.toggle("fg-node-body--no-outputs", outputCount === 0);
    this.outputs.hidden = outputCount === 0;
    this.inputs.hidden = !ports.some(port => port.direction === "input");
    this.element.setAttribute("aria-label", `Node ${display.title}`);
    this.element.dataset.unsupported = String(!definition);
    const primary = selection.primary;
    const ownsPrimaryBlock = primary?.kind === "block" && Object.values(node.blocks).some(blocks => blocks.some(block => block.id === primary.id));
    this.element.classList.toggle("is-selected", primary ? primary.kind === "node" && primary.id === node.id || ownsPrimaryBlock : selected(selection, { kind: "node", id: node.id }));
    this.element.classList.toggle("is-marked", view.markedNodeIds?.includes(node.id) ?? false);
    this.element.classList.toggle("fg-node--colored", Boolean(display.color));
    if (display.color) this.element.style.setProperty("--fg-node-accent", display.color);
    else this.element.style.removeProperty("--fg-node-accent");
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
    const feedback = feedbackFor({ kind: "node", id: node.id }, view.annotations, view.diagnostics, view.feedback);
    const { position: _position, ...content } = node;
    this.measureKey = JSON.stringify([content, definition, ports, slots, feedback]);
    this.element.dataset.tone = feedback.tone; this.feedback.hidden = feedback.labels.length === 0;
    setText(this.feedback, feedback.labels.join(" · ")); this.feedback.title = feedback.labels.join(" · ");
    this.feedbackDot.hidden = feedback.labels.length === 0; this.feedbackDot.dataset.tone = feedback.tone;
    this.feedbackDot.title = feedback.labels.join(" · "); this.feedbackDot.setAttribute("aria-label", this.feedbackDot.title);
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
      setText(element, port.direction === "input" ? "" : port.label); element.title = `${port.direction === "input" ? "Input" : "Output"}: ${port.label}`;
      element.setAttribute("aria-label", `${port.direction === "input" ? "Input" : "Output"} ${port.label} on ${display.title}`);
      element.classList.toggle("is-pending-source", view.pendingConnection?.source.nodeId === node.id && view.pendingConnection.source.portId === port.id);
    }
    orderChildren(this.inputs, ports.filter(port => port.direction === "input").map(port => this.ports.get(port.id)!));
    orderChildren(this.outputs, ports.filter(port => port.direction === "output").map(port => this.ports.get(port.id)!));
    this.slots.update(node.blocks, slots, schema, selection, view);
    const blocks = Object.values(node.blocks).flat();
    this.blockOverflow.hidden = blocks.length <= 2;
    setText(this.blockOverflow, `+${Math.max(0, blocks.length - 2)} more`);
    this.blockOverflow.title = blocks.map(block => getSchemaIndex(schema).block(block.type)?.label ?? block.type).join(", ");
  }
}
