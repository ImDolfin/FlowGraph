import type { JsonValue } from "../../contracts/index.js";

/** Render-generation checks and edit effects supplied by the mounted controller. */
export interface PanelRenderCallbacks {
  /** Checks whether the render generation still represents the mounted panel. */
  current(generation: number): boolean;
  /** Commits a local panel input through its runtime. */
  edit(id: string, value: JsonValue, generation: number, toggleGroupId?: string): void;
}
