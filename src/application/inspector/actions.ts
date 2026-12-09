import type { JsonValue, PanelAction } from "../../contracts/index.js";
import { matchesInspectorCondition, resolveInspectorBinding } from "../fields/index.js";
import {
  INSPECTOR_ACTION_AVAILABILITY as AVAILABILITY,
  type InspectorActionAvailability,
  type InspectorState,
} from "./types.js";

type ActionInput =
  | { readonly availability: typeof AVAILABILITY.ready; readonly action: PanelAction; readonly request: JsonValue }
  | { readonly availability: Exclude<InspectorActionAvailability, typeof AVAILABILITY.ready> };

/** Evaluates declaration, request, field availability and provider support before starting an action. */
export function resolveAction(state: InspectorState, id: string, hasProvider: boolean, pending: boolean): ActionInput {
  const action = state.resolved.definition?.actions?.find((item) => item.id === id);
  const field = action?.fieldId ? state.fields.find((item) => item.field.id === action.fieldId) : undefined;
  if (!action || (action.fieldId && (!field?.visible || !field.enabled || field.groupDisabled))) {
    return { availability: AVAILABILITY.unavailable };
  }

  if (!state.snapshot.schema.operations.some((operation) => operation.id === action.operation.operationId)) {
    return { availability: AVAILABILITY.undeclared };
  }

  const request = resolveInspectorBinding(action.operation.request, state.context);
  if (!request.found) {
    return { availability: AVAILABILITY.waiting };
  }

  if (!hasProvider) {
    return { availability: AVAILABILITY.noProvider };
  }

  if (pending || !matchesInspectorCondition(action.enabledWhen, state.context)) {
    return { availability: pending ? AVAILABILITY.pending : AVAILABILITY.unavailable };
  }

  return { availability: AVAILABILITY.ready, action, request: request.value! };
}
