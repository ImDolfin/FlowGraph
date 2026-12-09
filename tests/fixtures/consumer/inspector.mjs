import { mountWorkbench } from "@flowgraph/editor/workbench";
import { inspectorFixture } from "./inspector-data.mjs";

window.inspectorReady = false;
window.inspectorFixture = inspectorFixture;
window.mountWorkbench = mountWorkbench;
window.optionCalls = [];
window.actionCalls = [];
window.pendingOptions = [];
window.pendingActions = [];
window.optionsMode = "auto";
window.actionsMode = "auto";
window.optionRows = [{ id: 1, label: "One", code: "one" }, { id: 2, label: "Two", code: "two" }];
window.providers = {
  dataOptions: { load(call, signal) {
    optionCalls.push({ call: structuredClone(call), signal });
    if (optionsMode === "deferred") return new Promise((resolve, reject) => pendingOptions.push({ resolve, reject, call, signal }));
    if (optionsMode === "error") return Promise.reject(new Error("Choice source unavailable"));
    return Promise.resolve({ rows: structuredClone(optionRows) });
  } },
  actions: { execute(request, signal) {
    actionCalls.push({ request: structuredClone(request), signal });
    if (actionsMode === "deferred") return new Promise((resolve, reject) => pendingActions.push({ resolve, reject, request, signal }));
    if (actionsMode === "error") return Promise.reject(new Error("Action unavailable"));
    const candidate = structuredClone(request.document);
    candidate.nodes.find(node => node.id === "a").values.Title = "Action result";
    return Promise.resolve({ value: { done: true }, document: candidate });
  } }
};
window.remountInspector = ({ schema, document, fields, values, policy, dataOptions = providers.dataOptions, actions = providers.actions, operations } = {}) => {
  window.first?.dispose();
  const fixture = inspectorFixture();
  schema ??= fixture.schema;
  document ??= fixture.document;
  if (fields) schema.nodes[0].fields = fields;
  if (values) document.nodes[0].values = values;
  window.inspectorSchema = structuredClone(schema);
  window.inspectorDocument = structuredClone(document);
  window.first = mountWorkbench(window.document.getElementById("one"), {
    schema, document, documentOptions: policy ? { policy } : undefined, dataOptions, actions, operations
  });
  selectInspector("node", "a");
  return first;
};
window.selectInspector = (kind, id, workbench = first) => {
  const target = kind === "document" ? { kind } : { kind, id };
  workbench.model.select({ targets: [target], primary: target });
  workbench.refresh();
};
window.optionField = (id, extra = {}) => inspectorFixture().field(id, "select", {
  value: { type: "any" }, options: { kind: "operation", operation: {
    operationId: "choices", request: { source: "object", properties: { title: { source: "target", path: ["values", "Title"] } } }
  }, items: ["rows"], value: ["id"], label: ["label"] }, ...extra
});
window.inspectorAction = (id = "apply") => ({
  id, label: "Apply action", fieldId: "Title",
  operation: { operationId: "mutate", request: { source: "target", path: ["values", "Title"] } }
});
remountInspector();
const secondFixture = inspectorFixture();
window.second = mountWorkbench(document.getElementById("two"), secondFixture);
selectInspector("node", "a", second);
window.inspectorReady = true;
