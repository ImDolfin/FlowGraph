import { HTML_TAG, ARIA_ATTRIBUTE, ARIA_ROLE, INPUT_TYPE } from "./ui/runtime-values.js";
import { GRAPH_CONNECTION_STYLE } from "./graph/types.js";
import { element as createElement } from "./ui/dom.js";
import { resolvePreferencePresets } from "./preferences.js";
import type { WorkbenchPreferencePresets } from "./types.js";
import type { ThemeChoice } from "./themes/index.js";
import {
  PREFERENCE_CONTROL,
  TOOLBAR_COLLAPSE_LABEL,
  TOOLBAR_START_SLOT,
  WORKBENCH_ACTION,
  WORKBENCH_ATTRIBUTE,
  WORKBENCH_CLASS,
  type PreferenceControl,
  type WorkbenchAction,
} from "./dom-hooks.js";

const WORKSPACE_OPTIONS_TITLE = "Workspace Options";

/**
 * Builds the workspace toolbar and its addressable controls.
 * @param document Document that owns the toolbar.
 * @param preferencePresets Optional numeric menu presets.
 * @returns The toolbar and its controls.
 * @throws {RangeError} The supplied configuration, preset list or preset value is invalid.
 */
export function createWorkbenchToolbar(
  document: Document,
  preferencePresets?: WorkbenchPreferencePresets,
  themes: readonly ThemeChoice[] = [],
) {
  return new WorkbenchToolbarBuilder(document, resolvePreferencePresets(preferencePresets), themes).create();
}

class WorkbenchToolbarBuilder {
  constructor(
    private readonly document: Document,
    private readonly preferencePresets: Required<WorkbenchPreferencePresets>,
    private readonly themes: readonly ThemeChoice[],
  ) {}

  /** Creates the toolbar and its independently addressable controls. */
  create() {
    const toolbar = this.element(HTML_TAG.div, WORKBENCH_CLASS.toolbar);
    toolbar.setAttribute(WORKBENCH_ATTRIBUTE.toolbar, "");
    toolbar.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.toolbar);
    toolbar.setAttribute(ARIA_ATTRIBUTE.label, "Workspace controls");
    const controls = this.createControls();
    // Keep provider status outside the controls group so it remains visible when controls are collapsed.
    const observationStatus = this.element(HTML_TAG.span);
    observationStatus.hidden = true;
    observationStatus.setAttribute(WORKBENCH_ATTRIBUTE.observationStatus, "");
    observationStatus.setAttribute(ARIA_ATTRIBUTE.role, ARIA_ROLE.status);

    toolbar.append(
      this.toolbarStart(),
      controls.toolbarControls,
      this.iconButton("−", TOOLBAR_COLLAPSE_LABEL, WORKBENCH_ACTION.collapseToolbar),
      observationStatus,
    );

    return { toolbar, ...controls, observationStatus };
  }

  private createControls() {
    const toolbarControls = this.element(HTML_TAG.div, WORKBENCH_CLASS.toolbarGroup);
    const undoButton = this.iconButton("↶", "Undo", WORKBENCH_ACTION.undo);
    const redoButton = this.iconButton("↷", "Redo", WORKBENCH_ACTION.redo);
    const toggles = this.element(HTML_TAG.div, WORKBENCH_CLASS.toolbarGroup);
    toggles.setAttribute(ARIA_ATTRIBUTE.label, "Panel shortcuts");
    const panelWindows = this.menu("Panels");
    const panelSummary = panelWindows.details.querySelector(HTML_TAG.summary)!;
    panelSummary.setAttribute(ARIA_ATTRIBUTE.label, "Panels");
    panelSummary.title = "Panels";
    const { details, ...preferences } = this.createOptions();

    toolbarControls.append(
      details,
      this.iconButton("⊕", "Add node", WORKBENCH_ACTION.addNode),
      undoButton,
      redoButton,
      this.iconButton("▣", "Copy selection", WORKBENCH_ACTION.copy),
      this.iconButton("▧", "Paste selection", WORKBENCH_ACTION.paste),
      this.iconButton("◆", "Mark selection", WORKBENCH_ACTION.mark),
      panelWindows.details,
      toggles,
    );

    return { toolbarControls, undoButton, redoButton, toggles, panelMenu: panelWindows.body, ...preferences };
  }

  private createOptions() {
    const optionsMenu = this.menu("⚙");
    optionsMenu.details.querySelector(HTML_TAG.summary)!.setAttribute(ARIA_ATTRIBUTE.label, WORKSPACE_OPTIONS_TITLE);
    optionsMenu.details.querySelector(HTML_TAG.summary)!.title = WORKSPACE_OPTIONS_TITLE;
    const title = this.element(HTML_TAG.strong);
    title.textContent = WORKSPACE_OPTIONS_TITLE;
    const graph = this.fieldset("Graph");
    const controls = this.fieldset("Interface");
    optionsMenu.body.append(title, graph, controls);

    const graphPreferences = this.graphPreferences(graph);
    const interfacePreferences = this.interfacePreferences(controls);
    optionsMenu.body.append(
      this.button("Reset panel layout", WORKBENCH_ACTION.resetLayout),
      this.button("Restore default panels", WORKBENCH_ACTION.restoreVisibility),
      this.button("Clear recent additions", WORKBENCH_ACTION.clearRecent),
    );

    return { details: optionsMenu.details, ...graphPreferences, ...interfacePreferences };
  }

  private graphPreferences(parent: HTMLElement) {
    const snap = this.checkbox("Snap dragged nodes", parent, PREFERENCE_CONTROL.snapGrid);
    const grid = this.numberSelect(
      parent,
      "Grid size",
      PREFERENCE_CONTROL.gridSize,
      this.preferencePresets.graphGridSizes,
      (value) => value,
    );
    const connectionStyle = this.select(parent, "Connection style", PREFERENCE_CONTROL.connectionStyle, [
      [GRAPH_CONNECTION_STYLE.curved, "Curved"],
      [GRAPH_CONNECTION_STYLE.orthogonal, "Orthogonal"],
    ]);
    return { snap, grid: grid.control, setGridSize: grid.setValue, connectionStyle };
  }

  private interfacePreferences(parent: HTMLElement) {
    const theme = this.select(
      parent,
      "Color theme",
      PREFERENCE_CONTROL.theme,
      this.themes.map(({ id, label }) => [id, label]),
    );
    const timelineRows = this.numberSelect(
      parent,
      "List rows visible",
      PREFERENCE_CONTROL.listRows,
      this.preferencePresets.listVisibleRows,
      (value) => `${value} rows`,
    );
    const motion = this.checkbox("Reduce motion", parent, PREFERENCE_CONTROL.reduceMotion);
    return { timelineRows: timelineRows.control, setListVisibleRows: timelineRows.setValue, motion, theme };
  }

  private numberSelect(
    parent: HTMLElement,
    title: string,
    preference: PreferenceControl,
    presets: readonly number[],
    display: (value: string) => string,
  ) {
    const control = this.select(
      parent,
      title,
      preference,
      presets.map((preset) => [String(preset), display(String(preset))]),
    );

    return {
      control,
      setValue: (value: number) => {
        const text = String(value);
        const custom = control.options.item(presets.length);
        if (custom && custom.value !== text) {
          custom.remove();
        }

        control.value = text;
        if (control.selectedIndex === -1) {
          control.append(this.option(text, display(text)));
          control.value = text;
        }
      },
    };
  }

  private select(
    parent: HTMLElement,
    title: string,
    preference: PreferenceControl,
    entries: readonly (readonly [string, string])[],
  ) {
    const label = this.element(HTML_TAG.label);
    label.textContent = title;
    const select = this.element(HTML_TAG.select);
    select.setAttribute(ARIA_ATTRIBUTE.label, title);
    select.setAttribute(WORKBENCH_ATTRIBUTE.preference, preference);

    for (const [value, text] of entries) {
      select.append(this.option(value, text));
    }

    label.append(select);
    parent.append(label);
    return select;
  }

  private option(value: string, text: string): HTMLOptionElement {
    const option = this.element(HTML_TAG.option);
    option.value = value;
    option.textContent = text;
    return option;
  }

  private fieldset(title: string): HTMLFieldSetElement {
    const fieldset = this.element(HTML_TAG.fieldset);
    const legend = this.element(HTML_TAG.legend);
    legend.textContent = title;
    fieldset.append(legend);
    return fieldset;
  }

  private toolbarStart(): HTMLElement {
    const start = this.element(HTML_TAG.div, WORKBENCH_CLASS.toolbarStart);
    const slot = this.element(HTML_TAG.slot);
    slot.name = TOOLBAR_START_SLOT;
    start.append(slot);
    return start;
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
    return createElement(this.document, tag, className);
  }

  private button(text: string, action: WorkbenchAction): HTMLButtonElement {
    const value = this.element(HTML_TAG.button);
    value.type = INPUT_TYPE.button;
    value.textContent = text;
    value.setAttribute(WORKBENCH_ATTRIBUTE.action, action);
    return value;
  }

  private iconButton(symbol: string, label: string, action: WorkbenchAction): HTMLButtonElement {
    const value = this.button(symbol, action);
    value.setAttribute(ARIA_ATTRIBUTE.label, label);
    value.title = label;
    return value;
  }

  private menu(title: string) {
    const details = this.element(HTML_TAG.details);
    const summary = this.element(HTML_TAG.summary);
    const body = this.element(HTML_TAG.div, WORKBENCH_CLASS.menu);
    summary.textContent = title;
    details.append(summary, body);
    return { details, body };
  }

  private checkbox(title: string, parent: HTMLElement, preference: PreferenceControl): HTMLInputElement {
    const label = this.element(HTML_TAG.label);
    const input = this.element(HTML_TAG.input);
    input.type = INPUT_TYPE.checkbox;
    input.setAttribute(ARIA_ATTRIBUTE.label, title);
    input.setAttribute(WORKBENCH_ATTRIBUTE.preference, preference);
    label.append(input, this.document.createTextNode(title));
    parent.append(label);
    return input;
  }
}
