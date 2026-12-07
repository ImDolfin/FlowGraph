/** Independent inline graph fixture; each caller receives detached neutral authoring data. */
export function graphFixture() {
  const ports = () => [
    { id: "in", label: "Input", direction: "input", connectionTypes: ["link"], maxConnections: 4 },
    { id: "ok", label: "Approved", direction: "output", connectionTypes: ["link"], maxConnections: 1 },
    { id: "retry", label: "Retry", direction: "output", connectionTypes: ["link"], maxConnections: 2 }
  ];
  const slots = () => [{ id: "notes", label: "Notes", allowedTypes: ["note", "check"], maxItems: 4 }];
  const schema = {
    kind: "schema", formatVersion: "1.0", id: "neutral-graph",
    fields: [], panels: [
      { id: "canvas", kind: "builtin", role: "graph", title: "Workspace" },
      { id: "definitions", kind: "builtin", role: "catalog", title: "Definitions", dock: "left", visible: false },
      { id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "right", visible: false }
    ], operations: [],
    nodes: [
      {
        type: "station", label: "Station", category: "Workspace", fields: [
          { id: "asset", label: "Asset", binding: ["values", "Asset.Name"], control: "text", value: { type: "string" }, defaultValue: "New station" },
          { id: "summary", label: "Summary", binding: ["values", "summary"], control: "text", value: { type: "string" }, defaultValue: "Review the asset" },
          { id: "rank", label: "Rank", binding: ["values", "rank"], control: "select", value: { type: "number" }, defaultValue: 1, options: { kind: "static", items: [{ value: 1, label: "First" }, { value: "1", label: "String one" }] } },
          { id: "enabled", label: "Enabled", binding: ["values", "enabled"], control: "boolean", value: { type: "boolean" }, defaultValue: false }
        ],
        rules: { ports: ports(), blockSlots: slots() },
        appearance: { title: ["values", "Asset.Name"], subtitle: ["values", "summary"], badges: [["values", "rank"], ["values", "enabled"]], color: "#72b5e5" }
      },
      { type: "sink", label: "Archive", category: "Workspace", fields: [], rules: { ports: [{ id: "in", label: "Input", direction: "input", connectionTypes: ["link"], maxConnections: 4 }], blockSlots: slots() } },
      { type: "isolated", label: "Isolated", category: "Notes", fields: [], rules: { ports: [], blockSlots: [] } }
    ],
    blocks: [
      { type: "note", label: "Note", category: "Content", fields: [{ id: "message", label: "Message", binding: ["values", "message"], control: "text", value: { type: "string" }, defaultValue: "Default note" }] },
      { type: "check", label: "Check", category: "Content", fields: [] },
      { type: "audit", label: "Audit", category: "Effects", allowAsEffect: true, fields: [] }
    ],
    connections: [{ type: "link", label: "Link", fields: [], blockSlots: [{ id: "effects", label: "Effects", allowedTypes: ["audit"], maxItems: 3 }] }],
    instanceRules: { documentId: "graph-document", nodes: { a: { ports: [
      { id: "in", label: "Input", direction: "input", connectionTypes: ["link"] },
      { id: "ok", label: "Approved", direction: "output", connectionTypes: ["link"], maxConnections: 1 },
      { id: "alternate", label: "Alternate", direction: "output", connectionTypes: ["link"], maxConnections: 1 }
    ], blockSlots: slots() } } }
  };
  const document = {
    kind: "document", formatVersion: "1.0", id: "graph-document", schemaId: schema.id,
    values: { name: "Neutral graph" }, nodes: [
      { id: "a", type: "station", label: "Review", position: { x: 40, y: 40 }, values: { "Asset.Name": "Valve", summary: "Inspect the evidence", rank: 1, enabled: false, hidden: { kept: [null, true] } }, blocks: { notes: [{ id: "note-a", type: "note", values: { message: "Keep this note" } }] } },
      { id: "b", type: "station", label: "Next", position: { x: 380, y: 45 }, values: { "Asset.Name": "Secondary", summary: "Choose a result", rank: "1", enabled: true }, blocks: { notes: [] } },
      { id: "c", type: "sink", label: "Archive", position: { x: 720, y: 70 }, values: {}, blocks: { notes: [] } },
      { id: "external", type: "unavailable", position: { x: 380, y: 370 }, values: { untouched: [3, { opaque: true }] }, blocks: { plugin: [{ id: "plugin-block", type: "unknown-block", values: { preserve: true } }] }, foreign: { retained: true } }
    ], connections: [
      { id: "edge-1", type: "link", source: { nodeId: "a", portId: "ok" }, target: { nodeId: "b", portId: "in" }, values: { hidden: ["retain"] }, blocks: { effects: [] } },
      { id: "edge-2", type: "link", source: { nodeId: "b", portId: "ok" }, target: { nodeId: "c", portId: "in" }, values: {}, blocks: { effects: [{ id: "audit-edge", type: "audit", values: { preserve: true } }] } },
      { id: "unknown-edge", type: "unknown-link", source: { nodeId: "external", portId: "external-out" }, target: { nodeId: "c", portId: "in" }, values: { foreign: true }, blocks: {} }
    ], extensions: JSON.parse('{"__proto__":{"retained":true},"foreign":[false,4]}')
  };
  return { schema, document };
}
