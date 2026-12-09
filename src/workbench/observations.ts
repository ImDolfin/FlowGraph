import type { ObservationFrame, ObservationProvider } from "../contracts/providers.js";
import { cloneJson } from "../contracts/serialization.js";

/** Owns one document subscription and accepts only increasing detached full snapshots. */
export class WorkbenchObservations {
  private documentId: string | null = null;
  private generation = 0;
  private sequence = -Infinity;
  private controller: AbortController | null = null;
  private cleanup: (() => void) | null = null;
  private disposed = false;

  /** Keeps provider lifetime independent of rendering and authored document state. */
  constructor(
    private readonly provider: ObservationProvider,
    private readonly publish: (frame: ObservationFrame) => void,
    private readonly error: (message: string) => void,
  ) {}

  /** Subscribes only when document identity changes; ordinary renders retain the subscription. */
  sync(documentId: string): void {
    if (this.disposed || documentId === this.documentId) {
      return;
    }

    this.retire();
    this.documentId = documentId;
    this.sequence = -Infinity;
    const generation = this.generation,
      controller = new AbortController();
    this.controller = controller;

    try {
      const cleanup = this.provider.subscribe(
        documentId,
        (frame) => this.acceptFrame(frame, documentId, generation, controller),
        controller.signal,
      );
      if (typeof cleanup !== "function") {
        throw new TypeError("An observation subscription must return cleanup.");
      }

      // The provider may publish synchronously and retire this subscription before returning its cleanup.
      if (this.disposed || generation !== this.generation) {
        cleanup();
      } else {
        this.cleanup = cleanup;
      }
    } catch (failure) {
      controller.abort();
      if (!this.disposed && generation === this.generation) {
        this.error(message(failure));
      }
    }
  }

  private acceptFrame(
    frame: ObservationFrame,
    documentId: string,
    generation: number,
    controller: AbortController,
  ): void {
    if (
      this.disposed ||
      generation !== this.generation ||
      controller.signal.aborted ||
      frame.documentId !== documentId ||
      !Number.isFinite(frame.sequence) ||
      frame.sequence <= this.sequence
    ) {
      return;
    }

    try {
      const detached = cloneJson(frame);
      if (!Array.isArray(detached.annotations)) {
        throw new TypeError("Observation annotations must be an array.");
      }

      // Advance the sequence after validation so a malformed frame cannot block a later valid one.
      this.sequence = detached.sequence;
      this.publish(detached);
    } catch (failure) {
      this.error(message(failure));
    }
  }

  /** Retires callbacks before cancelling the provider and invoking its cleanup once. */
  dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.retire();
    }
  }

  private retire(): void {
    // Invalidate callbacks before aborting because an abort listener can call back synchronously.
    ++this.generation;
    this.controller?.abort();
    this.controller = null;

    const cleanup = this.cleanup;
    // Detach cleanup before invoking provider code that might reenter the workbench.
    this.cleanup = null;

    try {
      cleanup?.();
    } catch (failure) {
      if (!this.disposed) {
        this.error(message(failure));
      }
    }
  }
}

function message(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
