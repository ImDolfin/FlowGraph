/** Document editing, bindings and graph indexes. */
export * from "./editing/types.js";
export { DocumentDraft } from "./editing/document-draft.js";
export { checkEdits } from "./editing/constraints.js";
export { checkState, clone, equal, selectionFor } from "./editing/data.js";
export { copyGraphSelection } from "./editing/clipboard.js";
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
export { copyOwned, shareFrozen } from "./core/immutable.js";
