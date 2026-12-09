import { mountWorkbench } from "@flowgraph/editor/workbench";
import { schema as sourceSchema, document as sourceDocument } from "./workspace.mjs";

const custom = (id, title, dock, visible = true) => ({
  id, title, kind: "custom", dock, visible,
  fields: [], lists: [], reads: [], actions: []
});
export const shellSchema = {
  ...sourceSchema,
  panels: [
    { id: "canvas", kind: "builtin", role: "graph", title: "Workspace" },
    { id: "outline", kind: "builtin", role: "document", title: "Document", dock: "left" },
    { id: "catalog", kind: "builtin", role: "catalog", title: "Catalog", dock: "left" },
    { id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "right" },
    { ...custom("assets", "Assets", "bottom"), initialValues: { localText: "" }, fields: [
      { id: "local-text", label: "Local text", binding: ["values", "localText"], control: "text", value: { type: "string" } }
    ] },
    custom("messages", "Messages", "bottom", false),
    custom("__proto__", "Reserved identity", "floating", false),
    custom('unsafe"]<id>', '<img src="missing" onerror="window.compromised=true">', "floating", false)
  ]
};

window.workbenchReady = false;
window.shellSchema = shellSchema;
window.shellDocument = sourceDocument;
window.mountWorkbench = mountWorkbench;
const NativeObserver = window.ResizeObserver;
window.trackedObservers = [];
window.ResizeObserver = class {
  constructor(callback) {
    this.callback = callback;
    this.disconnected = false;
    this.native = new NativeObserver((entries) => callback(entries, this));
    window.trackedObservers.push(this);
  }
  observe(target, options) { this.native.observe(target, options); }
  unobserve(target) { this.native.unobserve(target); }
  disconnect() { this.disconnected = true; this.native.disconnect(); }
};
window.first = mountWorkbench(document.getElementById("one"), {
  schema: shellSchema, document: sourceDocument, storage: localStorage, storageKey: "one"
});
window.second = mountWorkbench(document.getElementById("two"), {
  schema: shellSchema, document: sourceDocument, storage: localStorage, storageKey: "two"
});
window.workbenchReady = true;
