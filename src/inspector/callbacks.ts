import type { DocumentSnapshot } from "../editing/types.js";

/** Publications delegated to the owning inspector lifetime. */
export interface InspectorCallbacks {
  /** Tests the render generation and captured authored context. */
  current(snapshot: DocumentSnapshot, generation: number): boolean;
  /** Tests whether the render generation is still active. */
  rendering(generation: number): boolean;
  /** Reconciles the mounted view. */
  refresh(): void;
  /** Publishes an accepted edit to the host. */
  changed(): void;
  /** Displays feedback for the current target. */
  message(text: string, error: boolean): void;
}
