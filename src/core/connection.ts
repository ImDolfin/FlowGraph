import type { PortReference } from "../contracts/document.js";
import type { PermissionResult } from "../contracts/error.js";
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
    return denied("unknown-definition", "Unknown connection definition.");
  }

  if (connectionId !== undefined && !index.connection(connectionId)) {
    return denied("unknown-target", "Unknown connection identity.");
  }

  const sourceRules = index.rules(source.nodeId),
    targetRules = index.rules(target.nodeId);
  if (!sourceRules || !targetRules) {
    return denied("unknown-definition", "Connection endpoints need known node definitions and rules.");
  }

  const output = sourceRules.ports.find((port) => port.id === source.portId);
  const input = targetRules.ports.find((port) => port.id === target.portId);
  if (!output || output.direction !== "output" || !input || input.direction !== "input") {
    return denied("port-incompatible", "Connection ports must be an output and input.");
  }

  if ([output, input].some((port) => port.connectionTypes !== undefined && !port.connectionTypes.includes(type))) {
    return denied("port-incompatible", "Connection type is incompatible with its port.");
  }

  if (source.nodeId === target.nodeId && !sourceRules.allowSelfConnections) {
    return denied("self-connection", "Self-connections are disabled.");
  }

  const outgoing = index.outgoing(source.nodeId).filter((route) => route.id !== connectionId);
  const incoming = index.incoming(target.nodeId).filter((route) => route.id !== connectionId);
  if (
    exceeds(outgoing.length + 1, sourceRules.maxOutgoing) ||
    exceeds(incoming.length + 1, targetRules.maxIncoming) ||
    exceeds(outgoing.filter((route) => route.source.portId === source.portId).length + 1, output.maxConnections) ||
    exceeds(incoming.filter((route) => route.target.portId === target.portId).length + 1, input.maxConnections)
  ) {
    return denied("connection-limit", "Schema maximum would be exceeded.");
  }

  return { ok: true };
}

function exceeds(actual: number, limit: number | undefined): boolean {
  return limit !== undefined && actual > limit;
}
function denied(code: Extract<PermissionResult, { ok: false }>["code"], message: string): PermissionResult {
  return { ok: false, code, message };
}
