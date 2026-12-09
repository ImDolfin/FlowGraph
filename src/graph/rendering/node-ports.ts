import { ARIA_ATTRIBUTE, DOM_EVENT, HTML_TAG, INPUT_TYPE } from "../../ui/runtime-values.js";
import type { NodeDocument } from "../../contracts/document.js";
import { PORT_DIRECTION } from "../../contracts/schema.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES } from "../dom-hooks.js";
import { orderChildren, setText } from "./dom.js";
import type { GraphRenderView, RenderPort } from "./types.js";

const labelGraphemes =
  typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : undefined;

function abbreviatedPortLabel(value: string): string {
  const first = labelGraphemes ? labelGraphemes.segment(value)[Symbol.iterator]().next().value?.segment : Array.from(value)[0];
  return `${first ?? ""}..`;
}

/** Retains one node card?s port controls and label presentation. */
export class NodePorts {
  private readonly ports = new Map<string, HTMLButtonElement>();
  private readonly portRows = new Map<string, HTMLElement>();
  private readonly portLabels = new Map<string, { readonly short: HTMLElement; readonly full: HTMLElement }>();

  /** Binds the input and output rails and the label presentation callback. */
  constructor(
    private readonly document: Document,
    private readonly inputs: HTMLElement,
    private readonly outputs: HTMLElement,
    private readonly notifyLabelPresentationChange: () => void,
  ) {}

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
      // The label focuses its port without starting a drag on the canvas.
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

  /** Reconciles retained port controls and labels in their authored order. */
  update(node: NodeDocument, ports: readonly RenderPort[], title: string, view: GraphRenderView): void {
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
}
