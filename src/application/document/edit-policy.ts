import {
  EDIT_POLICY_DECISION,
  FLOW_GRAPH_ERROR_CODES,
  FlowGraphError,
  cloneJson,
  type EditDecision,
  type EditProposal,
} from "../../contracts/index.js";

/** Optional application policy hook; no transaction engine is implemented by this interface. */
export interface EditPolicy {
  /** Accepts or rejects a detached candidate synchronously before the model updates history. */
  evaluate(proposal: EditProposal): EditDecision;
}

/** Invokes a synchronous edit policy and detaches the data for its decision.
 * @param policy Host policy.
 * @param proposal Detached proposal prepared by the model.
 * @returns The decision with detached diagnostics or accepted data.
 * @throws Provider exceptions and errors for malformed decisions or decision data.
 */
export function invokeEditPolicy(policy: EditPolicy, proposal: EditProposal): EditDecision {
  const decision = policy.evaluate(proposal);
  if (decision.kind === EDIT_POLICY_DECISION.reject) {
    return { kind: EDIT_POLICY_DECISION.reject, diagnostics: cloneJson(decision.diagnostics) };
  }

  if (decision.kind !== EDIT_POLICY_DECISION.accept) {
    throw new FlowGraphError(FLOW_GRAPH_ERROR_CODES.invalidState, "Unknown edit policy decision.");
  }

  const document = cloneJson(decision.document);
  const schema = decision.schema === undefined ? undefined : cloneJson(decision.schema);
  const selection = decision.selection;
  return {
    kind: EDIT_POLICY_DECISION.accept,
    document,
    schema,
    selection: selection === undefined || selection === null ? undefined : cloneJson(selection),
  };
}
