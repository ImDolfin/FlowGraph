/** Independent schema and authored document for generated-panel package checks. */
export function customPanelFixture() {
  const field = (id, binding = ["values", id], extra = {}) => ({ id, label: id, binding, control: "text", value: { type: "string" }, ...extra });
  const searchRequest = { source: "object", properties: {
    nodeId: { source: "target", path: ["id"] }, query: { source: "panel", path: ["values", "query"] }
  } };
  const lookup = {
    kind: "custom", id: "lookup", title: "Asset lookup", dock: "left", initialValues: { query: "initial" },
    fields: [field("query"), field("total", ["results", "search", "total"], { readOnly: true, control: "number", value: { type: "number" } }), field("observed", ["observation", "status"], { readOnly: true })],
    lists: [{ id: "assets", label: "Assets", items: { source: "panel", path: ["results", "search", "rows"] }, rowKey: ["id"], columns: [{ id: "name", label: "Name", value: ["name"] }] }],
    reads: [{ id: "search", operation: { operationId: "assets.list", request: searchRequest }, refresh: ["open", "selection", "input", "manual"] }],
    actions: [{ id: "inspect", label: "Inspect asset", operation: { operationId: "assets.inspect", request: { source: "panel", path: ["selection", "assets", 0] } } }],
    layout: [{ kind: "group", title: "Search inputs", items: [{ kind: "field", id: "query" }] }, { kind: "field", id: "total" }, { kind: "list", id: "assets" }, { kind: "action", id: "inspect" }, { kind: "field", id: "observed" }]
  };
  const form = {
    kind: "custom", id: "form", title: "Assignment form", dock: "right", initialValues: { note: "Keep", enabled: true },
    fields: [field("note"), field("enabled", ["values", "enabled"], { control: "boolean", value: { type: "boolean" } }), field("outcome", ["results", "apply", "message"], { readOnly: true })],
    reads: [], lists: [], actions: [{ id: "apply", label: "Assign note", operation: { operationId: "assets.assign", request: { source: "object", properties: { nodeId: { source: "target", path: ["id"] }, note: { source: "panel", path: ["values", "note"] } } } }, enabledWhen: { kind: "compare", input: { source: "panel", path: ["values", "enabled"] }, operator: "truthy" } }]
  };
  const schema = {
    kind: "schema", formatVersion: "1.0", id: "custom-panels", fields: [],
    nodes: [{ type: "item", label: "Item", fields: [field("Title")], rules: { ports: [], blockSlots: [] } }], blocks: [], connections: [],
    panels: [{ kind: "builtin", id: "canvas", title: "Workspace", role: "graph", visible: false }, lookup, form],
    operations: [
      { id: "assets.list", effect: "read", request: { type: "object", properties: { nodeId: { type: "string" }, query: { type: "string" } }, required: ["nodeId", "query"] }, response: { type: "object", properties: { rows: { type: "array", items: { type: "any" } }, total: { type: "number" } } } },
      { id: "assets.inspect", effect: "read", request: { type: "any" }, response: { type: "any" } },
      { id: "assets.assign", effect: "command", request: { type: "any" }, response: { type: "any" } },
      { id: "remote.options", effect: "read", request: { type: "any" }, response: { type: "any" } }
    ]
  };
  const document = { kind: "document", formatVersion: "1.0", id: "panel-document", schemaId: schema.id, values: { retained: true }, nodes: [
    { id: "a", type: "item", position: { x: 10, y: 10 }, values: { Title: "First", opaque: { retained: [null, 3] } }, blocks: {} },
    { id: "b", type: "item", position: { x: 300, y: 10 }, values: { Title: "Second" }, blocks: {} }
  ], connections: [] };
  return { schema, document, field };
}
