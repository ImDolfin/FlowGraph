import { element as createElement } from "../ui/dom.js";
import { GRAPH_GRID_SIZE_OPTIONS, LIST_VISIBLE_ROW_OPTIONS } from "./preferences.js";

/** Builds owned toolbar controls; dispatch belongs to the command registry. */
export function createWorkbenchToolbar(document: Document) {
  return new WorkbenchToolbarBuilder(document).create();
}

class WorkbenchToolbarBuilder {
  constructor(private readonly document: Document) {}

  /** Creates the toolbar and its independently addressable controls. */
  create() {
    const toolbar = this.element("div", "toolbar");
    toolbar.setAttribute("data-toolbar", "");
    toolbar.setAttribute("role", "toolbar");
    toolbar.setAttribute("aria-label", "Workspace controls");
    const controls = this.createControls();
    const observationStatus = this.element("span");
    observationStatus.hidden = true;
    observationStatus.dataset.observationStatus = "";
    observationStatus.setAttribute("role", "status");

    toolbar.append(
      this.toolbarStart(),
      controls.toolbarControls,
      this.iconButton("−", "Collapse toolbar", "collapse-toolbar"),
      observationStatus,
    );

    return { toolbar, ...controls, observationStatus };
  }

  private createControls() {
    const toolbarControls = this.element("div", "toolbar-group");
    const undoButton = this.iconButton("↶", "Undo", "undo");
    const redoButton = this.iconButton("↷", "Redo", "redo");
    const toggles = this.element("div", "toolbar-group");
    toggles.setAttribute("aria-label", "Panels");
    const { details, ...preferences } = this.createOptions();

    toolbarControls.append(
      details,
      this.iconButton("⊕", "Add node", "add-node"),
      undoButton,
      redoButton,
      this.iconButton("▣", "Copy selection", "copy"),
      this.iconButton("▧", "Paste selection", "paste"),
      this.iconButton("◆", "Mark selection", "mark"),
      toggles,
    );

    return { toolbarControls, undoButton, redoButton, toggles, ...preferences };
  }

  private createOptions() {
    const optionsMenu = this.menu("⚙");
    optionsMenu.details.querySelector("summary")!.setAttribute("aria-label", "Workspace Options");
    optionsMenu.details.querySelector("summary")!.title = "Workspace Options";
    const title = this.element("strong");
    title.textContent = "Workspace Options";
    const graph = this.fieldset("Graph");
    const controls = this.fieldset("Interface");
    optionsMenu.body.append(title, graph, controls);

    const graphPreferences = this.graphPreferences(graph);
    const interfacePreferences = this.interfacePreferences(controls);
    optionsMenu.body.append(
      this.button("Reset panel layout", "reset-layout"),
      this.button("Restore default panels", "restore-visibility"),
      this.button("Clear recent additions", "clear-recent"),
    );

    return { details: optionsMenu.details, ...graphPreferences, ...interfacePreferences };
  }

  private graphPreferences(parent: HTMLElement) {
    const snap = this.checkbox("Snap dragged nodes", parent, "snap-grid");
    const grid = this.select(
      parent,
      "Grid size",
      "grid-size",
      GRAPH_GRID_SIZE_OPTIONS.map((size) => [String(size), String(size)]),
    );
    const connectionStyle = this.select(parent, "Connection style", "connection-style", [
      ["curved", "Curved"],
      ["orthogonal", "Orthogonal"],
    ]);
    return { snap, grid, connectionStyle };
  }

  private interfacePreferences(parent: HTMLElement) {
    const timelineRows = this.select(
      parent,
      "List rows visible",
      "timeline-rows",
      LIST_VISIBLE_ROW_OPTIONS.map((size) => [String(size), size + " rows"]),
    );
    const motion = this.checkbox("Reduce motion", parent, "reduce-motion");
    return { timelineRows, motion };
  }

  private select(parent: HTMLElement, title: string, preference: string, entries: readonly (readonly string[])[]) {
    const label = this.element("label");
    label.textContent = title;
    const select = this.element("select");
    select.setAttribute("aria-label", title);
    select.dataset.preference = preference;

    for (const [value, text] of entries) {
      const option = this.element("option");
      option.value = value!;
      option.textContent = text!;
      select.append(option);
    }

    label.append(select);
    parent.append(label);
    return select;
  }

  private fieldset(title: string): HTMLFieldSetElement {
    const fieldset = this.element("fieldset");
    const legend = this.element("legend");
    legend.textContent = title;
    fieldset.append(legend);
    return fieldset;
  }

  private toolbarStart(): HTMLElement {
    const start = this.element("div", "toolbar-start");
    const slot = this.element("slot");
    slot.name = "toolbar-start";
    start.append(slot);
    return start;
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
    return createElement(this.document, tag, className);
  }

  private button(text: string, action: string): HTMLButtonElement {
    const value = this.element("button");
    value.type = "button";
    value.textContent = text;
    value.dataset.action = action;
    return value;
  }

  private iconButton(symbol: string, label: string, action: string): HTMLButtonElement {
    const value = this.button(symbol, action);
    value.setAttribute("aria-label", label);
    value.title = label;
    return value;
  }

  private menu(title: string) {
    const details = this.element("details");
    const summary = this.element("summary");
    const body = this.element("div", "menu");
    summary.textContent = title;
    details.append(summary, body);
    return { details, body };
  }

  private checkbox(title: string, parent: HTMLElement, preference: string): HTMLInputElement {
    const label = this.element("label");
    const input = this.element("input");
    input.type = "checkbox";
    input.setAttribute("aria-label", title);
    input.dataset.preference = preference;
    label.append(input, this.document.createTextNode(title));
    parent.append(label);
    return input;
  }
}
