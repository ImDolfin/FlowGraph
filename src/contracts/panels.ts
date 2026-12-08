import type { Condition, OperationBinding, ValueBinding } from "./bindings.js";
import type { FieldSchema } from "./fields.js";
import type { JsonObject, JsonPath, MetadataEntry, ValueShape } from "./json.js";

/** Detached transient panel state used by bindings; it is not part of the authored document. */
export interface PanelState {
  readonly values: JsonObject;
  readonly results: JsonObject;
  readonly selection: Readonly<Record<string, readonly (string | number)[]>>;
  readonly observation: JsonObject;
}

/** Semantic endpoint contract. Routes, authentication and handlers belong to the integration. */
export interface OperationSchema {
  readonly id: string;
  readonly effect: "read" | "command";
  readonly request: ValueShape;
  readonly response: ValueShape;
  readonly description?: string;
  readonly extensions?: JsonObject;
}

/** Initial docking; floating geometry remains instance UI state. */
export type DockSide = "left" | "right" | "top" | "bottom" | "floating";

/** Shared identity and presentation for every panel. */
export interface PanelPresentation {
  readonly id: string;
  readonly title: string;
  readonly dock?: DockSide;
  readonly visible?: boolean;
  /** Panels with the same group share one shell, visibility and geometry, with one active tab. */
  readonly tabGroup?: { readonly id: string; readonly title: string };
  readonly metadata?: readonly MetadataEntry[];
}

/** Schema declarations of editor-owned panel behavior. */
export interface BuiltInPanelSchema extends PanelPresentation {
  readonly kind: "builtin";
  readonly role: "graph" | "inspector" | "catalog" | "document" | "navigation" | "validation" | "console" | "json";
  /** Limits document panels to these schema field IDs, preserving the declared order. */
  readonly fields?: readonly string[];
  /** Optional catalog type filters; absent lists keep the full matching definition catalog. */
  readonly catalog?: { readonly nodes?: readonly string[]; readonly blocks?: readonly string[] };
}

/** A read response stored under panel.results[id]; only read operations may refresh automatically. */
export interface PanelRead {
  readonly id: string;
  readonly operation: OperationBinding;
  readonly refresh: readonly ("open" | "selection" | "input" | "manual")[];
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
  | { readonly kind: "field" | "list" | "action" | "read"; readonly id: string }
  | {
      readonly kind: "group";
      readonly title?: string;
      readonly orientation?: "horizontal" | "vertical";
      /** Renders a disclosure whose open state survives panel observation updates. */
      readonly collapsible?: boolean;
      /** Initial disclosure state; defaults to true. */
      readonly expanded?: boolean;
      readonly items: readonly PanelLayoutItem[];
    };

/** A generated application panel, with no browser component or callback in its wire schema. */
export interface CustomPanelSchema extends PanelPresentation {
  readonly kind: "custom";
  readonly initialValues?: JsonObject;
  readonly fields: readonly FieldSchema[];
  readonly lists: readonly PanelList[];
  readonly reads: readonly PanelRead[];
  readonly actions: readonly PanelAction[];
  readonly layout?: readonly PanelLayoutItem[];
}

/** Built-in and generated panels share one registration and docking system. */
export type PanelSchema = BuiltInPanelSchema | CustomPanelSchema;
