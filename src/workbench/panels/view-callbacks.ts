import type { JsonValue } from "../../contracts/index.js";

/** Render-generation checks and edit effects supplied by the mounted controller. */
export interface PanelRenderCallbacks {
  /** Checks whether the render generation still represents the mounted panel. */
  current(generation: number): boolean;
  /** Commits a local panel input through its runtime.
   * @param id Declared field ID.
   * @param value Proposed local input.
   * @param generation Render generation that initiated the edit.
   * @param toggleGroupId Group whose eligible toggle header initiated the edit.
   * @returns True for an accepted or unchanged input, false for a rejected or stale edit.
   */
  edit(id: string, value: JsonValue, generation: number, toggleGroupId?: string): boolean;
}
