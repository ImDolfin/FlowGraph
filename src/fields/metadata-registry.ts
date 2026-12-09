import { METADATA_FIELD_KEYS, METADATA_NAMES } from "../contracts/metadata.js";
import type { BindingContext } from "../bindings/evaluate.js";
import { equalJson, readPath } from "../bindings/json-path.js";
import type { FieldSchema } from "../contracts/fields.js";
import type { MetadataEntry } from "../contracts/json.js";

/** Scopes available to runtime metadata hint registrations. */
export const METADATA_HINT_SCOPE = Object.freeze({ field: "field", element: "element", layout: "layout" } as const);

/** Determines which registered metadata predicate to evaluate. */
export const METADATA_HINT_CHECK = Object.freeze({ visible: "visible", enabled: "enabled" } as const);

/** Metadata condition property containing an optional exact comparison value. */
export const METADATA_RULE_VALUE_KEY = "value";

/** Presentation scopes supported by a metadata hint. Hints never execute authored expressions. */
export type MetadataHintScope = (typeof METADATA_HINT_SCOPE)[keyof typeof METADATA_HINT_SCOPE];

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

    // Copy the scopes so callers cannot change where a registered hint applies.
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
  matches(kind: (typeof METADATA_HINT_CHECK)[keyof typeof METADATA_HINT_CHECK], context: MetadataHintContext): boolean {
    return (context.field.metadata ?? []).every((entry) => {
      const hint = this.hints.get(entry.name);
      return !hint?.scopes.includes(METADATA_HINT_SCOPE.field) || !hint[kind] || hint[kind]!(entry, context);
    });
  }

  /** Applies registered field decoration without interpreting unknown names. */
  decorate(element: HTMLElement, field: FieldSchema): void {
    for (const entry of field.metadata ?? []) {
      const hint = this.hints.get(entry.name);
      if (hint?.scopes.includes(METADATA_HINT_SCOPE.field)) {
        hint.decorate?.(element, entry, field);
      }
    }
  }

  /** Resolves registered layout adapters into a detached field view definition. */
  layout(field: FieldSchema): FieldSchema {
    let changed = false;
    // An adapter can emit several layout entries in the original hint's position.
    const metadata = (field.metadata ?? []).flatMap((entry) => {
      const hint = this.hints.get(entry.name);
      if (!hint?.scopes.includes(METADATA_HINT_SCOPE.layout) || !hint.layout) {
        return [entry];
      }

      changed = true;
      return hint.layout(entry, field);
    });

    return changed ? { ...field, metadata } : field;
  }
}

const matchesReference = (entry: MetadataEntry, context: MetadataHintContext): boolean => {
  const field = context.fields.find((field) => field.id === entry.values[METADATA_FIELD_KEYS.fieldName]);
  if (!field) {
    return false;
  }

  try {
    const value = readPath(context.target, field.binding);
    // An explicit false or null comparison must use JSON equality. Omitting the value means a truthiness check.
    return Object.hasOwn(entry.values, METADATA_RULE_VALUE_KEY)
      ? value.found && equalJson(value.value, entry.values[METADATA_RULE_VALUE_KEY])
      : value.found && Boolean(value.value);
  } catch {
    return false;
  }
};

/** Compatibility presentation vocabulary. Prefer first-class schema properties in new integrations. */
export const COMPAT_METADATA_HINTS: readonly MetadataHint[] = Object.freeze([
  { name: METADATA_NAMES.ShowIf, scopes: [METADATA_HINT_SCOPE.field], visible: matchesReference },
  {
    name: METADATA_NAMES.HideIf,
    scopes: [METADATA_HINT_SCOPE.field],
    visible: (entry, context) => !matchesReference(entry, context),
  },
  { name: METADATA_NAMES.EnableIf, scopes: [METADATA_HINT_SCOPE.field], enabled: matchesReference },
  {
    name: METADATA_NAMES.DisableIf,
    scopes: [METADATA_HINT_SCOPE.field],
    enabled: (entry, context) => !matchesReference(entry, context),
  },
  ...[
    METADATA_NAMES.HideLabel,
    METADATA_NAMES.HideInInspector,
    METADATA_NAMES.ToggleLeft,
    METADATA_NAMES.DelayedProperty,
    METADATA_NAMES.TextArea,
    METADATA_NAMES.MultiLineProperty,
    METADATA_NAMES.DisplayAsString,
    METADATA_NAMES.EnumToggleButtons,
    METADATA_NAMES.EnumPaging,
    METADATA_NAMES.SelectionList,
    METADATA_NAMES.Title,
    METADATA_NAMES.InfoBox,
    METADATA_NAMES.DetailedInfoBox,
    METADATA_NAMES.PropertySpace,
    METADATA_NAMES.Indent,
    METADATA_NAMES.GUIColor,
    METADATA_NAMES.PropertyTooltip,
    METADATA_NAMES.SuffixLabel,
    METADATA_NAMES.Wrap,
    METADATA_NAMES.ProgressBar,
    METADATA_NAMES.PropertyOrder,
  ].map((name) => ({ name, scopes: [METADATA_HINT_SCOPE.field] as const })),
  { name: METADATA_NAMES.TypeInfoBox, scopes: [METADATA_HINT_SCOPE.element] },
  ...[
    METADATA_NAMES.BoxGroup,
    METADATA_NAMES.FoldoutGroup,
    METADATA_NAMES.TitleGroup,
    METADATA_NAMES.HorizontalGroup,
    METADATA_NAMES.VerticalGroup,
    METADATA_NAMES.ToggleGroup,
    METADATA_NAMES.ShowIfGroup,
    METADATA_NAMES.HideIfGroup,
    METADATA_NAMES.TabGroup,
  ].map((name) => ({ name, scopes: [METADATA_HINT_SCOPE.layout] as const })),
]);

/** Creates an independent registry containing the compatibility hints and optional host extensions. */
export function createMetadataHintRegistry(extensions: readonly MetadataHint[] = []): MetadataHintRegistry {
  return new MetadataHintRegistry([...COMPAT_METADATA_HINTS, ...extensions]);
}

export const defaultMetadataHints = createMetadataHintRegistry();
