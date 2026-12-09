/** Document editing, bindings and graph indexes. */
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
  getCreateConnectionPermission,
  getCreateBlockPermission,
} from "./editing/permissions.js";
export * from "./core/indexes.js";
export { canConnect } from "./core/connection.js";
export { equalJson, readPath, writePath } from "./bindings/json-path.js";
export { type BindingContext, matchesCondition, resolveBinding } from "./bindings/evaluate.js";
export { shareFrozen } from "./core/immutable.js";
