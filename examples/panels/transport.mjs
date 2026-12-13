import { assetPanelOperations } from "./operations.mjs";

/**
 * Creates a local transport adapter for named operation handlers.
 * @param {ReadonlyMap<string, Function>} endpoints Handlers registered by operation identity.
 * @returns {import("@flowgraph/editor").OperationProvider} A provider that clones requests and results.
 */
export function createTransport(endpoints) {
  return {
    /** Invokes the registered handler and rejects an aborted request. */
    async invoke(call, signal) {
      signal.throwIfAborted();
      const handler = endpoints.get(call.operationId);
      if (!handler) {
        throw Error(`Operation unavailable: ${call.operationId}`);
      }
      const response = await handler(structuredClone(call.request), structuredClone(call.context), signal);
      signal.throwIfAborted();
      return structuredClone(response);
    },
  };
}

/**
 * Converts a confirmed assignment into a document candidate and display receipt.
 * @param {import("@flowgraph/editor").OperationProvider} operations The local operation provider.
 * @returns {import("@flowgraph/editor").ActionProvider} Actions proposed through editor policy and history.
 */
export function createActions(operations) {
  return {
    /** Returns display data and an optional detached assignment proposal. */
    async execute(request, signal) {
      if (request.operationId !== assetPanelOperations.assign) {
        return { value: await operations.invoke(request, signal) };
      }
      const document = structuredClone(request.document);
      const node = document.nodes.find((node) => node.id === request.request.nodeId);
      if (!node || node.type !== "station") {
        throw Error("Select an available station before assigning an asset.");
      }
      const value = await operations.invoke(request, signal);
      if (value?.assigned !== true || typeof value.assetName !== "string") {
        throw Error("The asset assignment was not confirmed.");
      }
      node.values.asset = request.request.assetId;
      return {
        value: { ...value, message: `${value.assetName} assigned to ${node.label || "Station"}.` },
        document,
      };
    },
  };
}
