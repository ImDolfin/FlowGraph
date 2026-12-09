// The main entry combines contract, model and browser APIs for consumers that need the full editor.
export * from "./contracts/json.js";
export { METADATA_NAMES } from "./contracts/metadata.js";
export * from "./contracts/version.js";
export * from "./contracts/document.js";
export * from "./contracts/bindings.js";
export * from "./contracts/fields.js";
export * from "./contracts/panels.js";
export * from "./contracts/schema.js";
export * from "./contracts/providers.js";
export * from "./contracts/serialization.js";
export * from "./editing/types.js";
export type { DocumentDraft } from "./editing/document-draft.js";
export { DocumentModel } from "./editing/document-model.js";
export {
  canCreateBlock,
  canCreateConnection,
  canPasteBlocks,
  getNodeRules,
  hasElementTarget,
  getCompatibleNodeInputs,
} from "./editing/permissions.js";
export { mountWorkbench } from "./workbench/mount-workbench.js";
export type {
  Workbench,
  WorkbenchOptions,
  WorkbenchStorage,
  WorkbenchPreferences,
  WorkbenchPanelState,
  WorkbenchUiSnapshot,
} from "./workbench/types.js";
export type { GraphConnectionStyle, GraphViewport, GraphViewSnapshot } from "./graph/types.js";
export { GRAPH_CONNECTION_STYLE } from "./graph/types.js";
export { parseGraphViewport } from "./graph/interactions/geometry.js";
export type { CustomPanelSnapshot, PanelOperationStatus } from "./panels/types.js";
export * from "./gallery/types.js";
export { mountInspectorGallery } from "./gallery/mount-gallery.js";
export {
  createGalleryFieldDraft,
  compileGalleryField,
  getUniqueGalleryFieldName,
  remapGalleryMetadata,
} from "./gallery/model.js";
export { getInspectorGalleryAttributes } from "./gallery/attributes.js";

export * from "./core/indexes.js";
export * from "./contracts/error.js";
export { getCreateConnectionPermission, getCreateBlockPermission } from "./editing/permissions.js";
export { CommandRegistry, type EditorCommand } from "./ui/commands.js";
export type {
  PanelContext,
  PanelView,
  PanelContentFactory,
  WorkbenchGraph,
  WorkbenchEventMap,
} from "./workbench/types.js";
export {
  MetadataHintRegistry,
  createMetadataHintRegistry,
  COMPAT_METADATA_HINTS,
  METADATA_HINT_SCOPE,
} from "./fields/metadata-registry.js";
export { canConnect } from "./core/connection.js";
export { EditorServices, type EditorServiceProviders } from "./services/editor-services.js";
export { RequestScope, type ScopedRequest } from "./services/request-scope.js";
export type { MetadataHint, MetadataHintScope, MetadataHintContext } from "./fields/metadata-registry.js";
export type { GraphViewOptions } from "./graph/interaction-controller.js";
export type { KeyValueStorage } from "./ui/dom.js";
