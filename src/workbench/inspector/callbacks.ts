import type { InspectorRenderState } from "./types.js";

/** Publications delegated to the owning inspector lifetime. */
export interface InspectorCallbacks {
  /** Tests the render generation and captured authored context. */
  current(state: InspectorRenderState): boolean;
  /** Checks the view generation alone. */
  rendering(generation: number): boolean;
  /** Reconciles the mounted view. */
  refresh(): void;
  /** Publishes an accepted edit to the host. */
  changed(): void;
  /** Displays feedback for the current target. */
  message(text: string, error: boolean): void;
}
