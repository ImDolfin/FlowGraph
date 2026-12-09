import { ARIA_ATTRIBUTE, ARIA_ROLE, HTML_TAG, INPUT_TYPE } from "../ui/runtime-values.js";
import { ELEMENT_KIND } from "../../contracts/index.js";
import type { DocumentSnapshot } from "../../application/index.js";
import { getSchemaIndex } from "../../model/index.js";
import { nodePresentation } from "./presentation.js";
import { element } from "../ui/dom.js";
import { GRAPH_ACTIONS } from "./commands.js";
import { GRAPH_DOM_ATTRIBUTES, GRAPH_DOM_CLASSES } from "./dom-hooks.js";

/** Owns stable navigation controls and only rebuilds choices when their source changes. */
export class GraphNavigationToolbar {
  readonly element: HTMLElement;
  readonly filter: HTMLInputElement;
  readonly picker: HTMLSelectElement;
  readonly connectionType: HTMLSelectElement;
  private documentState: unknown;
  private schemaState: unknown;
  private query: string | undefined;
  private primaryId: string | undefined;
  private readonly buttons = new Map<string, HTMLButtonElement>();

  constructor(document: Document) {
    this.element = element(document, HTML_TAG.div, GRAPH_DOM_CLASSES.controls);
    this.element.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.toolbar);
    this.element.setAttribute(ARIA_ATTRIBUTE.label, "Graph controls");

    const button = (label: string, action: string) => {
      const value = element(document, HTML_TAG.button);
      value.type = INPUT_TYPE.button;
      value.textContent = label;
      value.setAttribute(GRAPH_DOM_ATTRIBUTES.action, action);
      this.buttons.set(action, value);
      return value;
    };

    this.element.append(
      button("Add node", GRAPH_ACTIONS.addNode),
      button("Fit all", GRAPH_ACTIONS.fitAll),
      button("Fit selection", GRAPH_ACTIONS.fitSelection),
      button("Back", GRAPH_ACTIONS.back),
      button("Forward", GRAPH_ACTIONS.forward),
    );

    this.filter = element(document, HTML_TAG.input);
    this.filter.type = INPUT_TYPE.search;
    this.filter.placeholder = "Find node";
    this.filter.setAttribute(ARIA_ATTRIBUTE.label, "Find node");
    this.picker = element(document, HTML_TAG.select);
    this.picker.setAttribute(ARIA_ATTRIBUTE.label, "Graph node");
    this.connectionType = element(document, HTML_TAG.select);
    this.connectionType.setAttribute(ARIA_ATTRIBUTE.label, "Connection type");
    this.element.append(
      this.filter,
      this.picker,
      button("Jump", GRAPH_ACTIONS.jump),
      this.connectionType,
      button("Reconnect", GRAPH_ACTIONS.reconnect),
      button("↺", GRAPH_ACTIONS.resetConnectionPosition),
      button("Delete", GRAPH_ACTIONS.deleteSelection),
    );

    this.buttons.get(GRAPH_ACTIONS.reconnect)!.setAttribute(ARIA_ATTRIBUTE.label, "Reconnect selected connection");
    this.buttons.get(GRAPH_ACTIONS.resetConnectionPosition)!.setAttribute(ARIA_ATTRIBUTE.label, "Reset link position");
    this.buttons.get(GRAPH_ACTIONS.resetConnectionPosition)!.title = "Reset link position";
  }

  update(snapshot: DocumentSnapshot, enabled: (action: string) => boolean): void {
    const document = this.element.ownerDocument;
    const selected = this.picker.value,
      query = this.filter.value.toLocaleLowerCase();
    if (this.documentState !== snapshot.document || this.schemaState !== snapshot.schema || this.query !== query) {
      this.picker.replaceChildren();
      const definitions = getSchemaIndex(snapshot.schema);
      for (const node of snapshot.document.nodes) {
        const title = nodePresentation(node, definitions.node(node.type)).title;
        if (!title.toLocaleLowerCase().includes(query)) {
          continue;
        }

        const option = element(document, HTML_TAG.option);
        option.value = node.id;
        option.textContent = title;
        this.picker.append(option);
      }

      this.documentState = snapshot.document;
      this.query = query;
    }

    const primaryId = snapshot.selection.primary?.kind === ELEMENT_KIND.node ? snapshot.selection.primary.id : undefined;
    // Keep the user's picker choice until selection moves to a different primary node.
    const desired = primaryId !== this.primaryId && primaryId !== undefined ? primaryId : selected;
    if ([...this.picker.options].some((option) => option.value === desired)) {
      this.picker.value = desired;
    }

    this.primaryId = primaryId;
    this.picker.disabled = this.picker.options.length === 0;

    for (const [action, button] of this.buttons) {
      button.disabled = !enabled(action);
    }

    if (this.schemaState !== snapshot.schema) {
      this.updateConnectionTypes(snapshot.schema, document);
    }
  }

  private updateConnectionTypes(schema: DocumentSnapshot["schema"], document: Document): void {
    const type = this.connectionType.value;
    this.connectionType.replaceChildren();
    for (const definition of schema.connections) {
      const option = element(document, HTML_TAG.option);
      option.value = definition.type;
      option.textContent = definition.label;
      this.connectionType.append(option);
    }

    if ([...this.connectionType.options].some((option) => option.value === type)) {
      this.connectionType.value = type;
    }

    this.connectionType.disabled = this.connectionType.options.length === 0;
    this.schemaState = schema;
  }
}
