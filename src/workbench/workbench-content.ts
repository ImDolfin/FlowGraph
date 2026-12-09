import type { Annotation, Diagnostic, ObservationFrame } from "../contracts/providers.js";
import { PANEL_KIND, PANEL_ROLE } from "../contracts/panels.js";
import { cloneJson } from "../contracts/serialization.js";
import { shareFrozen } from "../core/immutable.js";
import type { DocumentModel } from "../editing/document-model.js";
import type { GraphViewSnapshot } from "../graph/types.js";
import type { CustomPanelSnapshot } from "../panels/types.js";
import { EditorServices } from "../services/editor-services.js";
import { HTML_TAG } from "../ui/runtime-values.js";
import { WorkbenchObservations } from "./observations.js";
import { PanelContentRegistry } from "./panel-content.js";
import { BuiltinPanelFactories, type BuiltinPanelCallbacks } from "./panel-factories.js";
import type { WorkbenchPanelShells } from "./panel-shells.js";
import type { MutableUiState } from "./storage.js";
import type { WorkbenchGraph, WorkbenchOptions } from "./types.js";

/** Owns panel views, graph adapters and detached observation data. */
export class WorkbenchContent {
  private readonly services: EditorServices;
  private readonly builtins: BuiltinPanelFactories;
  private readonly content: PanelContentRegistry;
  private annotations: readonly Annotation[] = Object.freeze([]);
  private diagnostics: readonly Diagnostic[] = Object.freeze([]);
  private observations: WorkbenchObservations | null = null;

  /** Combines application renderers with this instance's built-in adapters. */
  constructor(
    private readonly model: DocumentModel,
    private readonly options: WorkbenchOptions,
    callbacks: BuiltinPanelCallbacks,
    renderers: () => WorkbenchOptions["panelRenderers"],
  ) {
    this.services = new EditorServices(options);
    this.builtins = new BuiltinPanelFactories({ options, services: this.services, ...callbacks });
    this.content = new PanelContentRegistry([...(renderers() ?? []), ...this.builtins.factories()]);
  }

  /** Returns the graph controller currently owned by the built-in adapter. */
  get graphController() {
    return this.builtins.graph;
  }

  /** Reads the current graph snapshot, if the graph is mounted. */
  get graphSnapshot(): GraphViewSnapshot | null {
    return this.builtins.graph?.snapshot ?? null;
  }

  /** Creates the public graph facade for the current graph instance. */
  graph(refreshContent: () => void): WorkbenchGraph | null {
    const graph = this.builtins.graph;
    if (!graph) {
      return null;
    }

    return {
      get snapshot() {
        return graph.snapshot;
      },
      fit: (selected) => graph.fit(selected),
      addNode: (type) => {
        if (type) {
          graph.createNode(type);
        } else {
          graph.addNode();
        }
      },
      copy: () => graph.copySelection(),
      paste: () => graph.pasteSelection(),
      toggleMark: () => graph.toggleMark(),
      clearMarks: () => graph.clearMarks(),
      layout: () => graph.layoutGraph(),
      clearRecentAdditions: () => {
        graph.clearRecentAdditions();
        refreshContent();
      },
      setViewport: (viewport) => graph.setViewport(viewport),
      execute: (action) => graph.execute(action),
      canExecute: (action) => graph.canExecute(action),
    };
  }

  /** Returns detached generated-panel state, when that panel has a generated view. */
  panelSnapshot(id: string): CustomPanelSnapshot | null {
    return this.builtins.snapshot(id);
  }

  /** Detaches authored annotations before publishing them to views. */
  setAnnotations(annotations: readonly Annotation[]): void {
    this.annotations = shareFrozen(cloneJson(annotations));
  }

  /** Detaches validation diagnostics before publishing them to views. */
  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.diagnostics = shareFrozen(cloneJson(diagnostics));
  }

  /** Updates mounted renderer contexts and inspector titles in shell order. */
  sync(panels: WorkbenchPanelShells, ui: MutableUiState): void {
    this.content.sync(
      [...panels.values()],
      (definition) => ({
        model: this.model,
        definition,
        preferences: Object.freeze({ ...ui.preferences }),
        annotations: this.annotations,
        diagnostics: this.diagnostics,
      }),
      (id) => ui.panels.get(id)!.visible && panels.activePanel(id) === id,
    );

    // Use the inspector's rendered title when its selected entity supplies one.
    for (const panel of panels.values()) {
      if (panel.definition.kind === PANEL_KIND.builtin && panel.definition.role === PANEL_ROLE.inspector) {
        panel.header.querySelector(HTML_TAG.h2)!.textContent =
          panel.body.querySelector(HTML_TAG.h3)?.textContent ?? panel.definition.title;
      }
    }
  }

  /** Reconciles the observation subscription against the active document identity. */
  syncObservations(status: HTMLElement, refreshContent: () => void, disposed: () => boolean): void {
    if (!this.options.observations) {
      return;
    }

    if (!this.observations) {
      this.observations = new WorkbenchObservations(
        { subscribe: (id, publish, signal) => this.services.subscribeObservations(id, publish, signal) },
        (frame) => this.acceptObservation(frame, status, refreshContent, disposed),
        (error) => {
          if (!disposed()) {
            status.textContent = `Observation unavailable: ${error}`;
            status.hidden = false;
          }
        },
      );
    }

    this.observations.sync(this.model.snapshot.document.id);
  }

  private acceptObservation(
    frame: ObservationFrame,
    status: HTMLElement,
    refreshContent: () => void,
    disposed: () => boolean,
  ): void {
    if (disposed()) {
      return;
    }

    this.annotations = shareFrozen(cloneJson(frame.annotations));
    this.builtins.setObservations(cloneJson(frame.panels ?? {}));
    refreshContent();

    status.textContent = "";
    status.hidden = true;
  }

  /** Lets the mounted views respond to their new shell geometry. */
  layout(): void {
    this.content.layout();
  }

  /** Retires the content view for one removed or repurposed panel. */
  retire(id: string): void {
    this.content.retire(id);
  }

  /** Retires observation callbacks before disposing their receiving views. */
  dispose(): void {
    this.observations?.dispose();
    this.observations = null;
    this.content.dispose();
  }
}
