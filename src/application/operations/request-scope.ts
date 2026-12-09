/** One captured request lifetime. Check current before publishing even when a provider ignores cancellation. */
export interface ScopedRequest<T> {
  readonly context: T;
  readonly signal: AbortSignal;
  current(): boolean;
  retire(): void;
}

/** Owns concurrent requests in one consumer generation. Context changes retire all earlier requests. */
export class RequestScope<T = unknown> {
  private readonly requests = new Set<AbortController>();
  private generation = 0;
  private disposed = false;

  /** Captures a request with an optional additional current-context predicate. */
  capture(context: T, isCurrent: (context: T) => boolean = () => true): ScopedRequest<T> {
    const controller = new AbortController(),
      generation = this.generation;
    if (this.disposed) {
      controller.abort();
    } else {
      this.requests.add(controller);
    }

    const retire = () => {
      controller.abort();
      this.requests.delete(controller);
    };

    // A generation change invalidates every captured request, even if its provider ignores abort.
    return {
      context,
      signal: controller.signal,
      current: () =>
        !this.disposed && !controller.signal.aborted && generation === this.generation && isCurrent(context),
      retire,
    };
  }

  /** Runs a request and publishes only while its captured lifetime and context remain current. */
  async run<R>(
    context: T,
    load: (signal: AbortSignal) => Promise<R>,
    publish: (result: R) => void,
    isCurrent?: (context: T) => boolean,
  ): Promise<boolean> {
    const request = this.capture(context, isCurrent);
    try {
      if (!request.current()) {
        return false;
      }

      const result = await load(request.signal);
      // Providers can finish after cancellation, so check again before publishing.
      if (!request.current()) {
        return false;
      }

      publish(result);
      return true;
    } catch (failure) {
      if (request.current()) {
        throw failure;
      }

      // Failures from retired requests belong to an old view and should not replace its current state.
      return false;
    } finally {
      request.retire();
    }
  }

  /** Invalidates this generation and aborts its pending requests. New requests may still be started. */
  retire(): void {
    ++this.generation;
    for (const request of this.requests) {
      request.abort();
    }

    this.requests.clear();
  }

  /** Permanently retires the consumer. Repeated disposal is safe. */
  dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.retire();
    }
  }
}
