/** Neutral editing fixtures; each call returns independent authored state. */
export function editingFixture() {
  const field = (id, binding, extra = {}) => ({
    id, label: id, binding, control: "json", value: { type: "any" }, ...extra
  });
  const schema = {
    kind: "schema", formatVersion: "1.0", id: "board-schema", fields: [],
    nodes: [{
      type: "station", label: "Station",
      fields: [
        field("settings", ["values", "settings"], { defaultValue: { choices: ["first"] } }),
        field("nullable", ["values", "nullable"], { defaultValue: null }),
        field("absent", ["values", "absent"]),
        field("hidden", ["values", "hidden"], {
          defaultValue: ["retained"], metadata: [{ name: "Hidden", values: {} }]
        })
      ],
      rules: {
        ports: [
          { id: "in", label: "Input", direction: "input" },
          { id: "out", label: "Output", direction: "output" }
        ],
        blockSlots: [{ id: "notes", label: "Notes", allowedTypes: ["note"] }]
      }
    }],
    blocks: [{ type: "note", label: "Note", allowAsEffect: true, fields: [] }],
    connections: [{
      type: "link", label: "Link", fields: [],
      blockSlots: [{ id: "effects", label: "Effects", allowedTypes: ["note"] }]
    }],
    panels: [], operations: []
  };
  const node = (id, x) => ({
    id, type: "station", position: { x, y: 20 }, values: {}, blocks: {}
  });
  const document = {
    kind: "document", formatVersion: "1.0", id: "board", schemaId: schema.id,
    values: {}, nodes: [node("a", 10), node("b", 100)],
    connections: [{
      id: "edge", type: "link",
      source: { nodeId: "a", portId: "out" }, target: { nodeId: "b", portId: "in" },
      values: { caption: "Keep" }, blocks: {
        effects: [{ id: "edge-note", type: "note", values: { message: "Audit" } }]
      }
    }]
  };
  return { schema, document };
}

/** All authored IDs, including blocks in unfamiliar slots. */
export function authoredIds(document) {
  return [...document.nodes, ...document.connections].flatMap(entity => [
    entity.id, ...Object.values(entity.blocks).flatMap(blocks => blocks.map(block => block.id))
  ]);
}
