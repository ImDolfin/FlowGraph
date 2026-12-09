import type { ObservationFrame } from "../../contracts/index.js";

/** Optional observation stream. Return a cleanup function; none of these values are authored. */
export interface ObservationProvider {
  /** Publishes full snapshots for one document and returns a function that ends the subscription. */
  subscribe(documentId: string, publish: (frame: ObservationFrame) => void, signal: AbortSignal): () => void;
}
