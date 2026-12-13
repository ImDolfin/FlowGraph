import type { Condition, OperationBinding, ValueBinding } from "./bindings.js";
import type { FieldSchema } from "./fields.js";
import type { JsonObject, JsonPath, MetadataEntry, ValueShape } from "./json.js";

/** Identifies editor-owned and application-defined panel schemas. */
export const PANEL_KIND = Object.freeze({
  builtin: "builtin",
  custom: "custom",
} as const);

/** Identifies the behavior of an editor-owned panel. */
export const PANEL_ROLE = Object.freeze({
  graph: "graph",
  inspector: "inspector",
  catalog: "catalog",
  document: "document",
  navigation: "navigation",
  validation: "validation",
  console: "console",
  json: "json",
} as const);

/** Specifies an initial attachment edge or floating placement. */
export const DOCK_SIDE = Object.freeze({
  left: "left",
  right: "right",
  top: "top",
  bottom: "bottom",
  floating: "floating",
} as const);

/** Identifies a panel catalog reference or a layout group. */
export const PANEL_LAYOUT_KIND = Object.freeze({
  field: "field",
  list: "list",
  action: "action",
  read: "read",
  group: "group",
} as const);

/** Specifies the flow of items in a panel layout group. */
export const PANEL_ORIENTATION = Object.freeze({
  horizontal: "horizontal",
  vertical: "vertical",
} as const);

/** Identifies the roots available to generated-panel bindings. */
export const PANEL_STATE_FIELD = Object.freeze({
  values: "values",
  results: "results",
  selection: "selection",
  observation: "observation",
} as const);

/** Identifies when a generated panel refreshes a read. */
export const PANEL_READ_TRIGGER = Object.freeze({
  open: "open",
  selection: "selection",
  input: "input",
  manual: "manual",
} as const);

/** Distinguishes read operations from commands. */
export const OPERATION_EFFECT = Object.freeze({
  read: "read",
  command: "command",
} as const);

/** Detached transient panel state used by bindings; it is not part of the authored document. */
export interface PanelState {
  readonly [PANEL_STATE_FIELD.values]: JsonObject;
  readonly [PANEL_STATE_FIELD.results]: JsonObject;
  readonly [PANEL_STATE_FIELD.selection]: Readonly<Record<string, readonly (string | number)[]>>;
  readonly [PANEL_STATE_FIELD.observation]: JsonObject;
}

/** Semantic endpoint contract. Routes, authentication and handlers belong to the integration. */
export interface OperationSchema {
  readonly id: string;
  readonly effect: (typeof OPERATION_EFFECT)[keyof typeof OPERATION_EFFECT];
  readonly request: ValueShape;
  readonly response: ValueShape;
  readonly description?: string;
  readonly extensions?: JsonObject;
}

/** Initial docking; floating geometry remains instance UI state. */
export type DockSide = (typeof DOCK_SIDE)[keyof typeof DOCK_SIDE];

/** Shared identity and presentation for every panel. */
export interface PanelPresentation {
  readonly id: string;
  readonly title: string;
  readonly dock?: DockSide;
  readonly visible?: boolean;
  /** Shows an individual shortcut in the workbench toolbar when true. Defaults to false. */
  readonly showInToolbar?: boolean;
  /** Panels with the same group share one shell, visibility and geometry, with one active tab. */
  readonly tabGroup?: { readonly id: string; readonly title: string };
  readonly metadata?: readonly MetadataEntry[];
}

/** Schema declarations of editor-owned panel behavior. */
export interface BuiltInPanelSchema extends PanelPresentation {
  readonly kind: typeof PANEL_KIND.builtin;
  readonly role: (typeof PANEL_ROLE)[keyof typeof PANEL_ROLE];
  /** Limits document panels to these schema field IDs, preserving the declared order. */
  readonly fields?: readonly string[];
  /** Optional catalog type filters; absent lists keep the full matching definition catalog. */
  readonly catalog?: { readonly nodes?: readonly string[]; readonly blocks?: readonly string[] };
}

/** A read response stored under panel.results[id]; only read operations may refresh automatically. */
export interface PanelRead {
  readonly id: string;
  readonly operation: OperationBinding;
  readonly refresh: ReadonlyArray<(typeof PANEL_READ_TRIGGER)[keyof typeof PANEL_READ_TRIGGER]>;
}

/** A displayed list with stable row keys and exact row-relative column paths. */
export interface PanelList {
  readonly id: string;
  readonly label: string;
  readonly items: ValueBinding;
  readonly rowKey: JsonPath;
  /** Shows row-selection checkboxes unless explicitly false. */
  readonly selectable?: boolean;
  readonly columns: readonly { readonly id: string; readonly label: string; readonly value: JsonPath }[];
}

/** A user-triggered named operation. Returned graph edits use the action-provider contract. */
export interface PanelAction {
  readonly id: string;
  readonly label: string;
  readonly fieldId?: string;
  readonly operation: OperationBinding;
  readonly enabledWhen?: Condition;
}

/** Ordered layout references; definitions remain in their panel catalogs. */
export type PanelLayoutItem =
  | {
      readonly kind: Exclude<(typeof PANEL_LAYOUT_KIND)[keyof typeof PANEL_LAYOUT_KIND], typeof PANEL_LAYOUT_KIND.group>;
      readonly id: string;
    }
  | {
      readonly kind: typeof PANEL_LAYOUT_KIND.group;
      readonly title?: string;
      readonly orientation?: (typeof PANEL_ORIENTATION)[keyof typeof PANEL_ORIENTATION];
      /** Renders a disclosure whose open state survives panel observation updates. */
      readonly collapsible?: boolean;
      /** Initial disclosure state; defaults to true. */
      readonly expanded?: boolean;
      readonly items: readonly PanelLayoutItem[];
    };

/** A generated application panel, with no browser component or callback in its wire schema.
 * Its layout refers to the fields, lists, reads and actions declared here.
 */
export interface CustomPanelSchema extends PanelPresentation {
  readonly kind: typeof PANEL_KIND.custom;
  readonly initialValues?: JsonObject;
  readonly fields: readonly FieldSchema[];
  readonly lists: readonly PanelList[];
  readonly reads: readonly PanelRead[];
  readonly actions: readonly PanelAction[];
  readonly layout?: readonly PanelLayoutItem[];
}

/** Built-in and generated panels share one registration and docking system. */
export type PanelSchema = BuiltInPanelSchema | CustomPanelSchema;
