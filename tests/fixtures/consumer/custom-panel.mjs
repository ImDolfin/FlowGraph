import { mountWorkbench } from "@flowgraph/editor/workbench";
import { customPanelFixture } from "./custom-panel-data.mjs";
window.customReady = false;
window.customPanelFixture = customPanelFixture;
window.mountWorkbench = mountWorkbench;
window.operationCalls = []; window.actionCalls = []; window.optionCalls = []; window.subscriptions = [];
window.pendingReads = []; window.pendingActions = []; window.pendingOptions = [];
window.readMode = "auto"; window.actionMode = "auto"; window.optionsMode = "auto";
window.rows = [{ id: 1, name: "Numeric asset" }, { id: "1", name: "Text asset" }, { id: "other", name: "Other asset" }];
window.createProviders = owner => ({
  operations: { invoke(call, signal) {
    const captured = { owner, call: structuredClone(call), signal }; operationCalls.push(captured);
    if (owner === "one" && readMode === "deferred") return new Promise((resolve, reject) => pendingReads.push({ ...captured, resolve, reject }));
    if (owner === "one" && readMode === "error") return Promise.reject(Error("Lookup unavailable"));
    return Promise.resolve(call.operationId === "assets.list" ? { rows: structuredClone(rows), total: rows.length } : { message: "Operation complete", request: structuredClone(call.request) });
  } },
  actions: { execute(request, signal) {
    const captured = { owner, request: structuredClone(request), signal }; actionCalls.push(captured);
    if (owner === "one" && actionMode === "deferred") return new Promise((resolve, reject) => pendingActions.push({ ...captured, resolve, reject }));
    if (owner === "one" && actionMode === "error") return Promise.reject(Error("Assignment unavailable"));
    const candidate = structuredClone(request.document);
    const node = candidate.nodes.find(node => node.id === request.request.nodeId);
    if (node) node.values.assignment = request.request.note;
    return Promise.resolve({ value: { message: "Assigned" }, document: candidate });
  } },
  dataOptions: { load(call, signal) {
    const captured = { owner, call: structuredClone(call), signal }; optionCalls.push(captured);
    if (owner === "one" && optionsMode === "deferred") return new Promise((resolve, reject) => pendingOptions.push({ ...captured, resolve, reject }));
    if (owner === "one" && optionsMode === "error") return Promise.reject(Error("Options unavailable"));
    return Promise.resolve({ rows: structuredClone(rows) });
  } },
  observations: { subscribe(documentId, publish, signal) {
    const subscription = { owner, documentId, publish, signal, cleaned: false }; subscriptions.push(subscription);
    return () => { subscription.cleaned = true; };
  } }
});
window.firstProviders = createProviders("one");
window.secondProviders = createProviders("two");
window.selectCustom = (kind = "node", id = "a", workbench = first) => {
  const target = kind === "document" ? { kind } : { kind, id };
  workbench.model.select({ targets: [target], primary: target }); workbench.refresh();
};
window.remountCustom = ({ schema, document, providers = firstProviders, policy, select = true } = {}) => {
  window.first?.dispose(); const fixture = customPanelFixture(); schema ??= fixture.schema; document ??= fixture.document;
  window.customSchema = structuredClone(schema); window.customDocument = structuredClone(document);
  window.first = mountWorkbench(window.document.getElementById("one"), { schema, document, ...providers, documentOptions: policy ? { policy } : undefined });
  if (select) selectCustom(); return first;
};
window.snapshot = (id = "lookup", workbench = first) => workbench.panelSnapshot(id);
window.firstReadCalls = () => operationCalls.filter(entry => entry.owner === "one" && entry.call.operationId === "assets.list");
window.firstActions = () => actionCalls.filter(entry => entry.owner === "one");
window.firstSubscription = () => subscriptions.filter(entry => entry.owner === "one" && !entry.signal.aborted).at(-1);
window.publishFirst = (frame, subscription = firstSubscription()) => subscription.publish({ documentId: subscription.documentId, sequence: 1, annotations: [], ...frame });
remountCustom();
const second = customPanelFixture(); window.second = mountWorkbench(document.getElementById("two"), { ...second, ...secondProviders }); selectCustom("node", "a", window.second);
window.customReady = true;
