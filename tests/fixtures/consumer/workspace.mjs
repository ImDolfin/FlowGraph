import { WIRE_FORMAT_VERSION } from "@flowgraph/editor";

/** @type {import("@flowgraph/editor").EditorSchema} */
export const schema = {
  kind: "schema",
  formatVersion: WIRE_FORMAT_VERSION,
  id: "asset-board",
  revision: "definitions-7",
  fields: [
    { id: "name", label: "Name", binding: ["values", "name"], control: "text", value: { type: "string" } }
  ],
  nodes: [
    {
      type: "station",
      label: "Station",
      category: "Workspace",
      fields: [
        { id: "asset-name", label: "Asset", binding: ["values", "Asset.Name"], control: "text", value: { type: "string" }, defaultValue: "" },
        { id: "label", label: "Label", binding: ["label"], control: "text", value: { type: "string" } }
      ],
      rules: {
        ports: [
          { id: "in", label: "Input", direction: "input" },
          { id: "ok", label: "Accepted", direction: "output", maxConnections: 1 }
        ],
        blockSlots: [{ id: "checks", label: "Checks", allowedTypes: ["note"] }],
        allowSelfConnections: false
      },
      appearance: { title: ["values", "Asset.Name"], color: "#365a80" },
      metadata: [{ name: "Help", values: { message: "Review this asset." } }],
      actions: [{
        id: "reset-name", label: "Reset", fieldId: "asset-name",
        operation: { operationId: "asset.reset", request: { source: "target", path: ["id"] } }
      }]
    },
    {
      type: "sink", label: "Destination", fields: [],
      rules: { ports: [{ id: "in", label: "Input", direction: "input" }], blockSlots: [] }
    }
  ],
  blocks: [{
    type: "note", label: "Note", allowAsEffect: true,
    fields: [{
      id: "message", label: "Message", binding: ["values", "message"],
      control: "text", value: { type: "union", anyOf: [{ type: "null" }, { type: "string" }] },
      defaultValue: null
    }]
  }],
  connections: [{
    type: "link", label: "Link", fields: [],
    blockSlots: [{ id: "effects", label: "Effects", allowedTypes: ["note"] }]
  }],
  instanceRules: {
    documentId: "board-1",
    nodes: {
      a: {
        ports: [
          { id: "in", label: "Input", direction: "input" },
          { id: "ok", label: "Accepted", direction: "output" },
          { id: "retry", label: "Retry", direction: "output" }
        ],
        blockSlots: [{ id: "checks", label: "Checks", allowedTypes: ["note"] }]
      }
    }
  },
  panels: [
    { id: "canvas", kind: "builtin", role: "graph", title: "Graph" },
    { id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "right" },
    { id: "types", kind: "builtin", role: "catalog", title: "Types", dock: "left" },
    {
      id: "assets", kind: "custom", title: "Assets", dock: "right",
      initialValues: { query: "" },
      fields: [{
        id: "query", label: "Search", binding: ["values", "query"],
        control: "text", value: { type: "string" }, defaultValue: ""
      }, {
        id: "status", label: "Status", binding: ["observation", "status"],
        control: "text", value: { type: "string" }, readOnly: true
      }],
      reads: [{
        id: "matches",
        operation: {
          operationId: "assets.list",
          request: {
            source: "object",
            properties: {
              query: { source: "panel", path: ["values", "query"] },
              nodeId: { source: "selection", path: ["primary", "id"] }
            }
          }
        },
        refresh: ["open", "selection", "input", "manual"]
      }],
      lists: [{
        id: "matches", label: "Matches",
        items: { source: "panel", path: ["results", "matches"] },
        rowKey: ["id"],
        columns: [{ id: "name", label: "Name", value: ["name"] }]
      }],
      actions: [{
        id: "assign", label: "Assign",
        operation: {
          operationId: "assets.assign",
          request: {
            source: "object",
            properties: {
              assetId: { source: "panel", path: ["selection", "matches", 0] },
              nodeId: { source: "selection", path: ["primary", "id"] }
            }
          }
        },
        enabledWhen: {
          kind: "compare", operator: "exists",
          input: { source: "panel", path: ["selection", "matches", 0] }
        }
      }],
      layout: [
        { kind: "field", id: "query" }, { kind: "list", id: "matches" },
        { kind: "action", id: "assign" }
      ]
    }
  ],
  operations: [
    {
      id: "assets.list", effect: "read",
      request: {
        type: "object",
        properties: { query: { type: "string" }, nodeId: { type: "string" } },
        required: ["query", "nodeId"]
      },
      response: {
        type: "array",
        items: {
          type: "object",
          properties: { id: { type: "string" }, name: { type: "string" } },
          required: ["id", "name"]
        }
      }
    },
    {
      id: "assets.assign", effect: "command",
      request: {
        type: "object",
        properties: { assetId: { type: "string" }, nodeId: { type: "string" } },
        required: ["assetId", "nodeId"]
      },
      response: { type: "object", properties: { assigned: { type: "boolean" } } }
    },
    { id: "asset.reset", effect: "command", request: { type: "string" }, response: { type: "null" } }
  ],
  extensions: { producer: "standalone-example" }
};

/** @type {import("@flowgraph/editor").EditorDocument} */
export const document = {
  kind: "document",
  formatVersion: WIRE_FORMAT_VERSION,
  id: "board-1",
  schemaId: "asset-board",
  schemaRevision: "definitions-7",
  revision: "storage-23",
  values: { name: "Asset review" },
  nodes: [
    {
      id: "a", type: "station", label: "Review", position: { x: 30, y: 40 },
      values: { "Asset.Name": "Valve", enabled: true, retained: { extra: [null, 4, "x"] } },
      blocks: {
        checks: [
          { id: "note-2", type: "note", values: { message: null } },
          { id: "note-1", type: "unavailable-note", values: { untouched: { mode: "external" } } }
        ]
      }
    },
    { id: "b", type: "sink", position: { x: 400, y: 40 }, values: {}, blocks: {} }
  ],
  connections: [{
    id: "edge-1", type: "link",
    source: { nodeId: "a", portId: "ok" }, target: { nodeId: "b", portId: "in" },
    values: { caption: "Accepted" },
    blocks: { effects: [{ id: "audit-1", type: "note", values: { message: "Record" } }] }
  }],
  extensions: { sourceVersion: 3, opaque: { payload: ["unknown", false] } }
};
