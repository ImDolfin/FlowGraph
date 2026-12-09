import { PANEL_KIND, type EditorDocument, type EditorSchema } from "../contracts/index.js";
import { DocumentModel, type DocumentModelOptions } from "./document/index.js";
import { type FieldMetadataRules } from "./fields/index.js";
import { GraphAuthoring } from "./graph/index.js";
import { InspectorSession, type InspectorSessionOptions } from "./inspector/index.js";
import { EditorFeedback } from "./observations/index.js";
import { EditorServices, type EditorServiceProviders } from "./operations/index.js";
import { CustomPanelRuntime } from "./panels/index.js";

/** Data and optional host capabilities for one authoring session. */
export interface EditorOptions extends EditorServiceProviders {
  /** Definitions, field rules, and named operations. */
  readonly schema: EditorSchema;
  /** Initial authored graph. The session takes a detached copy. */
  readonly document: EditorDocument;
  /** Local edit policy, identity allocation and history settings. */
  readonly documentOptions?: DocumentModelOptions;
  /** Optional metadata rules used to evaluate field and group behavior. */
  readonly metadataHints?: FieldMetadataRules;
}

/** Instance-owned authoring operations, transient panel data and provider lifetimes. */
export class EditorSession {
  /** Authored document, selection, transactions, and undo history. */
  readonly model: DocumentModel;
  /** Semantic graph editing commands. */
  readonly graph: GraphAuthoring;
  /** Detached diagnostics, annotations, and observed panel data. */
  readonly feedback: EditorFeedback;
  private readonly services: EditorServices;
  private readonly panels = new Map<string, CustomPanelRuntime>();
  private readonly inspectors = new Set<InspectorSession>();
  private readonly unsubscribe: () => void;
  private readonly metadataHints?: FieldMetadataRules;
  private disposed = false;

  /** Initializes authoring from a schema and document and connects any supplied observation provider. */
  constructor(options: EditorOptions) {
    this.model = new DocumentModel(options.schema, options.document, options.documentOptions);
    this.graph = new GraphAuthoring(this.model);
    this.services = new EditorServices(options);
    this.metadataHints = options.metadataHints;
    this.feedback = new EditorFeedback(this.model.document.id);
    let panelValues = this.feedback.snapshot.panels;
    this.feedback.subscribe((snapshot) => {
      if (panelValues === snapshot.panels) {
        return;
      }

      panelValues = snapshot.panels;
      for (const [id, panel] of this.panels) {
        if (this.feedback.snapshot.panels !== snapshot.panels) {
          break;
        }

        panel.setObservation(Object.hasOwn(snapshot.panels, id) ? snapshot.panels[id]! : {});
      }
    });
    this.unsubscribe = this.model.subscribe(() => {
      this.feedback.sync(this.model.document.id);
      this.syncPanels();
    });
    if (options.observations) {
      this.feedback.connect(options.observations);
    }
  }

  /** Opens an independently disposable inspector over this session's document and host providers. */
  openInspector(options: InspectorSessionOptions = {}): InspectorSession {
    this.checkActive();
    const inspector = new InspectorSession(
      this.model,
      this.services,
      { ...options, metadataHints: options.metadataHints ?? this.metadataHints },
      () => this.inspectors.delete(inspector),
    );
    this.inspectors.add(inspector);
    return inspector;
  }

  /**
   * Returns the session-owned panel for a declared ID. Call setVisible(true) to activate its reads.
   * @param id The custom panel ID from the current schema.
   * @returns The existing runtime or a newly created, initially hidden runtime.
   * @throws RangeError when the ID does not identify a custom panel.
   */
  panel(id: string): CustomPanelRuntime {
    this.checkActive();
    const definition = this.model.schema.panels.find((panel) => panel.id === id);
    if (definition?.kind !== PANEL_KIND.custom) {
      throw new RangeError(`Unknown generated panel: ${id}`);
    }

    const current = this.panels.get(id);
    if (current && !current.isDisposed) {
      return current;
    }

    const runtime = new CustomPanelRuntime(this.model, definition, {
      services: this.services, metadataHints: this.metadataHints,
    });
    this.panels.set(id, runtime);
    const observations = this.feedback.snapshot.panels;
    if (Object.hasOwn(observations, id)) {
      runtime.setObservation(observations[id]!);
    }

    return runtime;
  }

  /** Releases a panel's transient data, pending requests and subscriptions. */
  closePanel(id: string): void {
    const panel = this.panels.get(id);
    this.panels.delete(id);
    panel?.dispose();
  }

  /** Retires this session's inspectors, panels, observations, and model subscription. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.unsubscribe();
    this.feedback.dispose();
    for (const inspector of this.inspectors) {
      inspector.dispose();
    }

    for (const id of this.panels.keys()) {
      this.closePanel(id);
    }
  }

  private syncPanels(): void {
    for (const [id, panel] of this.panels) {
      panel.setVisible(panel.isVisible);
      if (panel.isDisposed && this.panels.get(id) === panel) {
        this.panels.delete(id);
      }
    }
  }

  private checkActive(): void {
    if (this.disposed) {
      throw new Error("This editor session has been disposed.");
    }
  }
}

/**
 * Creates an independent, headless authoring session.
 * @param options Initial schema, document, and optional host providers.
 * @returns A session owned and disposed by the caller.
 */
export function createEditor(options: EditorOptions): EditorSession {
  return new EditorSession(options);
}
