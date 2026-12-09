// Public entry point for mounting and configuring the workbench.
export { mountWorkbench } from "./workbench/mount-workbench.js";
export type * from "./workbench/types.js";
export type * from "./graph/types.js";
export { GRAPH_CONNECTION_STYLE } from "./graph/types.js";
export { parseGraphViewport } from "./graph/interactions/geometry.js";
export { CommandRegistry, type EditorCommand } from "./ui/commands.js";
export { EditorServices, type EditorServiceProviders } from "./services/editor-services.js";
export { RequestScope, type ScopedRequest } from "./services/request-scope.js";
export {
  MetadataHintRegistry,
  createMetadataHintRegistry,
  COMPAT_METADATA_HINTS,
  METADATA_HINT_SCOPE,
} from "./fields/metadata-registry.js";
export type { MetadataHint, MetadataHintScope, MetadataHintContext } from "./fields/metadata-registry.js";
export type { GraphViewOptions } from "./graph/interaction-controller.js";
export type { KeyValueStorage } from "./ui/dom.js";
