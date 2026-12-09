import { METADATA_FIELD_KEYS, METADATA_NAMES } from "../contracts/metadata.js";
import { type FieldSchema } from "../contracts/fields.js";
import { type BindingContext } from "../bindings/evaluate.js";
import { matchesMetadataRule } from "./metadata.js";
import { FIELD_LAYOUT_KIND, type SchemaFieldLayoutItem } from "./layout-model.js";
import { type MetadataHintRegistry } from "./metadata-registry.js";

/** Instance-local group preferences and the normalized field nodes to arrange. */
export interface InspectorLayoutOptions {
  readonly fields: readonly FieldSchema[];
  readonly context: BindingContext;
  /** Complete field-owning entity, separately from graph-target request bindings. */
  readonly fieldTarget?: unknown;
  readonly elements: ReadonlyMap<string, HTMLElement>;
  readonly tabs: Map<string, string>;
  readonly foldouts: Map<string, boolean>;
  readonly metadataHints?: MetadataHintRegistry;
  readonly commit: (field: FieldSchema, value: boolean) => void;
}

/** Layout Context. */
export type LayoutContext = {
  document: Document;
  options: InspectorLayoutOptions;
  fieldTarget: unknown;
  element: <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string) => HTMLElementTagNameMap[K];
};

/** Visible. */
export function visible(context: LayoutContext, item: SchemaFieldLayoutItem): boolean {
  const { options, fieldTarget } = context;
  // A group needs at least one visible descendant in addition to passing its own conditions.
  return item.kind === FIELD_LAYOUT_KIND.field
    ? Boolean(options.elements.get(item.field.id) && !options.elements.get(item.field.id)!.hidden)
    : item.visibilityMetadata.every((rule) =>
        rule.name === METADATA_NAMES.ShowIfGroup
          ? matchesMetadataRule(rule, METADATA_FIELD_KEYS.condition, options.fields, fieldTarget)
          : !matchesMetadataRule(rule, METADATA_FIELD_KEYS.condition, options.fields, fieldTarget),
      ) && item.items.some((child) => visible(context, child));
}
