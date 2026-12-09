import type { PortReference } from "../contracts/document.js";
import { EDIT_ERROR_MESSAGE, FLOW_GRAPH_ERROR_CODES, type PermissionResult } from "../contracts/error.js";
import { PORT_DIRECTION } from "../contracts/schema.js";
import type { DocumentIndex } from "./indexes.js";

/** Cheap generic hover check using indexed rules and adjacency. Transaction policy remains authoritative. */
export function canConnect(
  index: DocumentIndex,
  type: string,
  source: PortReference,
  target: PortReference,
  connectionId?: string,
): PermissionResult {
  if (!index.definitions.connection(type)) {
    return denied(FLOW_GRAPH_ERROR_CODES.unknownDefinition, EDIT_ERROR_MESSAGE.unknownConnectionDefinition);
  }

  if (connectionId !== undefined && !index.connection(connectionId)) {
    return denied(FLOW_GRAPH_ERROR_CODES.unknownTarget, EDIT_ERROR_MESSAGE.unknownConnection);
  }

  const sourceRules = index.rules(source.nodeId),
    targetRules = index.rules(target.nodeId);
  if (!sourceRules || !targetRules) {
    return denied(FLOW_GRAPH_ERROR_CODES.unknownDefinition, "Connection endpoints need known node definitions and rules.");
  }

  const output = sourceRules.ports.find((port) => port.id === source.portId);
  const input = targetRules.ports.find((port) => port.id === target.portId);
  if (!output || output.direction !== PORT_DIRECTION.output || !input || input.direction !== PORT_DIRECTION.input) {
    return denied(FLOW_GRAPH_ERROR_CODES.portIncompatible, EDIT_ERROR_MESSAGE.incompatiblePortDirection);
  }

  if ([output, input].some((port) => port.connectionTypes !== undefined && !port.connectionTypes.includes(type))) {
    return denied(FLOW_GRAPH_ERROR_CODES.portIncompatible, EDIT_ERROR_MESSAGE.incompatibleConnectionType);
  }

  if (source.nodeId === target.nodeId && !sourceRules.allowSelfConnections) {
    return denied(FLOW_GRAPH_ERROR_CODES.selfConnection, EDIT_ERROR_MESSAGE.selfConnectionDisabled);
  }

  // Exclude the connection being moved before counting its replacement.
  const outgoing = index.outgoing(source.nodeId).filter((route) => route.id !== connectionId);
  const incoming = index.incoming(target.nodeId).filter((route) => route.id !== connectionId);
  // Count the proposed route once against both node-wide and individual port limits.
  if (
    exceeds(outgoing.length + 1, sourceRules.maxOutgoing) ||
    exceeds(incoming.length + 1, targetRules.maxIncoming) ||
    exceeds(outgoing.filter((route) => route.source.portId === source.portId).length + 1, output.maxConnections) ||
    exceeds(incoming.filter((route) => route.target.portId === target.portId).length + 1, input.maxConnections)
  ) {
    return denied(FLOW_GRAPH_ERROR_CODES.connectionLimit, EDIT_ERROR_MESSAGE.maximumExceeded);
  }

  return { ok: true };
}

function exceeds(actual: number, limit: number | undefined): boolean {
  return limit !== undefined && actual > limit;
}
function denied(code: Extract<PermissionResult, { ok: false }>["code"], message: string): PermissionResult {
  return { ok: false, code, message };
}
