import { type ActionProvider, type DataOptionsProvider, type OperationProvider } from "../contracts/providers.js";
import { EditorServices } from "../services/editor-services.js";
import { type MetadataHintRegistry } from "../fields/metadata-registry.js";
import { PANEL_ATTRIBUTES } from "./dom-hooks.js";

/** Selects panel-owned disclosure groups. */
export const PANEL_LAYOUT_GROUP_SELECTOR = `[${PANEL_ATTRIBUTES.layoutGroup}]`;
/** Root identity for generated layout paths. */
export const PANEL_LAYOUT_ROOT = "layout";
/** Separates generated layout path segments. */
export const PANEL_LAYOUT_PATH_SEPARATOR = "/";
/** Feedback for options with missing required inputs. */
export const OPTIONS_WAITING_LABEL = "Waiting for required values.";
/** Caption for explicit retry controls. */
export const RETRY_LABEL = "Retry";

/** Focused capabilities used to generate one schema-declared panel. */
export interface CustomPanelControllerOptions {
  readonly services?: EditorServices;
  readonly metadataHints?: MetadataHintRegistry;
  readonly dataOptions?: DataOptionsProvider;
  readonly operations?: OperationProvider;
  readonly actions?: ActionProvider;
  readonly onChange: () => void;
}

/** Captures one panel control identity and optional text selection. */
export interface FocusSnapshot {
  readonly layoutGroup?: string;
  readonly field?: string;
  readonly action?: string;
  readonly list?: string;
  /** Serialized key retains the distinction between string and numeric row IDs. */
  readonly row?: string;
  readonly index: number;
  readonly start: number | null;
  readonly end: number | null;
}
