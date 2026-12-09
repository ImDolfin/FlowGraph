import { type FieldSchema } from "../../contracts/index.js";
import { type BindingContext } from "../../model/index.js";
import { matchesFieldGroup, type FieldMetadataRules } from "../../application/index.js";
import { FIELD_LAYOUT_KIND, type SchemaFieldLayoutItem } from "./layout-model.js";

/** Instance-local group preferences and the normalized field nodes to arrange. */
export interface InspectorLayoutOptions {
  readonly fields: readonly FieldSchema[];
  /** Schema fields available to conditions, including fields omitted from this layout. */
  readonly referenceFields?: readonly FieldSchema[];
  readonly context: BindingContext;
  /** Complete field-owning entity, separately from graph-target request bindings. */
  readonly fieldTarget?: unknown;
  readonly elements: ReadonlyMap<string, HTMLElement>;
  readonly tabs: Map<string, string>;
  readonly foldouts: Map<string, boolean>;
  readonly metadataHints?: FieldMetadataRules;
  /** Uses an existing schema layout when the owner already projected it. */
  readonly layout?: readonly SchemaFieldLayoutItem[];
  readonly commit: (field: FieldSchema, value: boolean, groupId: string) => void;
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
    : matchesFieldGroup(item, options.referenceFields ?? options.fields, fieldTarget) &&
      item.items.some((child) => visible(context, child));
}
