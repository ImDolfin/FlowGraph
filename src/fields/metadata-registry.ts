import type { BindingContext } from "../bindings/evaluate.js";
import { equalJson, readPath } from "../bindings/json-path.js";
import type { FieldSchema } from "../contracts/fields.js";
import type { MetadataEntry } from "../contracts/json.js";

/** Presentation scopes supported by a metadata hint. Hints never execute authored expressions. */
export type MetadataHintScope = "field" | "element" | "layout";

/** Data supplied to a registered field visibility or enablement rule. */
export interface MetadataHintContext {
  readonly field: FieldSchema;
  readonly fields: readonly FieldSchema[];
  readonly context: BindingContext;
  readonly target: unknown;
}

/** Runtime presentation extension supplied by an integration, separately from schema metadata. */
export interface MetadataHint {
  readonly name: string;
  readonly scopes: readonly MetadataHintScope[];
  readonly visible?: (entry: MetadataEntry, context: MetadataHintContext) => boolean;
  readonly enabled?: (entry: MetadataEntry, context: MetadataHintContext) => boolean;
  readonly decorate?: (element: HTMLElement, entry: MetadataEntry, field: FieldSchema) => void;
  /** Projects a host hint into compatibility layout hints for the view; authored metadata is retained. */
  readonly layout?: (entry: MetadataEntry, field: FieldSchema) => readonly MetadataEntry[];
}

/** Instance-owned exact-name hint registry. Unknown metadata remains untouched. */
export class MetadataHintRegistry {
  private readonly hints = new Map<string, MetadataHint>();

  constructor(hints: readonly MetadataHint[] = []) {
    for (const hint of hints) {
      this.register(hint);
    }
  }

  /** Registers a unique runtime hint; returns an idempotent removal function. */
  register(hint: MetadataHint): () => void {
    if (!hint.name || this.hints.has(hint.name)) {
      throw new TypeError(`Metadata hint already registered or unnamed: ${hint.name}`);
    }

    const stored = Object.freeze({ ...hint, scopes: Object.freeze([...hint.scopes]) });
    this.hints.set(hint.name, stored);

    return () => {
      if (this.hints.get(hint.name) === stored) {
        this.hints.delete(hint.name);
      }
    };
  }

  /** Looks up a hint without changing its authored entry or values. */
  get(name: string): MetadataHint | undefined {
    return this.hints.get(name);
  }

  /** Requires every registered field condition of the requested kind to pass. */
  matches(kind: "visible" | "enabled", context: MetadataHintContext): boolean {
    return (context.field.metadata ?? []).every((entry) => {
      const hint = this.hints.get(entry.name);
      return !hint?.scopes.includes("field") || !hint[kind] || hint[kind]!(entry, context);
    });
  }

  /** Applies registered field decoration without interpreting unknown names. */
  decorate(element: HTMLElement, field: FieldSchema): void {
    for (const entry of field.metadata ?? []) {
      const hint = this.hints.get(entry.name);
      if (hint?.scopes.includes("field")) {
        hint.decorate?.(element, entry, field);
      }
    }
  }

  /** Resolves registered layout adapters into a detached field view definition. */
  layout(field: FieldSchema): FieldSchema {
    let changed = false;
    const metadata = (field.metadata ?? []).flatMap((entry) => {
      const hint = this.hints.get(entry.name);
      if (!hint?.scopes.includes("layout") || !hint.layout) {
        return [entry];
      }

      changed = true;
      return hint.layout(entry, field);
    });

    return changed ? { ...field, metadata } : field;
  }
}

const matchesReference = (entry: MetadataEntry, context: MetadataHintContext): boolean => {
  const field = context.fields.find((field) => field.id === entry.values.fieldName);
  if (!field) {
    return false;
  }

  try {
    const value = readPath(context.target, field.binding);
    return Object.hasOwn(entry.values, "value")
      ? value.found && equalJson(value.value, entry.values.value)
      : value.found && Boolean(value.value);
  } catch {
    return false;
  }
};

/** Compatibility presentation vocabulary. Prefer first-class schema properties in new integrations. */
export const COMPAT_METADATA_HINTS: readonly MetadataHint[] = Object.freeze([
  { name: "ShowIf", scopes: ["field"], visible: matchesReference },
  { name: "HideIf", scopes: ["field"], visible: (entry, context) => !matchesReference(entry, context) },
  { name: "EnableIf", scopes: ["field"], enabled: matchesReference },
  { name: "DisableIf", scopes: ["field"], enabled: (entry, context) => !matchesReference(entry, context) },
  ...[
    "HideLabel",
    "HideInInspector",
    "ToggleLeft",
    "DelayedProperty",
    "TextArea",
    "MultiLineProperty",
    "DisplayAsString",
    "EnumToggleButtons",
    "EnumPaging",
    "SelectionList",
    "Title",
    "InfoBox",
    "DetailedInfoBox",
    "PropertySpace",
    "Indent",
    "GUIColor",
    "PropertyTooltip",
    "SuffixLabel",
    "Wrap",
    "ProgressBar",
    "PropertyOrder",
  ].map((name) => ({ name, scopes: ["field"] as const })),
  { name: "TypeInfoBox", scopes: ["element"] },
  ...[
    "BoxGroup",
    "FoldoutGroup",
    "TitleGroup",
    "HorizontalGroup",
    "VerticalGroup",
    "ToggleGroup",
    "ShowIfGroup",
    "HideIfGroup",
    "TabGroup",
  ].map((name) => ({ name, scopes: ["layout"] as const })),
]);

/** Creates an independent registry containing the compatibility hints and optional host extensions. */
export function createMetadataHintRegistry(extensions: readonly MetadataHint[] = []): MetadataHintRegistry {
  return new MetadataHintRegistry([...COMPAT_METADATA_HINTS, ...extensions]);
}

export const defaultMetadataHints = createMetadataHintRegistry();
