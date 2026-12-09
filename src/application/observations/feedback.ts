import { cloneJson, type Annotation, type Diagnostic, type JsonObject } from "../../contracts/index.js";
import { shareFrozen } from "../../model/index.js";
import { DocumentObservations } from "./document-observations.js";
import type { ObservationProvider } from "./port.js";

/** Unauthored feedback for the current document. A provider frame replaces the full panel map. */
export interface FeedbackSnapshot {
  /** Annotations displayed on graph elements. */
  readonly annotations: readonly Annotation[];
  /** Validation issues supplied by the host. */
  readonly diagnostics: readonly Diagnostic[];
  /** Observed values keyed by generated panel ID. */
  readonly panels: Readonly<Record<string, JsonObject>>;
  /** Most recent subscription or frame error, cleared on the next accepted frame. */
  readonly observationError: string | null;
}

const EMPTY: FeedbackSnapshot = shareFrozen({ annotations: [], diagnostics: [], panels: {}, observationError: null });

/** Publishes immutable feedback independently of changes to the authored document. */
export class EditorFeedback {
  private value = EMPTY;
  private stream?: DocumentObservations;
  private readonly listeners = new Set<(value: FeedbackSnapshot) => void>();
  private disposed = false;

  /** Creates feedback for the initial document identity. */
  constructor(private documentId: string) {}

  /** Current immutable feedback. */
  get snapshot(): FeedbackSnapshot {
    return this.value;
  }

  /** Starts receiving frames for the current document from a host provider. */
  connect(provider: ObservationProvider): void {
    if (this.disposed) {
      return;
    }

    const previous = this.stream;
    const stream = new DocumentObservations(
      provider,
      (frame) => {
        if (frame.documentId === this.documentId) {
          this.publish({
            ...this.value, annotations: shareFrozen(frame.annotations), panels: shareFrozen(frame.panels ?? {}),
            observationError: null,
          });
        }
      },
      (observationError) => this.publish({ ...this.value, observationError }),
    );
    this.stream = stream;
    previous?.dispose();
    if (!this.disposed && this.stream === stream) {
      stream.sync(this.documentId);
    }
  }

  /** Retires the previous document's feedback and subscription when identity changes. */
  sync(documentId: string): void {
    if (this.disposed || documentId === this.documentId) {
      return;
    }

    this.documentId = documentId;
    this.publish(EMPTY);
    this.stream?.sync(this.documentId);
  }

  /** Replaces annotations with a detached host snapshot. */
  setAnnotations(annotations: readonly Annotation[]): void {
    this.publish({ ...this.value, annotations: shareFrozen(cloneJson(annotations)) });
  }

  /** Replaces diagnostics with a detached host snapshot. */
  setDiagnostics(diagnostics: readonly Diagnostic[]): void {
    this.publish({ ...this.value, diagnostics: shareFrozen(cloneJson(diagnostics)) });
  }

  /** Registers a listener for subsequent publications and returns its unsubscribe function. */
  subscribe(listener: (snapshot: FeedbackSnapshot) => void): () => void {
    if (this.disposed) {
      return () => undefined;
    }

    const entry = (snapshot: FeedbackSnapshot) => listener(snapshot);
    this.listeners.add(entry);
    return () => this.listeners.delete(entry);
  }

  /** Cancels the provider subscription and removes all listeners. */
  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
    this.stream?.dispose();
    this.stream = undefined;
  }

  private publish(snapshot: FeedbackSnapshot): void {
    if (this.disposed) {
      return;
    }

    this.value = Object.freeze(snapshot);
    for (const listener of [...this.listeners]) {
      if (this.value !== snapshot || !this.listeners.has(listener)) {
        continue;
      }

      try {
        listener(snapshot);
      } catch {
        // A subscriber cannot prevent other consumers from receiving this frame.
      }
    }
  }
}
