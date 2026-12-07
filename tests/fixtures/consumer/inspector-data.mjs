/** Detached, application-independent inspector schema and authored graph fixture. */
export function inspectorFixture() {
  const field = (id, control = "text", extra = {}) => ({
    id, label: id, binding: ["values", id], control,
    value: { type: control === "boolean" ? "boolean" : control === "number" || control === "range" ? "number" : "string" }, ...extra
  });
  const fields = [
    field("Title", "text", { label: "Title", description: "A neutral authored title" }),
    field("literal.dot"), field("title"),
    field("enabled", "boolean"),
    field("count", "range", { value: { type: "number", minimum: 0, maximum: 10 } }),
    field("choice", "select", { value: { type: "any" }, options: { kind: "static", items: [
      { value: 1, label: "Numeric one" }, { value: "1", label: "String one" }, { value: false, label: "False" }, { value: null, label: "Null" }
    ] } }),
    field("tags", "multiselect", { value: { type: "array", items: { type: "any" } }, options: { kind: "static", items: [
      { value: 1, label: "Numeric" }, { value: "1", label: "Text" }, { value: false, label: "Disabled state" }
    ] } }),
    field("entries", "string-list", { value: { type: "array", items: { type: "string" }, maxItems: 3 } }),
    field("object", "json", { value: { type: "any" }, defaultValue: { nested: [1, null] } }),
    field("secret", "text", { metadata: [{ name: "HideInInspector", values: {} }] }),
    field("conditional", "text", { visibleWhen: { kind: "compare", input: { source: "target", path: ["values", "enabled"] }, operator: "truthy" } }),
    field("delayed", "text", { metadata: [{ name: "DelayedProperty", values: {} }] })
  ];
  const schema = {
    kind: "schema", formatVersion: "1.0", id: "neutral-inspector", fields: [field("documentTitle")],
    panels: [
      { id: "canvas", kind: "builtin", role: "graph", title: "Workspace", visible: false },
      { id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "right" },
      { id: "document", kind: "builtin", role: "document", title: "Document", dock: "left", visible: false }
    ],
    operations: [
      { id: "choices", effect: "read", request: { type: "any" }, response: { type: "any" } },
      { id: "mutate", effect: "command", request: { type: "any" }, response: { type: "any" } },
      { id: "inspect", effect: "read", request: { type: "any" }, response: { type: "any" } }
    ],
    nodes: [{ type: "item", label: "Item", fields, rules: { ports: [
      { id: "in", direction: "input", label: "Input" }, { id: "out", direction: "output", label: "Output" }
    ], blockSlots: [{ id: "parts", label: "Parts", allowedTypes: ["detail"] }] } }],
    blocks: [{ type: "detail", label: "Detail", allowAsEffect: true, fields: [field("message")] }],
    connections: [{ type: "link", label: "Link", fields: [field("caption")], blockSlots: [{ id: "parts", label: "Parts", allowedTypes: ["detail"] }] }]
  };
  const values = { Title: "Initial", title: "lowercase", "literal.dot": "literal key", enabled: true, count: 4, choice: 1, tags: ["1"], entries: ["A"], object: { nested: [9] }, secret: "retained", conditional: "shown", delayed: "Before" };
  const document = {
    kind: "document", formatVersion: "1.0", id: "inspector-document", schemaId: schema.id,
    values: { documentTitle: "A document" },
    nodes: [
      { id: "a", type: "item", position: { x: 40, y: 40 }, values, blocks: { parts: [{ id: "part-a", type: "detail", values: { message: "Node detail" } }] } },
      { id: "b", type: "item", position: { x: 380, y: 40 }, values: { ...structuredClone(values), Title: "Second" }, blocks: { parts: [] } },
      { id: "foreign", type: "unavailable", position: null, values: { opaque: [null, { preserve: true }] }, blocks: { unknown: [{ id: "unknown-part", type: "unavailable", values: { opaque: "block" } }] }, foreign: { retained: true } }
    ],
    connections: [{ id: "link-a", type: "link", source: { nodeId: "a", portId: "out" }, target: { nodeId: "b", portId: "in" }, values: { caption: "A link" }, blocks: { parts: [{ id: "edge-part", type: "detail", values: { message: "Connection detail" } }] } }]
  };
  return { schema, document, field };
}
