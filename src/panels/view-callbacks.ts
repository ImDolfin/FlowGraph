import type { JsonValue } from "../contracts/json.js";
import type { RequestContext } from "../contracts/providers.js";

/** Render-generation checks and edit effects supplied by the mounted controller. */
export interface PanelRenderCallbacks {
  /** Checks the render generation and also fences provider replies by their captured model context. */
  current(generation: number, context?: RequestContext): boolean;
  /** Reconciles the mounted view after a retry. */
  render(): void;
  /** Commits a local panel input through its runtime. */
  edit(id: string, value: JsonValue, generation: number, groupHeader?: boolean): void;
}
