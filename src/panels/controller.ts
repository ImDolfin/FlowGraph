import type { RuntimeCallbacks } from "./types.js";
import { PanelView } from "./view.js";
import { FIELD_ATTRIBUTES, FIELD_CLASSES } from "../fields/dom-hooks.js";
import { type BindingContext } from "../bindings/evaluate.js";
import { equalJson } from "../bindings/json-path.js";
import { OPTION_SOURCE_KIND } from "../contracts/fields.js";
import { type JsonObject, type JsonValue } from "../contracts/json.js";
import { PANEL_KIND, type CustomPanelSchema } from "../contracts/panels.js";
import { type RequestContext } from "../contracts/providers.js";
import { cloneJson } from "../contracts/serialization.js";
import { type DocumentModel } from "../editing/document-model.js";
import { EditorServices } from "../services/editor-services.js";
import { resizeMultilineControls } from "../fields/controls.js";
import { FieldViewPool } from "../fields/field-view.js";
import { resolveInspectorBinding } from "../fields/metadata.js";
import { InspectorOptions } from "../fields/options.js";
import { PANEL_ATTRIBUTES, PANEL_CLASSES } from "./dom-hooks.js";
import { CustomPanelRuntime } from "./runtime.js";
import { type CustomPanelSnapshot } from "./types.js";
import { type CustomPanelControllerOptions } from "./view-types.js";
import { PanelDom } from "./view-dom.js";
import { type PanelRenderCallbacks } from "./view-callbacks.js";

/** Generates panel controls and delegates transient state and operation policy to its runtime. */
export class CustomPanelController {
  private readonly document: Document;
  private readonly runtime: CustomPanelRuntime;
  private readonly loader: InspectorOptions;
  private readonly fieldViews = new FieldViewPool();
  private readonly view: PanelView;
  private definition: CustomPanelSchema;
  private visible = false;
  private disposed = false;
  private generation = 0;
  private optionsKey = "";
  private optionsSchema: ReturnType<CustomPanelController["modelSchema"]> | undefined;
  private readonly lifetime = new AbortController();
  private refreshQueued = false;
  private ready = false;

  /** Mounts generated content without installing transient panel data into the authored graph. */
  constructor(
    private readonly body: HTMLElement,
    private readonly model: DocumentModel,
    definition: CustomPanelSchema,
    private readonly options: CustomPanelControllerOptions,
  ) {
    this.document = body.ownerDocument;
    this.definition = cloneJson(definition);
    const services = options.services ?? new EditorServices(options);
    this.loader = new InspectorOptions(services);
    this.runtime = new CustomPanelRuntime(
      model,
      definition,
      { services, metadataHints: options.metadataHints },
      this.runtimeCallbacks(),
    );
    const callbacks: PanelRenderCallbacks = {
      current: (generation, context) => this.current(generation, context),
      render: () => this.render(),
      edit: (id, value, generation, groupHeader) => this.edit(id, value, generation, groupHeader),
    };
    this.view = new PanelView(
      body,
      model,
      options,
      this.runtime,
      this.loader,
      this.fieldViews,
      () => this.definition,
      () => this.visible,
      callbacks,
      new PanelDom(this.document),
    );
    this.ready = true;
    this.subscribeToModel();
    this.body.classList.add(FIELD_CLASSES.root, PANEL_CLASSES.custom);
    this.body.setAttribute(PANEL_ATTRIBUTES.custom, definition.id);
    this.render();
  }

  private runtimeCallbacks(): RuntimeCallbacks {
    return {
      onChange: () => {
        if (this.ready) {
          this.render();
        }
      },
      onDocumentChange: () => {
        if (!this.disposed) {
          this.options.onChange();
        }
      },
    };
  }

  private subscribeToModel(): void {
    this.model.subscribe(() => {
      if (this.refreshQueued) {
        return;
      }

      this.refreshQueued = true;
      queueMicrotask(() => {
        this.refreshQueued = false;
        if (this.disposed) {
          return;
        }

        const definition = this.model.schema.panels.find((panel) => panel.id === this.definition.id);
        if (definition?.kind === PANEL_KIND.custom) {
          this.sync(definition, this.visible);
        }
      });
    }, this.lifetime.signal);
  }

  /** Returns detached local values, list selection, operation feedback and observations. */
  get snapshot(): CustomPanelSnapshot {
    return this.runtime.snapshot;
  }

  /** Applies schema/context and actual visibility transitions without replaying reads on layout. */
  sync(definition: CustomPanelSchema, visible: boolean): void {
    if (this.disposed) {
      return;
    }

    if (!visible && this.visible) {
      this.loader.retire();
      ++this.generation;
    }

    this.visible = visible;
    this.definition = cloneJson(definition);
    this.body.setAttribute(PANEL_ATTRIBUTES.custom, definition.id);
    this.runtime.sync(definition, visible);
  }

  /** Replaces this panel's detached observation snapshot without authoring or invoking commands. */
  setObservation(observation: JsonObject): void {
    if (!this.disposed) {
      this.runtime.setObservation(observation);
    }
  }

  /** Remeasures shared controls after docking, resizing or revealing a panel. */
  layout(): void {
    if (!this.disposed) {
      resizeMultilineControls(this.body);
    }
  }

  /** Cancels callbacks and releases the generated content; repeated disposal is safe. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    ++this.generation;
    this.lifetime.abort();
    this.runtime.dispose();
    this.loader.dispose();
    this.view.dispose();
    this.body.replaceChildren();
    this.body.classList.remove(FIELD_CLASSES.root, PANEL_CLASSES.custom);
    this.body.removeAttribute(PANEL_ATTRIBUTES.custom);
  }

  private render(): void {
    if (this.disposed) {
      return;
    }

    const generation = ++this.generation;
    const snapshot = this.runtime.snapshot,
      context = this.runtime.context,
      model = this.model.snapshot;
    const requestContext: RequestContext = {
      documentId: model.document.id,
      changeId: model.changeId,
      selection: model.selection,
    };
    this.refreshOptionRequests(requestContext, context, model.schema);
    this.view.render(snapshot, context, requestContext, generation);
  }

  private refreshOptionRequests(
    requestContext: RequestContext,
    context: BindingContext,
    schema: ReturnType<CustomPanelController["modelSchema"]>,
  ): void {
    // The resolved inputs can change without an authored document update.
    const optionsKey = JSON.stringify([
      requestContext,
      this.visible,
      this.definition.fields.map((field) =>
        field.options?.kind === OPTION_SOURCE_KIND.operation
          ? resolveInspectorBinding(field.options.operation.request, context)
          : null,
      ),
    ]);
    if (optionsKey !== this.optionsKey || schema !== this.optionsSchema) {
      this.loader.retire();
      this.optionsKey = optionsKey;
      this.optionsSchema = schema;
    }
  }

  private edit(id: string, value: JsonValue, generation: number, groupHeader = false): void {
    if (!this.current(generation) || !this.visible) {
      return;
    }

    const wrapper = [...this.body.querySelectorAll<HTMLElement>(`[${PANEL_ATTRIBUTES.field}]`)].find(
      (field) => field.getAttribute(PANEL_ATTRIBUTES.field) === id,
    );
    // The group header can turn a disabled group back on.
    if (!groupHeader && wrapper?.getAttribute(FIELD_ATTRIBUTES.groupDisabled) === "true") {
      return;
    }

    this.runtime.setField(id, value);
  }

  private current(generation: number, context?: RequestContext): boolean {
    if (this.disposed || generation !== this.generation) {
      return false;
    }

    if (!context) {
      return true;
    }

    // A provider can finish after the model changes and before the queued render advances the generation.
    const current = this.model.snapshot;

    return (
      context.documentId === current.document.id &&
      context.changeId === current.changeId &&
      equalJson(context.selection, current.selection)
    );
  }

  private modelSchema() {
    return this.model.snapshot.schema;
  }
}
export type { CustomPanelControllerOptions } from "./view-types.js";
