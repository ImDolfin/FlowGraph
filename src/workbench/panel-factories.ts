import { PANEL_KIND, PANEL_ROLE, type PanelSchema } from "../contracts/panels.js";
import type { JsonObject } from "../contracts/json.js";
import type { CustomPanelSnapshot } from "../panels/types.js";
import { GraphController } from "../graph/interaction-controller.js";
import { GRAPH_CONNECTION_STYLE } from "../graph/types.js";
import { GraphCatalog } from "../graph/catalog.js";
import { INSPECTOR_MODE, InspectorController } from "../inspector/controller.js";
import { CustomPanelController } from "../panels/controller.js";
import type { PanelContentFactory, PanelContext, PanelView, WorkbenchOptions, WorkbenchPreferences } from "./types.js";
import { EditorServices } from "../services/editor-services.js";
import { restoreViewport, saveViewport } from "./viewport-storage.js";

/** Callbacks built-in views use to read or notify their mounted workbench. */
export interface BuiltinPanelCallbacks {
  /** Reads the current graph preferences. */
  preferences(): WorkbenchPreferences;
  /** Resolves the mounted navigation body, when present. */
  navigationBody(): HTMLElement | undefined;
  /** Queues publication of a graph change. */
  graphChanged(): void;
  /** Publishes an accepted graph viewport. */
  viewportChanged(viewport: { x: number; y: number; scale: number }): void;
}

interface FactoryHost extends BuiltinPanelCallbacks {
  readonly options: WorkbenchOptions;
  readonly services: EditorServices;
}

/** Built-in adapters share the same content registry as host renderers. */
export class BuiltinPanelFactories {
  graph: GraphController | null = null;
  private graphDocumentId: string | null = null;
  private observations: Readonly<Record<string, JsonObject>> = {};
  private readonly custom = new Map<string, CustomPanelController>();

  private readonly services: EditorServices;
  constructor(private readonly host: FactoryHost) {
    this.services = host.services;
  }

  snapshot(id: string): CustomPanelSnapshot | null {
    return this.custom.get(id)?.snapshot ?? null;
  }

  setObservations(observations: Readonly<Record<string, JsonObject>>): void {
    this.observations = observations;

    // Each observation frame replaces the previous one, including data for omitted panels.
    for (const [id, controller] of this.custom) {
      controller.setObservation(Object.hasOwn(observations, id) ? observations[id]! : {});
    }
  }

  factories(): readonly PanelContentFactory[] {
    const builtin = (
      key: string,
      matches: (definition: PanelSchema) => boolean,
      create: PanelContentFactory["create"],
    ): PanelContentFactory => ({ key, matches, create });

    return [
      builtin(
        `${PANEL_KIND.builtin}:${PANEL_ROLE.graph}`,
        (definition) => definition.kind === PANEL_KIND.builtin && definition.role === PANEL_ROLE.graph,
        (body, _definition, context) => this.createGraphView(body, context),
      ),
      builtin(
        `${PANEL_KIND.builtin}:${PANEL_ROLE.catalog}`,
        (definition) => definition.kind === PANEL_KIND.builtin && definition.role === PANEL_ROLE.catalog,
        (body) => this.createCatalogView(body),
      ),
      builtin(
        `${PANEL_KIND.builtin}:${PANEL_ROLE.inspector}`,
        (definition) =>
          definition.kind === PANEL_KIND.builtin &&
          (definition.role === PANEL_ROLE.inspector || definition.role === PANEL_ROLE.document),
        (body, definition, context) => this.createInspectorView(body, definition, context),
      ),
      builtin(
        PANEL_KIND.custom,
        (definition) => definition.kind === PANEL_KIND.custom,
        (body, definition, context) => this.createCustomView(body, definition, context),
      ),
      // Keep a body available for built-in panels whose content is supplied by the host.
      builtin(
        `${PANEL_KIND.builtin}:empty`,
        () => true,
        () => ({ update() {}, setVisible() {}, layout() {}, dispose() {} }) satisfies PanelView,
      ),
    ];
  }

  private createGraphView(body: HTMLElement, context: PanelContext): PanelView {
    const graph = this.createGraphController(body, context);
    this.graph = graph;
    let annotations = context.annotations,
      diagnostics = context.diagnostics;
    let connectionStyle = context.preferences.connectionStyle ?? GRAPH_CONNECTION_STYLE.curved;
    graph.setAnnotations(annotations);
    graph.setDiagnostics(diagnostics);

    return {
      update: (ctx) => {
        const id = ctx.model.snapshot.document.id;
        if (this.graphDocumentId !== null && this.graphDocumentId !== id) {
          saveViewport(this.host.options, id, graph.snapshot.viewport);
        }

        this.graphDocumentId = id;
        graph.setToolbar(this.host.navigationBody());

        if (annotations !== ctx.annotations) {
          annotations = ctx.annotations;
          graph.setAnnotations(annotations);
        }

        if (diagnostics !== ctx.diagnostics) {
          diagnostics = ctx.diagnostics;
          graph.setDiagnostics(diagnostics);
        }

        const nextStyle = ctx.preferences.connectionStyle ?? GRAPH_CONNECTION_STYLE.curved;
        if (nextStyle !== connectionStyle) {
          connectionStyle = nextStyle;
          graph.refresh();
        }
      },
      setVisible() {},
      layout: () => graph.resize(),
      dispose: () => {
        graph.dispose();
        if (this.graph === graph) {
          this.graph = null;
          this.graphDocumentId = null;
        }
      },
    };
  }

  private createGraphController(body: HTMLElement, context: PanelContext): GraphController {
    return new GraphController(body, context.model, {
      getPreferences: () => this.host.preferences(),
      onChange: () => this.host.graphChanged(),
      storage: this.host.options.storage,
      storageKey: this.host.options.storageKey,
      toolbar: this.host.navigationBody(),
      viewport: restoreViewport(this.host.options, context.model.snapshot.document.id) ?? this.host.options.viewport,
      onViewportChange: (viewport) => {
        saveViewport(this.host.options, context.model.snapshot.document.id, viewport);
        this.host.viewportChanged(viewport);
      },
    });
  }

  private createCatalogView(body: HTMLElement): PanelView {
    const catalog = new GraphCatalog(body, {
      createNode: (type) => this.graph?.createNode(type),
      createBlock: (owner, slot, type) => this.graph?.createBlock(owner, slot, type),
    });

    return {
      update: (ctx) =>
        catalog.refresh(ctx.model.snapshot, ctx.definition.kind === PANEL_KIND.builtin ? ctx.definition.catalog : undefined),
      setVisible() {},
      layout() {},
      dispose: () => catalog.dispose(),
    };
  }

  private createInspectorView(body: HTMLElement, definition: PanelSchema, context: PanelContext): PanelView {
    const inspector = new InspectorController(body, context.model, {
      target:
        definition.kind === PANEL_KIND.builtin && definition.role === PANEL_ROLE.document
          ? INSPECTOR_MODE.document
          : INSPECTOR_MODE.selection,
      fields: definition.kind === PANEL_KIND.builtin ? definition.fields : undefined,
      metadataHints: this.host.options.metadataHints,
      services: this.services,
      dataOptions: this.host.options.dataOptions,
      actions: this.host.options.actions,
      operations: this.host.options.operations,
      onChange: () => undefined,
      onBlockCreated: (type) => this.graph?.recordBlockAddition(type),
    });

    return {
      update: () => inspector.sync(),
      setVisible() {},
      layout: () => inspector.layout(),
      dispose: () => inspector.dispose(),
    };
  }

  private createCustomView(body: HTMLElement, definition: PanelSchema, context: PanelContext): PanelView {
    if (definition.kind !== PANEL_KIND.custom) {
      throw new TypeError("Custom panel definition required.");
    }

    const panel = new CustomPanelController(body, context.model, definition, {
      metadataHints: this.host.options.metadataHints,
      services: this.services,
      dataOptions: this.host.options.dataOptions,
      actions: this.host.options.actions,
      operations: this.host.options.operations,
      onChange: () => undefined,
    });
    this.custom.set(definition.id, panel);
    panel.setObservation(Object.hasOwn(this.observations, definition.id) ? this.observations[definition.id]! : {});
    let visible = true;

    return {
      update: (ctx) => {
        if (ctx.definition.kind === PANEL_KIND.custom) {
          panel.sync(ctx.definition, visible);
        }
      },
      setVisible: (value) => {
        visible = value;
      },
      layout: () => panel.layout(),
      dispose: () => {
        this.custom.delete(definition.id);
        panel.dispose();
      },
    };
  }
}
