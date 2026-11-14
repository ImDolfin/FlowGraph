import { mountWorkbench } from "@flowgraph/editor";

const schema = {
  kind: "schema", formatVersion: "1.0", id: "asset-review",
  fields: [{ id: "title", label: "Title", binding: ["values", "title"], control: "text", value: { type: "string" } }],
  operations: [
    { id: "assets.list", effect: "read", request: { type: "any" }, response: { type: "any" } },
    { id: "review.mark", effect: "command", request: { type: "any" }, response: { type: "any" } }
  ],
  nodes: [
    {
      type: "review", label: "Review", category: "Workspace",
      fields: [
        { id: "asset", label: "Asset", binding: ["values", "Asset.Name"], control: "text", value: { type: "string" }, defaultValue: "New asset", group: "Review" },
        { id: "summary", label: "Summary", binding: ["values", "summary"], control: "text", value: { type: "string" }, defaultValue: "Review supporting information", multiline: true, group: "Review" },
        { id: "priority", label: "Priority", binding: ["values", "priority"], control: "select", value: { type: "string" }, defaultValue: "normal", group: "Review", options: { kind: "static", items: [{ value: "normal", label: "Normal" }, { value: "high", label: "High priority" }] } },
        { id: "reference", label: "Reference asset", binding: ["values", "reference"], control: "select", value: { type: "string" }, group: "Evidence", options: { kind: "operation", operation: { operationId: "assets.list", request: { source: "literal", value: {} } }, items: ["items"], value: ["id"], label: ["name"] } },
        { id: "evidence", label: "Evidence", binding: ["values", "evidence"], control: "string-list", value: { type: "array", items: { type: "string" }, maxItems: 6 }, defaultValue: [], group: "Evidence" },
        { id: "reviewed", label: "Reviewed", binding: ["values", "reviewed"], control: "boolean", value: { type: "boolean" }, defaultValue: false, readOnly: true, group: "Review" }
      ],
      actions: [{ id: "mark-reviewed", label: "Mark reviewed", operation: { operationId: "review.mark", request: { source: "target", path: ["id"] } } }],
      rules: {
        ports: [{ id: "in", label: "Input", direction: "input" }, { id: "ready", label: "Ready", direction: "output", connectionTypes: ["link"] }],
        blockSlots: [{ id: "checks", label: "Checks", allowedTypes: ["note", "check"], maxItems: 4 }]
      },
      appearance: { title: ["values", "Asset.Name"], subtitle: ["values", "summary"], badges: [["values", "priority"]], color: "#73b7ed" }
    },
    {
      type: "decision", label: "Decision", category: "Workspace", fields: [],
      rules: {
        ports: [{ id: "in", label: "Input", direction: "input" }, { id: "accept", label: "Accepted", direction: "output" }, { id: "revise", label: "Revise", direction: "output" }],
        blockSlots: [{ id: "checks", label: "Checks", allowedTypes: ["check"] }]
      },
      appearance: { color: "#dbb775" }
    },
    {
      type: "archive", label: "Archive", category: "Workspace", fields: [],
      rules: { ports: [{ id: "in", label: "Input", direction: "input" }], blockSlots: [{ id: "notes", label: "Notes", allowedTypes: ["note"] }] },
      appearance: { color: "#8dcaaf" }
    }
  ],
  blocks: [
    { type: "note", label: "Note", fields: [{ id: "message", label: "Message", binding: ["values", "message"], control: "text", value: { type: "string" }, defaultValue: "Review note" }] },
    { type: "check", label: "Check asset", fields: [] },
    { type: "record", label: "Record decision", fields: [] }
  ],
  connections: [{ type: "link", label: "Link", fields: [], blockSlots: [{ id: "effects", label: "Effects", allowedTypes: ["record"], maxItems: 2 }] }],
  panels: [
    { id: "workspace", kind: "builtin", role: "graph", title: "Workspace" },
    { id: "document", kind: "builtin", role: "document", title: "Document", dock: "left" },
    { id: "catalog", kind: "builtin", role: "catalog", title: "Catalog", dock: "left" },
    { id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "right" },
    { id: "assets", kind: "custom", title: "Assets", dock: "bottom", visible: false, fields: [], lists: [], reads: [], actions: [] }
  ]
};
const documentValue = {
  kind: "document", formatVersion: "1.0", id: "asset-board", schemaId: schema.id,
  values: { title: "Asset review" },
  nodes: [
    { id: "review", type: "review", position: { x: 40, y: 80 }, values: { "Asset.Name": "Valve assembly", summary: "Inspect the supporting evidence", priority: "high", reference: "maintenance", evidence: ["Maintenance record"], reviewed: false, hidden: { retained: [true, null] } }, blocks: { checks: [{ id: "check-1", type: "check", values: {} }, { id: "note-1", type: "note", values: { message: "Check the maintenance record" } }] } },
    { id: "decision", type: "decision", label: "Choose an outcome", position: { x: 340, y: 70 }, values: {}, blocks: { checks: [] } },
    { id: "archive", type: "archive", label: "Archive review", position: { x: 650, y: 90 }, values: {}, blocks: { notes: [] } }
  ],
  connections: [
    { id: "ready-link", type: "link", source: { nodeId: "review", portId: "ready" }, target: { nodeId: "decision", portId: "in" }, values: {}, blocks: { effects: [] } },
    { id: "accepted-link", type: "link", source: { nodeId: "decision", portId: "accept" }, target: { nodeId: "archive", portId: "in" }, values: {}, blocks: { effects: [{ id: "record-1", type: "record", values: {} }] } }
  ]
};

const workbenches = ["review", "comparison"].map(id => mountWorkbench(document.getElementById(id), {
  schema, document: documentValue, storage: localStorage, storageKey: `example:${id}`,
  dataOptions: { load: async () => ({ items: [{ id: "maintenance", name: "Maintenance record" }, { id: "inspection", name: "Inspection report" }] }) },
  actions: { execute: async request => {
    const candidate = structuredClone(request.document);
    const node = candidate.nodes.find(node => node.id === request.request);
    if (node) node.values.reviewed = true;
    return { value: { message: "Review recorded" }, document: candidate };
  } }
}));
for (const workbench of workbenches) {
  const target = { kind: "node", id: "review" };
  workbench.model.select({ targets: [target], primary: target }); workbench.refresh();
}
workbenches[0].setAnnotations([{ target: { kind: "node", id: "review" }, tone: "info", label: "Needs review" }]);
workbenches[0].setDiagnostics([{ target: { kind: "block", id: "check-1" }, severity: "warning", code: "review-note", message: "Confirm the review evidence." }]);
window.addEventListener("pagehide", event => { if (!event.persisted) workbenches.forEach(workbench => workbench.dispose()); });
