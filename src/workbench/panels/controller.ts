import type { CustomPanelRuntime } from "../../application/index.js";
import type { CustomPanelSchema, JsonValue } from "../../contracts/index.js";
import { resizeMultilineControls } from "../fields/controls.js";
import { FIELD_CLASSES } from "../fields/dom-hooks.js";
import { FieldViewPool } from "../fields/field-view.js";
import { PANEL_ATTRIBUTES, PANEL_CLASSES } from "./dom-hooks.js";
import { PanelView } from "./view.js";
import type { PanelRenderCallbacks } from "./view-callbacks.js";
import { PanelDom } from "./view-dom.js";
import type { CustomPanelControllerOptions } from "./view-types.js";

/** Renders generated panel content using a session-owned runtime. */
export class CustomPanelController {
  private readonly view: PanelView;
  private readonly unsubscribe: () => void;
  private definition: CustomPanelSchema;
  private disposed = false;
  private generation = 0;

  /** Renders the active declaration and subscribes the view to subsequent panel updates. */
  constructor(
    private readonly body: HTMLElement,
    private readonly runtime: CustomPanelRuntime,
    options: CustomPanelControllerOptions = {},
  ) {
    this.definition = runtime.schema;
    const callbacks: PanelRenderCallbacks = {
      current: (generation) => !this.disposed && generation === this.generation,
      edit: (id, value, generation, toggleGroupId) => this.edit(id, value, generation, toggleGroupId),
    };
    this.view = new PanelView(
      body,
      options,
      runtime,
      new FieldViewPool(),
      () => this.definition,
      () => runtime.isVisible,
      callbacks,
      new PanelDom(body.ownerDocument),
    );
    this.unsubscribe = runtime.subscribe(() => this.render());
    body.classList.add(FIELD_CLASSES.root, PANEL_CLASSES.custom);
    body.setAttribute(PANEL_ATTRIBUTES.custom, this.definition.id);
    this.render();
  }

  /** Reports the mounted panel's effective visibility to its runtime. */
  setVisible(visible: boolean): void {
    if (!this.disposed) {
      this.runtime.setVisible(visible);
    }
  }

  /** Remeasures shared controls after docking, resizing or revealing a panel. */
  layout(): void {
    if (!this.disposed) {
      resizeMultilineControls(this.body);
    }
  }

  /** Releases the mounted controls and their subscription. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.unsubscribe();
    this.view.dispose();
    this.body.replaceChildren();
    this.body.classList.remove(FIELD_CLASSES.root, PANEL_CLASSES.custom);
    this.body.removeAttribute(PANEL_ATTRIBUTES.custom);
  }

  private render(): void {
    this.definition = this.runtime.schema;
    this.view.render(this.runtime.snapshot, this.runtime.context, ++this.generation);
  }

  private edit(id: string, value: JsonValue, generation: number, toggleGroupId?: string): boolean {
    if (this.disposed || generation !== this.generation || !this.runtime.isVisible) {
      return false;
    }

    return this.runtime.setField(id, value, toggleGroupId);
  }
}
export type { CustomPanelControllerOptions } from "./view-types.js";
