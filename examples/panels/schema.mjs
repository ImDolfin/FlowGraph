import { WIRE_FORMAT_VERSION } from "@flowgraph/editor";
import { assetPanelOperations } from "./operations.mjs";

const literal = (value) => ({ source: "literal", value });
const input = (...path) => ({ source: "panel", path });
const request = (properties) => ({ source: "object", properties });
const field = (id, label, binding, extra = {}) => ({ id, label, binding, control: "text", value: { type: "string" }, ...extra });

/** Standalone authoring declarations; operation IDs contain no transport routes or handlers. */
export const schema = {
  kind: "schema",
  formatVersion: WIRE_FORMAT_VERSION,
  id: "assignment-example",
  fields: [],
  nodes: [
    {
      type: "station",
      label: "Station",
      fields: [field("title", "Title", ["label"]), field("asset", "Assigned asset", ["values", "asset"], { readOnly: true })],
      rules: {
        ports: [
          { id: "in", label: "Input", direction: "input" },
          { id: "out", label: "Output", direction: "output" },
        ],
        blockSlots: [],
      },
      appearance: { badges: [["values", "asset"]] },
    },
  ],
  blocks: [],
  connections: [{ type: "link", label: "Link", fields: [], blockSlots: [] }],
  panels: [
    { id: "graph", kind: "builtin", role: "graph", title: "Stations" },
    { id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "left", visible: false },
    {
      id: "assets",
      kind: "custom",
      title: "Matching assets",
      dock: "right",
      initialValues: { query: "" },
      fields: [
        field("query", "Find assets", ["values", "query"], { placeholder: "Search by name" }),
        field("assignment", "Assignment receipt", ["results", "assign", "message"], { readOnly: true, multiline: true }),
      ],
      lists: [
        {
          id: "matches",
          label: "Assets",
          items: input("results", "search"),
          rowKey: ["id"],
          columns: [{ id: "name", label: "Asset", value: ["name"] }],
        },
      ],
      reads: [
        {
          id: "search",
          operation: {
            operationId: assetPanelOperations.search,
            request: request({ query: input("values", "query"), nodeId: { source: "selection", path: ["primary", "id"] } }),
          },
          refresh: ["selection", "input", "manual"],
        },
      ],
      actions: [
        {
          id: "assign",
          label: "Assign selected asset",
          operation: {
            operationId: assetPanelOperations.assign,
            request: request({
              nodeId: { source: "selection", path: ["primary", "id"] },
              assetId: input("selection", "matches", 0),
            }),
          },
          enabledWhen: {
            kind: "all",
            conditions: [
              { kind: "compare", operator: "equals", input: { source: "selection", path: ["primary", "kind"] }, value: "node" },
              { kind: "compare", operator: "truthy", input: input("selection", "matches", 0) },
              { kind: "not", condition: { kind: "compare", operator: "exists", input: input("selection", "matches", 1) } },
            ],
          },
        },
      ],
      layout: [
        { kind: "field", id: "query" },
        { kind: "list", id: "matches" },
        { kind: "action", id: "assign" },
        { kind: "field", id: "assignment" },
      ],
    },
    {
      id: "review",
      kind: "custom",
      title: "Review note",
      dock: "right",
      initialValues: { note: "" },
      fields: [
        field("note", "Note", ["values", "note"], { multiline: true }),
        field("receipt", "Receipt", ["results", "submit", "message"], { readOnly: true }),
      ],
      lists: [],
      reads: [],
      actions: [
        {
          id: "submit",
          label: "Submit note",
          operation: {
            operationId: assetPanelOperations.submitNote,
            request: request({ text: input("values", "note"), category: literal("review") }),
          },
          enabledWhen: { kind: "compare", operator: "truthy", input: input("values", "note") },
        },
      ],
    },
  ],
  operations: [
    {
      id: assetPanelOperations.search,
      effect: "read",
      request: {
        type: "object",
        properties: { query: { type: "string" }, nodeId: { type: "string" } },
        required: ["query", "nodeId"],
      },
      response: {
        type: "array",
        items: {
          type: "object",
          properties: { id: { type: "string" }, name: { type: "string" } },
          required: ["id", "name"],
        },
      },
    },
    {
      id: assetPanelOperations.assign,
      effect: "command",
      request: {
        type: "object",
        properties: { nodeId: { type: "string" }, assetId: { type: "string" } },
        required: ["nodeId", "assetId"],
      },
      response: {
        type: "object",
        properties: { assigned: { type: "boolean" }, assetName: { type: "string" } },
        required: ["assigned", "assetName"],
      },
    },
    {
      id: assetPanelOperations.submitNote,
      effect: "command",
      request: {
        type: "object",
        properties: { text: { type: "string" }, category: { type: "string" } },
        required: ["text", "category"],
      },
      response: { type: "object", properties: { message: { type: "string" } } },
    },
  ],
};

/** Authored graph data is separate from panel inputs and endpoint result state. */
export const documentValue = {
  kind: "document",
  formatVersion: WIRE_FORMAT_VERSION,
  id: "asset-assignment",
  schemaId: schema.id,
  values: {},
  nodes: [
    { id: "review", type: "station", label: "Review station", position: { x: 40, y: 60 }, values: {}, blocks: {} },
    { id: "archive", type: "station", label: "Archive station", position: { x: 380, y: 90 }, values: {}, blocks: {} },
  ],
  connections: [
    {
      id: "next",
      type: "link",
      source: { nodeId: "review", portId: "out" },
      target: { nodeId: "archive", portId: "in" },
      values: {},
      blocks: {},
    },
  ],
};
