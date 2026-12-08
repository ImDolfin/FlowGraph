import { element as createElement } from "../ui/dom.js";
import { GRAPH_GRID_SIZE_OPTIONS, LIST_VISIBLE_ROW_OPTIONS } from "./preferences.js";

/** Builds owned toolbar controls; dispatch belongs to the command registry. */
export function createWorkbenchToolbar(document: Document) {
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] => createElement(document, tag, className);
  const button = (text: string, action: string) => { const value = element("button"); value.type = "button"; value.textContent = text; value.dataset.action = action; return value; };
  const iconButton = (symbol: string, label: string, action: string) => { const value = button(symbol, action); value.setAttribute("aria-label", label); value.title = label; return value; };
  const menu = (title: string) => { const details = element("details"), summary = element("summary"), body = element("div", "menu"); summary.textContent = title; details.append(summary, body); return { details, body }; };
  const checkbox = (title: string, parent: HTMLElement, preference: string) => { const label = element("label"), input = element("input"); input.type = "checkbox"; input.setAttribute("aria-label", title); input.dataset.preference = preference; label.append(input, document.createTextNode(title)); parent.append(label); return input; };
  const toolbar = element("div", "toolbar");
  toolbar.setAttribute("data-toolbar", "");
  toolbar.setAttribute("role", "toolbar");
  toolbar.setAttribute("aria-label", "Workspace controls");
  const toolbarControls = element("div", "toolbar-group");
  const undoButton = iconButton("↶", "Undo", "undo");
  const redoButton = iconButton("↷", "Redo", "redo");
  const toggles = element("div", "toolbar-group");
  toggles.setAttribute("aria-label", "Panels");
  const optionsMenu = menu("⚙");
  optionsMenu.details.querySelector("summary")!.setAttribute("aria-label", "Workspace Options");
  optionsMenu.details.querySelector("summary")!.title = "Workspace Options";
  const optionsTitle = element("strong"); optionsTitle.textContent = "Workspace Options";
  const graphOptions = element("fieldset"), graphLegend = element("legend"); graphLegend.textContent = "Graph"; graphOptions.append(graphLegend);
  const interfaceOptions = element("fieldset"), interfaceLegend = element("legend"); interfaceLegend.textContent = "Interface"; interfaceOptions.append(interfaceLegend);
  optionsMenu.body.append(optionsTitle, graphOptions, interfaceOptions);
  const snap = checkbox("Snap dragged nodes", graphOptions, "snap-grid");
  const gridLabel = element("label");
  gridLabel.textContent = "Grid size";
  const grid = element("select");
  grid.setAttribute("aria-label", "Grid size");
  grid.dataset.preference = "grid-size";
  for (const size of GRAPH_GRID_SIZE_OPTIONS) {
    const option = element("option");
    option.value = String(size); option.textContent = String(size); grid.append(option);
  }
  gridLabel.append(grid); graphOptions.append(gridLabel);
  const connectionStyleLabel = element("label");
  connectionStyleLabel.textContent = "Connection style";
  const connectionStyle = element("select");
  connectionStyle.setAttribute("aria-label", "Connection style");
  connectionStyle.dataset.preference = "connection-style";
  for (const [value, label] of [["curved", "Curved"], ["orthogonal", "Orthogonal"]] as const) {
    const option = element("option");
    option.value = value;
    option.textContent = label;
    connectionStyle.append(option);
  }
  connectionStyleLabel.append(connectionStyle);
  graphOptions.append(connectionStyleLabel);
  const timelineLabel = element("label"); timelineLabel.textContent = "List rows visible";
  const timelineRows = element("select");
  for (const size of LIST_VISIBLE_ROW_OPTIONS) { const option = element("option"); option.value = String(size); option.textContent = `${size} rows`; timelineRows.append(option); }
  timelineRows.setAttribute("aria-label", "List rows visible"); timelineRows.dataset.preference = "timeline-rows";
  timelineLabel.append(timelineRows); interfaceOptions.append(timelineLabel);
  const motion = checkbox("Reduce motion", interfaceOptions, "reduce-motion");
  optionsMenu.body.append(button("Reset panel layout", "reset-layout"), button("Restore default panels", "restore-visibility"), button("Clear recent additions", "clear-recent"));
  toolbarControls.append(optionsMenu.details, iconButton("⊕", "Add node", "add-node"), undoButton, redoButton,
    iconButton("▣", "Copy selection", "copy"), iconButton("▧", "Paste selection", "paste"), iconButton("◆", "Mark selection", "mark"), toggles);
  const observationStatus = element("span"); observationStatus.hidden = true;
  observationStatus.dataset.observationStatus = ""; observationStatus.setAttribute("role", "status");
  const toolbarStart = element("div", "toolbar-start");
  const applicationSlot = element("slot"); applicationSlot.name = "toolbar-start"; toolbarStart.append(applicationSlot);
  toolbar.append(toolbarStart, toolbarControls, iconButton("−", "Collapse toolbar", "collapse-toolbar"), observationStatus);
  return { toolbar, toolbarControls, undoButton, redoButton, toggles, snap, grid, connectionStyle, timelineRows, motion, observationStatus };
}
