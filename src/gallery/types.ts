import type { FieldControl, FieldSchema } from "../contracts/fields.js";
import type { EditorDocument, ElementTarget } from "../contracts/document.js";
import type { EditorSchema } from "../contracts/schema.js";
import type { JsonObject, JsonPath, JsonValue } from "../contracts/json.js";
import type { ActionProvider, DataOptionsProvider } from "../contracts/providers.js";
import { GALLERY_LAYOUT } from "../ui/gallery-preview.js";

export { GALLERY_LAYOUT } from "../ui/gallery-preview.js";

/** Additional representations used by the metadata parameter editor. */
export const GALLERY_PARAMETER = Object.freeze({
  optional: "optional",
  fieldReference: "field",
  colorFormat: "color",
} as const);

/** Typed input description used by a metadata parameter. */
export interface GalleryParameter {
  readonly label: string;
  readonly type: string;
  readonly nullable?: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly options?: readonly string[];
  readonly reference?: typeof GALLERY_PARAMETER.fieldReference;
  readonly itemDefault?: JsonValue;
  readonly format?: typeof GALLERY_PARAMETER.colorFormat;
}

/** Declarative metadata normalization applied to a detached field draft. */
export interface GalleryAttribute {
  readonly name: string;
  readonly scopes: readonly string[];
  readonly controls: readonly FieldControl[];
  readonly repeatable: boolean;
  readonly values: JsonObject;
  readonly parameters: Readonly<Record<string, GalleryParameter>>;
  readonly effects: readonly { readonly path: JsonPath; readonly parameter?: string; readonly value?: JsonValue }[];
  readonly priority?: number;
}

/** One independently editable entity/context within a preset. */
export interface GalleryContext {
  readonly id: string;
  readonly label: string;
  readonly schema: EditorSchema;
  readonly document: EditorDocument;
  readonly target: ElementTarget;
  /** Optional unprojected settings used to rebuild fields when metadata is removed. */
  readonly baseFields?: readonly FieldSchema[];
  readonly controls?: readonly { readonly fieldId: string; readonly label: string }[];
}

/** A neutral, resettable metadata example. */
export interface GalleryPreset {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly metadataNames: readonly string[];
  readonly declaration: string;
  readonly instructions: string;
  readonly expectedBehavior: string;
  readonly contexts: readonly GalleryContext[];
}

/** Detached examples and the metadata parameter declarations they demonstrate. */
export interface GalleryCatalog {
  readonly presets: readonly GalleryPreset[];
  readonly attributes: readonly GalleryAttribute[];
}

/** Application providers remain optional and own their own endpoint/action behavior. */
export interface InspectorGalleryOptions {
  readonly catalog: GalleryCatalog;
  /** Overlay preserves the floating detail view; columns separates examples, preview and metadata into responsive panes. */
  readonly layout?: (typeof GALLERY_LAYOUT)[keyof typeof GALLERY_LAYOUT];
  readonly initialCaseId?: string;
  readonly initialContext?: string;
  readonly dataOptions?: DataOptionsProvider;
  readonly actions?: ActionProvider;
  /** Application branding/menu projected from the gallery's light DOM; disposal restores its original parent and slot. */
  readonly toolbarStart?: HTMLElement;
  /** Reprojects application-owned presentation/actions after disposable metadata edits. Must be synchronous and detached. */
  readonly projectSchema?: (schema: EditorSchema, target: ElementTarget, document: EditorDocument) => EditorSchema;
  readonly onSelectionChange?: (selection: GallerySelection) => void;
}

/** The selected example identity, separate from its disposable authored experiment. */
export interface GallerySelection {
  readonly caseId: string;
  readonly context: string;
}

/** Lifetime boundary for an isolated gallery and its nested workbench. */
export interface InspectorGallery {
  readonly root: HTMLElement;
  readonly snapshot: GallerySelection;
  select(caseId: string, context?: string): void;
  /** Focuses an authored entity for an application-supplied explicit action. */
  focus(target: ElementTarget): void;
  dispose(): void;
}
