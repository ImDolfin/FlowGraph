import type {
  MetadataEntry as EditorMetadata,
  FieldSchema as EditorFieldSchema,
} from "../../contracts/index.js";
/** Horizontal alignment accepted by schema layout metadata. */
export const TEXT_ALIGNMENT = Object.freeze({ left: "left", center: "center", right: "right" } as const);

/** Normalized horizontal alignment. */
export type TextAlignment = (typeof TEXT_ALIGNMENT)[keyof typeof TEXT_ALIGNMENT];

/** Field and group kinds used by the normalized layout and its renderer. */
export const FIELD_LAYOUT_KIND = Object.freeze({
  field: "field",
  box: "box",
  conditional: "conditional",
  foldout: "foldout",
  horizontal: "horizontal",
  title: "title",
  tab: "tab",
  tabs: "tabs",
  toggle: "toggle",
  vertical: "vertical",
} as const);

export interface SchemaFieldLayoutField {
  field: EditorFieldSchema;
  horizontalLayout?: SchemaFieldHorizontalLayout;
  kind: typeof FIELD_LAYOUT_KIND.field;
}

export interface SchemaFieldHorizontalLayout {
  marginLeft: number;
  marginRight: number;
  width: number;
}

/** Schema Field Layout Group Base. */
export interface SchemaFieldLayoutGroupBase {
  groupId: string;
  horizontalLayout?: SchemaFieldHorizontalLayout;
  items: SchemaFieldLayoutItem[];
  label: string;
  order: number | null;
  visibilityMetadata: EditorMetadata[];
}

export interface SchemaFieldLayoutBox extends SchemaFieldLayoutGroupBase {
  centerLabel: boolean;
  kind: typeof FIELD_LAYOUT_KIND.box;
  showLabel: boolean;
}

export interface SchemaFieldLayoutConditional extends SchemaFieldLayoutGroupBase {
  kind: typeof FIELD_LAYOUT_KIND.conditional;
}

export interface SchemaFieldLayoutFoldout extends SchemaFieldLayoutGroupBase {
  expanded: boolean;
  kind: typeof FIELD_LAYOUT_KIND.foldout;
}

export interface SchemaFieldLayoutHorizontal extends SchemaFieldLayoutGroupBase {
  gap: number;
  kind: typeof FIELD_LAYOUT_KIND.horizontal;
  title: string;
}

export interface SchemaFieldLayoutTitle extends SchemaFieldLayoutGroupBase {
  alignment: TextAlignment;
  boldTitle: boolean;
  horizontalLine: boolean;
  indent: boolean;
  kind: typeof FIELD_LAYOUT_KIND.title;
  subtitle: string;
}

export interface SchemaFieldLayoutTab extends SchemaFieldLayoutGroupBase {
  kind: typeof FIELD_LAYOUT_KIND.tab;
  textColor: string;
}

export interface SchemaFieldLayoutTabs extends SchemaFieldLayoutGroupBase {
  hideSingleTab: boolean;
  kind: typeof FIELD_LAYOUT_KIND.tabs;
  paddingless: boolean;
  useFixedHeight: boolean;
}

export interface SchemaFieldLayoutToggle extends SchemaFieldLayoutGroupBase {
  kind: typeof FIELD_LAYOUT_KIND.toggle;
  title: string;
  toggleMember: string;
}

export interface SchemaFieldLayoutVertical extends SchemaFieldLayoutGroupBase {
  kind: typeof FIELD_LAYOUT_KIND.vertical;
}

export type SchemaFieldLayoutGroup =
  | SchemaFieldLayoutBox
  | SchemaFieldLayoutConditional
  | SchemaFieldLayoutFoldout
  | SchemaFieldLayoutHorizontal
  | SchemaFieldLayoutTab
  | SchemaFieldLayoutTabs
  | SchemaFieldLayoutTitle
  | SchemaFieldLayoutToggle
  | SchemaFieldLayoutVertical;

export type SchemaFieldLayoutItem = SchemaFieldLayoutField | SchemaFieldLayoutGroup;

/** Group Kind. */
export type GroupKind = SchemaFieldLayoutGroup["kind"];

/** Metadata collected across fields before a group becomes a layout node. */
export interface GroupDefinition {
  alignment?: TextAlignment;
  boldTitle?: boolean;
  centerLabel: boolean;
  expanded: boolean;
  gap?: number;
  groupId: string;
  horizontalLine?: boolean;
  indent?: boolean;
  kind: GroupKind;
  /** An omitted group order is derived from its descendants. */
  order: number | null;
  paddingless?: boolean;
  showLabel: boolean;
  subtitle?: string;
  tabName?: string;
  textColor?: string;
  title?: string;
  toggleMember?: string;
  useFixedHeight?: boolean;
  hideSingleTab?: boolean;
  visibilityMetadata: EditorMetadata[];
}
