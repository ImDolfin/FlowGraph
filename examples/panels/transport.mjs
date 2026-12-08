import { assetPanelOperations } from "./operations.mjs";

/** Example transport adapter; rendering only sees the declared OperationProvider interface. */
export function createTransport(endpoints) {
  return { async invoke(call, signal) {
    signal.throwIfAborted();
    const handler = endpoints.get(call.operationId);
    if (!handler) throw Error(`Operation unavailable: ${call.operationId}`);
    const response = await handler(structuredClone(call.request), structuredClone(call.context), signal);
    signal.throwIfAborted();
    return structuredClone(response);
  } };
}

/** Converts a successful assignment into a candidate document; the editor owns policy and history. */
export function createActions(operations) {
  return { async execute(request, signal) {
    const value = await operations.invoke(request, signal);
    if (request.operationId !== assetPanelOperations.assign) {
      return { value };
    }
    const document = structuredClone(request.document);
    const node = document.nodes.find(node => node.id === request.request.nodeId);
    if (!node) throw Error("The selected station is unavailable.");
    node.values.asset = request.request.assetId;
    return { value, document };
  } };
}
