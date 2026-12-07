import type { EditorSelection, NodeDocument, Point } from "../../contracts/document.js";
import type { BlockSlotSchema, EditorSchema } from "../../contracts/schema.js";
import { feedbackFor, nodePresentation, presentationValue, selected } from "../presentation.js";
import { BlockSlots } from "./block-slots.js";
import { orderChildren, setText } from "./dom.js";
import type { GraphRenderView, RenderPort } from "./types.js";
import { getSchemaIndex } from "../../core/indexes.js";

const labelGraphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : undefined;

function abbreviatedPortLabel(value: string): string {
  const first = labelGraphemes ? labelGraphemes.segment(value)[Symbol.iterator]().next().value?.segment : Array.from(value)[0];
  return `${first ?? ""}..`;
}

/** One keyed card; content updates retain its element and unchanged port controls. */
export class NodeCard {
  readonly element: HTMLElement;
  /** Content signature used to retire cached measurements when card geometry can change. */
  get measureKey(): string { return `${this.contentKey}:${this.expandedPorts}`; }
  /** Instance UI state; no authored value or history entry is changed. */
  get portsExpanded(): boolean { return this.expandedPorts; }
  private contentKey = "";
  private expandedPorts: boolean;
  private layoutQueued = false;
  private labelPresentationQueued = false;
  private readonly portLabelsToggle: HTMLButtonElement;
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
  private readonly portRows = new Map<string, HTMLElement>();
  private readonly portLabels = new Map<string, { readonly short: HTMLElement; readonly full: HTMLElement }>();

  constructor(private readonly document: Document, id: string, private readonly onLayoutChange?: () => void, portsExpanded = false, private readonly onLabelPresentationChange?: () => void) {
    this.expandedPorts = portsExpanded;
    this.element = document.createElement("article"); this.element.className = "fg-node"; this.element.dataset.nodeId = id; this.element.dataset.graphNode = "";
    this.element.tabIndex = 0; this.element.setAttribute("role", "group");
    this.element.dataset.portsExpanded = String(portsExpanded);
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
    this.portLabelsToggle = document.createElement("button"); this.portLabelsToggle.type = "button"; this.portLabelsToggle.className = "fg-port-label-toggle"; this.portLabelsToggle.dataset.nodePortToggle = "";
    this.portLabelsToggle.setAttribute("aria-expanded", String(portsExpanded)); this.portLabelsToggle.textContent = portsExpanded ? "▾" : "▸";
    this.portLabelsToggle.addEventListener("click", event => { event.stopPropagation(); this.togglePorts(); });
    titleLine.append(this.feedbackDot, this.title, this.portLabelsToggle); titleStack.append(titleLine, this.identity); header.append(titleStack);
    this.body = document.createElement("div"); this.body.className = "fg-node-body";
    this.slots = new BlockSlots(document, { kind: "node", id });
    this.main = document.createElement("div"); this.main.className = "fg-node-main";
    this.main.append(this.badges, this.slots.element, this.blockOverflow, this.subtitle);
    this.body.append(this.inputs, this.main, this.outputs);
    this.element.append(header, this.body, this.feedback);
  }

  /** Expands or folds every port label while retaining all keyed port buttons. */
  togglePorts(): void {
    this.expandedPorts = !this.expandedPorts;
    this.element.dataset.portsExpanded = String(this.expandedPorts);
    this.portLabelsToggle.setAttribute("aria-expanded", String(this.expandedPorts));
    this.portLabelsToggle.textContent = this.expandedPorts ? "▾" : "▸";
    this.updateToggleLabel(); this.notifyLayoutChange();
  }

  update(node: NodeDocument, schema: EditorSchema, selection: EditorSelection, position: Point, ports: readonly RenderPort[], slots: readonly BlockSlotSchema[], view: GraphRenderView): void {
    const definition = getSchemaIndex(schema).node(node.type);
    const display = nodePresentation(node, definition);
    const transform = `translate(${position.x}px, ${position.y}px)`;
    if (this.element.style.transform !== transform) this.element.style.transform = transform;
    const displayedId = definition?.appearance?.identity ? presentationValue(node, definition.appearance.identity) : undefined;
    setText(this.title, display.title); setText(this.identity, typeof displayedId === "string" && displayedId ? displayedId : node.id); setText(this.subtitle, display.subtitle);
    this.subtitle.hidden = !display.subtitle;
    const hasContent = Boolean(display.subtitle)
      || display.badges.length > 0
      || Object.values(node.blocks).some(blocks => blocks.length > 0);
    this.main.hidden = !hasContent && display.badges.length === 0;
    const outputCount = ports.filter(port => port.direction === "output").length;
    this.element.classList.toggle("fg-node--compact", !hasContent);
    this.element.classList.toggle("fg-node--terminal", !hasContent && outputCount === 0);
    this.body.classList.toggle("fg-node-body--no-outputs", outputCount === 0);
    this.outputs.hidden = outputCount === 0;
    this.inputs.hidden = !ports.some(port => port.direction === "input");
    this.portLabelsToggle.hidden = ports.length === 0;
    this.updateToggleLabel();
    this.body.classList.toggle("fg-node-body--no-inputs", this.inputs.hidden);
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
    this.contentKey = JSON.stringify([content, definition, ports, slots, feedback]);
    this.element.dataset.tone = feedback.tone; this.feedback.hidden = feedback.labels.length === 0;
    setText(this.feedback, feedback.labels.join(" · ")); this.feedback.title = feedback.labels.join(" · ");
    this.feedbackDot.hidden = feedback.labels.length === 0; this.feedbackDot.dataset.tone = feedback.tone;
    this.feedbackDot.title = feedback.labels.join(" · "); this.feedbackDot.setAttribute("aria-label", this.feedbackDot.title);
    const portIds = new Set(ports.map(port => port.id));
    for (const id of this.ports.keys()) if (!portIds.has(id)) { this.portRows.get(id)?.remove(); this.ports.delete(id); this.portRows.delete(id); this.portLabels.delete(id); }
    for (const port of ports) {
      let element = this.ports.get(port.id);
      if (!element) {
        element = this.document.createElement("button"); element.type = "button"; element.className = "fg-port";
        element.dataset.portId = port.id; this.ports.set(port.id, element);
        const row = this.document.createElement("div"); row.className = "fg-port-row"; this.portRows.set(port.id, row);
        const label = this.document.createElement("span"); label.className = "fg-port-label"; label.dataset.portLabel = port.id; label.setAttribute("aria-hidden", "true");
        const short = this.document.createElement("span"); short.className = "fg-port-label-short";
        const full = this.document.createElement("span"); full.className = "fg-port-label-full";
        label.append(short, full); this.portLabels.set(port.id, { short, full });
        const button = element;
        label.addEventListener("pointerdown", event => event.stopPropagation());
        label.addEventListener("click", event => { event.stopPropagation(); button.focus({ preventScroll: true }); });
        for (const type of ["pointerenter", "pointerleave", "focusin", "focusout"]) row.addEventListener(type, () => this.notifyLabelPresentationChange());
        row.append(element, label);
        (port.direction === "input" ? this.inputs : this.outputs).append(row);
      }
      element.dataset.portDirection = port.direction; element.dataset.unsupported = String(Boolean(port.unsupported));
      this.portRows.get(port.id)!.dataset.portDirection = port.direction;
      element.disabled = Boolean(port.unsupported);
      const label = this.portLabels.get(port.id)!;
      setText(label.short, abbreviatedPortLabel(port.label)); setText(label.full, port.label);
      element.title = `${port.direction === "input" ? "Input" : "Output"}: ${port.label}`;
      element.setAttribute("aria-label", `${port.direction === "input" ? "Input" : "Output"} ${port.label} on ${display.title}`);
      element.classList.toggle("is-pending-source", view.pendingConnection?.source.nodeId === node.id && view.pendingConnection.source.portId === port.id);
    }
    orderChildren(this.inputs, ports.filter(port => port.direction === "input").map(port => this.portRows.get(port.id)!));
    orderChildren(this.outputs, ports.filter(port => port.direction === "output").map(port => this.portRows.get(port.id)!));
    this.slots.update(node.blocks, slots, schema, selection, view);
    const blocks = Object.values(node.blocks).flat();
    this.blockOverflow.hidden = blocks.length <= 2;
    setText(this.blockOverflow, `+${Math.max(0, blocks.length - 2)} more`);
    this.blockOverflow.title = blocks.map(block => getSchemaIndex(schema).block(block.type)?.label ?? block.type).join(", ");
  }

  private updateToggleLabel(): void {
    const label = `${this.expandedPorts ? "Fold" : "Expand"} port labels on ${this.title.textContent ?? "node"}`;
    this.portLabelsToggle.setAttribute("aria-label", label); this.portLabelsToggle.title = label;
  }

  private notifyLayoutChange(): void {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    queueMicrotask(() => { this.layoutQueued = false; if (this.element.isConnected) this.onLayoutChange?.(); });
  }

  private notifyLabelPresentationChange(): void {
    if (!this.onLabelPresentationChange || this.labelPresentationQueued) return;
    this.labelPresentationQueued = true;
    queueMicrotask(() => { this.labelPresentationQueued = false; if (this.element.isConnected) this.onLabelPresentationChange?.(); });
  }
}
