import { ARIA_ATTRIBUTE, ARIA_ROLE, DOM_EVENT, HTML_TAG, INPUT_TYPE, TAB_INDEX } from "../../ui/runtime-values.js";
import { ELEMENT_KIND, type EditorSelection, type NodeDocument, type Point } from "../../contracts/document.js";
import { PORT_DIRECTION, type BlockSlotSchema, type EditorSchema, type NodeSchema } from "../../contracts/schema.js";
import {
  GRAPH_VISIBLE_BLOCK_LIMIT,
  feedbackFor,
  nodePresentation,
  presentationValue,
  selected,
  type NodePresentation,
  type GraphBadge,
} from "../presentation.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES, GRAPH_STYLE_PROPERTIES } from "../dom-hooks.js";
import { BlockSlots } from "./block-slots.js";
import { orderChildren, setText } from "./dom.js";
import type { GraphRenderView, RenderPort } from "./types.js";
import { getSchemaIndex } from "../../core/indexes.js";

const VISIBLE_BADGE_LIMIT = 2;
const labelGraphemes =
  typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : undefined;

function abbreviatedPortLabel(value: string): string {
  const first = labelGraphemes
    ? labelGraphemes.segment(value)[Symbol.iterator]().next().value?.segment
    : Array.from(value)[0];
  return `${first ?? ""}..`;
}

/** One keyed card; content updates retain its element and unchanged port controls. */
export class NodeCard {
  readonly element: HTMLElement;
  /** Content signature used to retire cached measurements when card geometry can change. */
  get measureKey(): string {
    return `${this.contentKey}:${this.expandedPorts}`;
  }

  /** Instance UI state; no authored value or history entry is changed. */
  get portsExpanded(): boolean {
    return this.expandedPorts;
  }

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

  constructor(
    private readonly document: Document,
    id: string,
    private readonly onLayoutChange?: () => void,
    portsExpanded = false,
    private readonly onLabelPresentationChange?: () => void,
  ) {
    this.expandedPorts = portsExpanded;
    this.element = document.createElement(HTML_TAG.article);
    this.element.className = GRAPH_DOM_CLASSES.node;
    this.element.setAttribute(GRAPH_DOM_ATTRIBUTES.nodeId, id);
    this.element.dataset.graphNode = "";
    this.element.tabIndex = TAB_INDEX.inOrder;
    this.element.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.group);
    this.element.setAttribute(GRAPH_DOM_ATTRIBUTES.portsExpanded, String(portsExpanded));

    const header = document.createElement(HTML_TAG.header);
    header.className = GRAPH_DOM_CLASSES.nodeHeader;
    const titleStack = document.createElement(HTML_TAG.div);
    titleStack.className = GRAPH_DOM_CLASSES.nodeTitle;
    const titleLine = document.createElement(HTML_TAG.div);
    titleLine.className = GRAPH_DOM_CLASSES.nodeTitleLine;
    this.title = document.createElement(HTML_TAG.strong);
    this.title.dataset.nodeTitle = "";
    this.identity = document.createElement(HTML_TAG.span);
    this.identity.className = GRAPH_DOM_CLASSES.nodeIdentity;
    this.feedbackDot = document.createElement(HTML_TAG.span);
    this.feedbackDot.className = GRAPH_DOM_CLASSES.nodeFeedbackDot;
    this.feedbackDot.hidden = true;
    const content = this.createContentElements();
    this.subtitle = content.subtitle;
    this.badges = content.badges;
    this.blockOverflow = content.blockOverflow;
    this.feedback = content.feedback;
    this.inputs = content.inputs;
    this.outputs = content.outputs;
    this.portLabelsToggle = this.createPortToggle(portsExpanded);
    titleLine.append(this.feedbackDot, this.title, this.portLabelsToggle);
    titleStack.append(titleLine, this.identity);
    header.append(titleStack);
    this.body = document.createElement(HTML_TAG.div);
    this.body.className = GRAPH_DOM_CLASSES.nodeBody;
    this.slots = new BlockSlots(document, { kind: ELEMENT_KIND.node, id });
    this.main = document.createElement(HTML_TAG.div);
    this.main.className = GRAPH_DOM_CLASSES.nodeMain;
    this.main.append(this.badges, this.slots.element, this.blockOverflow, this.subtitle);
    this.body.append(this.inputs, this.main, this.outputs);
    this.element.append(header, this.body, this.feedback);
  }

  /** Expands or folds every port label while retaining all keyed port buttons. */
  togglePorts(): void {
    this.expandedPorts = !this.expandedPorts;
    this.element.setAttribute(GRAPH_DOM_ATTRIBUTES.portsExpanded, String(this.expandedPorts));
    this.portLabelsToggle.setAttribute(ARIA_ATTRIBUTE.expanded, String(this.expandedPorts));
    this.portLabelsToggle.textContent = this.expandedPorts ? "▾" : "▸";
    this.updateToggleLabel();
    this.notifyLayoutChange();
  }

  update(
    node: NodeDocument,
    schema: EditorSchema,
    selection: EditorSelection,
    position: Point,
    ports: readonly RenderPort[],
    slots: readonly BlockSlotSchema[],
    view: GraphRenderView,
  ): void {
    const definition = getSchemaIndex(schema).node(node.type);
    const display = nodePresentation(node, definition);

    this.updateTitle(node, definition, display, position);
    this.updateLayout(node, definition, display, ports);
    this.updateState(node, selection, view, display);
    this.updateBadges(display.badges);
    this.updateFeedback(node, definition, ports, slots, view);

    this.updatePorts(node, ports, display.title, view);
    this.slots.update(node.blocks, slots, schema, selection, view);
    this.updateBlockOverflow(node, schema);
  }

  private createContentElements() {
    const subtitle = this.document.createElement(HTML_TAG.div);
    subtitle.className = GRAPH_DOM_CLASSES.nodeSubtitle;
    subtitle.dataset.nodeSubtitle = "";
    const badges = this.document.createElement(HTML_TAG.div);
    badges.className = GRAPH_DOM_CLASSES.nodeBadges;
    const blockOverflow = this.document.createElement(HTML_TAG.small);
    blockOverflow.className = GRAPH_DOM_CLASSES.nodeBlockOverflow;
    blockOverflow.dataset.blockOverflow = "";
    const feedback = this.document.createElement(HTML_TAG.div);
    feedback.className = GRAPH_DOM_CLASSES.nodeFeedback;
    const inputs = this.document.createElement(HTML_TAG.div);
    inputs.className = GRAPH_DOM_CLASSES.inputs;
    const outputs = this.document.createElement(HTML_TAG.div);
    outputs.className = GRAPH_DOM_CLASSES.outputs;

    return { subtitle, badges, blockOverflow, feedback, inputs, outputs };
  }

  private createPortToggle(portsExpanded: boolean): HTMLButtonElement {
    const toggle = this.document.createElement(HTML_TAG.button);
    toggle.type = INPUT_TYPE.button;
    toggle.className = GRAPH_DOM_CLASSES.portLabelToggle;
    toggle.dataset.nodePortToggle = "";
    toggle.setAttribute(ARIA_ATTRIBUTE.expanded, String(portsExpanded));
    toggle.textContent = portsExpanded ? "▾" : "▸";
    toggle.addEventListener(DOM_EVENT.click, (event) => {
      event.stopPropagation();
      this.togglePorts();
    });

    return toggle;
  }

  private updateTitle(
    node: NodeDocument,
    definition: NodeSchema | undefined,
    display: NodePresentation,
    position: Point,
  ): void {
    const transform = `translate(${position.x}px, ${position.y}px)`;
    if (this.element.style.transform !== transform) {
      this.element.style.transform = transform;
    }

    const displayedId = definition?.appearance?.identity
      ? presentationValue(node, definition.appearance.identity)
      : undefined;
    setText(this.title, display.title);
    setText(this.identity, typeof displayedId === "string" && displayedId ? displayedId : node.id);
    setText(this.subtitle, display.subtitle);
    this.subtitle.hidden = !display.subtitle;
  }

  private updateLayout(
    node: NodeDocument,
    definition: NodeSchema | undefined,
    display: NodePresentation,
    ports: readonly RenderPort[],
  ): void {
    const hasContent =
      Boolean(display.subtitle) ||
      display.badges.length > 0 ||
      Object.values(node.blocks).some((blocks) => blocks.length > 0);
    this.main.hidden = !hasContent && display.badges.length === 0;
    const outputCount = ports.filter((port) => port.direction === PORT_DIRECTION.output).length;
    this.element.classList.toggle(GRAPH_DOM_CLASSES.compactNode, !hasContent);
    this.element.classList.toggle(GRAPH_DOM_CLASSES.terminalNode, !hasContent && outputCount === 0);
    this.body.classList.toggle(GRAPH_DOM_CLASSES.nodeWithoutOutputs, outputCount === 0);
    this.outputs.hidden = outputCount === 0;
    this.inputs.hidden = !ports.some((port) => port.direction === PORT_DIRECTION.input);
    this.portLabelsToggle.hidden = ports.length === 0;
    this.updateToggleLabel();
    this.body.classList.toggle(GRAPH_DOM_CLASSES.nodeWithoutInputs, this.inputs.hidden);

    this.element.setAttribute(ARIA_ATTRIBUTE.label, `Node ${display.title}`);
    this.element.setAttribute(GRAPH_DOM_ATTRIBUTES.unsupported, String(!definition));
  }

  private updateState(
    node: NodeDocument,
    selection: EditorSelection,
    view: GraphRenderView,
    display: NodePresentation,
  ): void {
    const primary = selection.primary;
    const ownsPrimaryBlock =
      primary?.kind === ELEMENT_KIND.block &&
      Object.values(node.blocks).some((blocks) => blocks.some((block) => block.id === primary.id));
    this.element.classList.toggle(
      GRAPH_DOM_CLASSES.selected,
      primary
        ? (primary.kind === ELEMENT_KIND.node && primary.id === node.id) || ownsPrimaryBlock
        : selected(selection, { kind: ELEMENT_KIND.node, id: node.id }),
    );
    this.element.classList.toggle(GRAPH_DOM_CLASSES.marked, view.markedNodeIds?.includes(node.id) ?? false);

    this.element.classList.toggle(GRAPH_DOM_CLASSES.coloredNode, Boolean(display.color));
    if (display.color) {
      this.element.style.setProperty(GRAPH_STYLE_PROPERTIES.nodeAccent, display.color);
    } else {
      this.element.style.removeProperty(GRAPH_STYLE_PROPERTIES.nodeAccent);
    }
  }

  private updateBadges(badges: readonly GraphBadge[]): void {
    const badgeLabels = badges.slice(0, VISIBLE_BADGE_LIMIT);
    const overflowCount = badges.length - badgeLabels.length;
    while (this.badges.childElementCount > badgeLabels.length + (overflowCount > 0 ? 1 : 0)) {
      this.badges.lastElementChild!.remove();
    }

    badgeLabels.forEach((badge, index) => {
      let element = this.badges.children[index] as HTMLElement | undefined;
      if (!element) {
        element = this.document.createElement(HTML_TAG.span);
        this.badges.append(element);
      }

      element.setAttribute(GRAPH_DOM_ATTRIBUTES.nodeBadge, "");
      setText(element, badge.label);
      element.title = badge.description;
    });

    if (overflowCount > 0) {
      let overflow = this.badges.children[VISIBLE_BADGE_LIMIT] as HTMLElement | undefined;
      if (!overflow) {
        overflow = this.document.createElement(HTML_TAG.span);
        this.badges.append(overflow);
      }

      overflow.removeAttribute(GRAPH_DOM_ATTRIBUTES.nodeBadge);
      setText(overflow, `+${overflowCount} more`);
      overflow.title = badges.map((badge) => badge.description).join(", ");
    }

    this.badges.hidden = badges.length === 0;
  }

  private updateFeedback(
    node: NodeDocument,
    definition: NodeSchema | undefined,
    ports: readonly RenderPort[],
    slots: readonly BlockSlotSchema[],
    view: GraphRenderView,
  ): void {
    const feedback = feedbackFor({ kind: ELEMENT_KIND.node, id: node.id }, view.annotations, view.diagnostics, view.feedback);
    const { position: _position, ...content } = node;
    void _position;
    this.contentKey = JSON.stringify([content, definition, ports, slots, feedback]);

    this.element.setAttribute(GRAPH_DOM_ATTRIBUTES.tone, feedback.tone);
    this.feedback.hidden = feedback.labels.length === 0;
    setText(this.feedback, feedback.labels.join(" · "));
    this.feedback.title = feedback.labels.join(" · ");

    this.feedbackDot.hidden = feedback.labels.length === 0;
    this.feedbackDot.setAttribute(GRAPH_DOM_ATTRIBUTES.tone, feedback.tone);
    this.feedbackDot.title = feedback.labels.join(" · ");
    this.feedbackDot.setAttribute(ARIA_ATTRIBUTE.label, this.feedbackDot.title);
  }

  private prunePorts(ports: readonly RenderPort[]): void {
    const portIds = new Set(ports.map((port) => port.id));
    for (const id of this.ports.keys()) {
      if (!portIds.has(id)) {
        this.portRows.get(id)?.remove();
        this.ports.delete(id);
        this.portRows.delete(id);
        this.portLabels.delete(id);
      }
    }
  }

  private portElement(port: RenderPort): HTMLButtonElement {
    let element = this.ports.get(port.id);
    if (!element) {
      element = this.document.createElement(HTML_TAG.button);
      element.type = INPUT_TYPE.button;
      element.className = GRAPH_DOM_CLASSES.port;
      element.setAttribute(GRAPH_DOM_ATTRIBUTES.portId, port.id);
      this.ports.set(port.id, element);
      const row = this.document.createElement(HTML_TAG.div);
      row.className = GRAPH_DOM_CLASSES.portRow;
      this.portRows.set(port.id, row);
      const label = this.document.createElement(HTML_TAG.span);
      label.className = GRAPH_DOM_CLASSES.portLabel;
      label.dataset.portLabel = port.id;
      label.setAttribute(ARIA_ATTRIBUTE.hidden, "true");
      const short = this.document.createElement(HTML_TAG.span);
      short.className = GRAPH_DOM_CLASSES.portLabelShort;
      const full = this.document.createElement(HTML_TAG.span);
      full.className = GRAPH_DOM_CLASSES.portLabelFull;
      label.append(short, full);
      this.portLabels.set(port.id, { short, full });
      const button = element;
      label.addEventListener(DOM_EVENT.pointerDown, (event) => event.stopPropagation());
      label.addEventListener(DOM_EVENT.click, (event) => {
        event.stopPropagation();
        button.focus({ preventScroll: true });
      });
      for (const type of [DOM_EVENT.pointerEnter, DOM_EVENT.pointerLeave, DOM_EVENT.focusIn, DOM_EVENT.focusOut]) {
        row.addEventListener(type, () => this.notifyLabelPresentationChange());
      }

      row.append(element, label);
      (port.direction === PORT_DIRECTION.input ? this.inputs : this.outputs).append(row);
    }

    return element;
  }

  private updatePort(
    element: HTMLButtonElement,
    port: RenderPort,
    node: NodeDocument,
    title: string,
    view: GraphRenderView,
  ): void {
    element.setAttribute(GRAPH_DOM_ATTRIBUTES.portDirection, port.direction);
    element.setAttribute(GRAPH_DOM_ATTRIBUTES.unsupported, String(Boolean(port.unsupported)));
    this.portRows.get(port.id)!.setAttribute(GRAPH_DOM_ATTRIBUTES.portDirection, port.direction);
    element.disabled = Boolean(port.unsupported);

    const label = this.portLabels.get(port.id)!;
    setText(label.short, abbreviatedPortLabel(port.label));
    setText(label.full, port.label);
    const directionLabel = port.direction === PORT_DIRECTION.input ? "Input" : "Output";
    element.title = `${directionLabel}: ${port.label}`;
    element.setAttribute(ARIA_ATTRIBUTE.label, `${directionLabel} ${port.label} on ${title}`);
    element.classList.toggle(
      GRAPH_DOM_CLASSES.pendingSource,
      view.pendingConnection?.source.nodeId === node.id && view.pendingConnection.source.portId === port.id,
    );
  }

  private updatePorts(node: NodeDocument, ports: readonly RenderPort[], title: string, view: GraphRenderView): void {
    this.prunePorts(ports);
    for (const port of ports) {
      this.updatePort(this.portElement(port), port, node, title, view);
    }

    orderChildren(
      this.inputs,
      ports.filter((port) => port.direction === PORT_DIRECTION.input).map((port) => this.portRows.get(port.id)!),
    );
    orderChildren(
      this.outputs,
      ports.filter((port) => port.direction === PORT_DIRECTION.output).map((port) => this.portRows.get(port.id)!),
    );
  }

  private updateBlockOverflow(node: NodeDocument, schema: EditorSchema): void {
    const blocks = Object.values(node.blocks).flat();
    const overflowCount = Math.max(0, blocks.length - GRAPH_VISIBLE_BLOCK_LIMIT);
    this.blockOverflow.hidden = overflowCount === 0;
    setText(this.blockOverflow, `+${overflowCount} more`);
    this.blockOverflow.title = blocks
      .map((block) => getSchemaIndex(schema).block(block.type)?.label ?? block.type)
      .join(", ");
  }

  private updateToggleLabel(): void {
    const label = `${this.expandedPorts ? "Fold" : "Expand"} port labels on ${this.title.textContent ?? "node"}`;
    this.portLabelsToggle.setAttribute(ARIA_ATTRIBUTE.label, label);
    this.portLabelsToggle.title = label;
  }

  private notifyLayoutChange(): void {
    if (this.layoutQueued) {
      return;
    }

    this.layoutQueued = true;
    queueMicrotask(() => {
      this.layoutQueued = false;
      if (this.element.isConnected) {
        this.onLayoutChange?.();
      }
    });
  }

  private notifyLabelPresentationChange(): void {
    if (!this.onLabelPresentationChange || this.labelPresentationQueued) {
      return;
    }

    this.labelPresentationQueued = true;
    queueMicrotask(() => {
      this.labelPresentationQueued = false;
      if (this.element.isConnected) {
        this.onLabelPresentationChange?.();
      }
    });
  }
}
