import type { FieldSchema, MetadataEntry } from "../../contracts/index.js";
import {
  COMPAT_METADATA_HINTS,
  METADATA_HINT_SCOPE,
  FieldMetadataRegistry,
  type FieldMetadataHint,
} from "../../application/index.js";

export { COMPAT_METADATA_HINTS, METADATA_HINT_SCOPE };
export type { MetadataHintScope, MetadataHintContext } from "../../application/index.js";

/** Runtime metadata extension that can decorate an individual browser field. */
export interface MetadataHint extends FieldMetadataHint {
  /** Applies a view-only decoration to the field frame. */
  readonly decorate?: (element: HTMLElement, entry: MetadataEntry, field: FieldSchema) => void;
}

/** Browser metadata hints share the headless field predicates and layout rules. */
export class MetadataHintRegistry extends FieldMetadataRegistry<MetadataHint> {
  /** Applies registered field decoration without interpreting unknown names. */
  decorate(element: HTMLElement, field: FieldSchema): void {
    for (const entry of field.metadata ?? []) {
      const hint = this.get(entry.name);
      if (hint?.scopes.includes(METADATA_HINT_SCOPE.field)) {
        hint.decorate?.(element, entry, field);
      }
    }
  }
}

/** Creates an independent registry containing the compatibility hints and optional browser extensions. */
export function createMetadataHintRegistry(extensions: readonly MetadataHint[] = []): MetadataHintRegistry {
  return new MetadataHintRegistry([...COMPAT_METADATA_HINTS, ...extensions]);
}

export const defaultMetadataHints = createMetadataHintRegistry();
