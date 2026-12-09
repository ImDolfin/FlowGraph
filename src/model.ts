/** Local editing and indexed permission helpers, usable without browser globals.
 * This entry exposes the model without requiring the browser workbench.
 */
export * from "./editing/types.js";
export type { DocumentDraft } from "./editing/document-draft.js";
export { DocumentModel } from "./editing/document-model.js";
export {
  canCreateBlock,
  canCreateConnection,
  canPasteBlocks,
  getCompatibleNodeInputs,
  getNodeRules,
  hasElementTarget,
  getCreateBlockPermission,
  getCreateConnectionPermission,
} from "./editing/permissions.js";
export { SchemaIndex, DocumentIndex, getSchemaIndex, getDocumentIndex, rulesFor } from "./core/indexes.js";
export type { BlockLocation, DocumentEntity, OwnerTarget } from "./core/indexes.js";
export { canConnect } from "./core/connection.js";
export { FlowGraphError, FLOW_GRAPH_ERROR_CODES } from "./contracts/error.js";
export { ELEMENT_KIND } from "./contracts/document.js";
export type { FlowGraphErrorCode, PermissionResult } from "./contracts/error.js";
