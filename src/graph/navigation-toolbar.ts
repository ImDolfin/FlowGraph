import type { DocumentSnapshot } from "../editing/types.js";
import { getSchemaIndex } from "../core/indexes.js";
import { nodePresentation } from "./presentation.js";
import { element } from "../ui/dom.js";

/** Owns stable navigation controls and only rebuilds choices when their source changes. */
export class GraphNavigationToolbar {
  readonly element: HTMLElement;
  readonly filter: HTMLInputElement;
  readonly picker: HTMLSelectElement;
  readonly connectionType: HTMLSelectElement;
  private documentState: unknown;
  private schemaState: unknown;
  private query = "\0";
  private primaryId: string | undefined;
  private readonly buttons = new Map<string, HTMLButtonElement>();

  constructor(document: Document) {
    this.element = element(document, "div", "fg-graph-controls");
    this.element.setAttribute("role", "toolbar");
    this.element.setAttribute("aria-label", "Graph controls");

    const button = (label: string, action: string) => {
      const value = element(document, "button");
      value.type = "button";
      value.textContent = label;
      value.dataset.graphAction = action;
      this.buttons.set(action, value);
      return value;
    };

    this.element.append(
      button("Add node", "add-node"),
      button("Fit all", "fit-all"),
      button("Fit selection", "fit-selection"),
      button("Back", "back"),
      button("Forward", "forward"),
    );

    this.filter = element(document, "input");
    this.filter.type = "search";
    this.filter.placeholder = "Find node";
    this.filter.setAttribute("aria-label", "Find node");
    this.picker = element(document, "select");
    this.picker.setAttribute("aria-label", "Graph node");
    this.connectionType = element(document, "select");
    this.connectionType.setAttribute("aria-label", "Connection type");
    this.element.append(
      this.filter,
      this.picker,
      button("Jump", "jump"),
      this.connectionType,
      button("Reconnect", "reconnect"),
      button("↺", "reset-connection-position"),
      button("Delete", "delete-selection"),
    );

    this.buttons.get("reconnect")!.setAttribute("aria-label", "Reconnect selected connection");
    this.buttons.get("reset-connection-position")!.setAttribute("aria-label", "Reset link position");
    this.buttons.get("reset-connection-position")!.title = "Reset link position";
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

        const option = element(document, "option");
        option.value = node.id;
        option.textContent = title;
        this.picker.append(option);
      }

      this.documentState = snapshot.document;
      this.query = query;
    }

    const primaryId = snapshot.selection.primary?.kind === "node" ? snapshot.selection.primary.id : undefined;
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
      const option = element(document, "option");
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
