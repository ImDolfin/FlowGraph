import assert from "node:assert/strict";
import test from "node:test";
import { canCreateBlock, canCreateConnection, canPasteBlocks, getCompatibleNodeInputs } from "../dist/index.js";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

test("permission probes reuse draft cardinality and compatibility without modifying supplied state", () => {
  const { schema, document } = editingFixture();
  const original = structuredClone({ schema, document });
  const source = { nodeId: "a", portId: "out" }, target = { nodeId: "b", portId: "in" };
  assert.equal(canCreateConnection(schema, document, "link", source, target), true);
  schema.nodes[0].rules.ports[1].maxConnections = 1;
  assert.equal(canCreateConnection(schema, document, "link", source, target), false);
  assert.equal(canCreateConnection(schema, document, "link", source, target, "edge"), true);
  assert.equal(canCreateConnection(schema, document, "link", target, source), false);
  assert.equal(canCreateConnection(schema, document, "link", source, { nodeId: "a", portId: "in" }), false);
  assert.equal(canCreateConnection(schema, document, "missing", source, target), false);
  assert.equal(canCreateConnection(schema, document, "link", source, target, "missing"), false);
  schema.nodes[0].rules.ports[1].maxConnections = 0;
  assert.equal(canCreateConnection(schema, document, "link", source, target, "edge"), false);
  assert.deepEqual(document, original.document);
  delete schema.nodes[0].rules.ports[1].maxConnections;
  assert.deepEqual(schema, original.schema);
});

test("effective rules and explicit empty type lists drive both connection and block probes", () => {
  const { schema, document } = editingFixture();
  schema.instanceRules = {
    documentId: document.id,
    nodes: { a: { ports: [{ id: "dynamic", direction: "output", label: "Dynamic", connectionTypes: [] }], blockSlots: [] } }
  };
  assert.equal(canCreateConnection(schema, document, "link", { nodeId: "a", portId: "dynamic" }, { nodeId: "b", portId: "in" }), false);
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "note"), false);
  schema.instanceRules.documentId = "other";
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "note"), true);
  schema.nodes[0].rules.blockSlots[0].allowedTypes = [];
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "note"), false);
  assert.equal(canCreateBlock(schema, document, { kind: "connection", id: "edge" }, "effects", "note"), true);
  schema.connections[0].blockSlots[0].maxItems = 1;
  assert.equal(canCreateBlock(schema, document, { kind: "connection", id: "edge" }, "effects", "note"), false);
});

test("unknown loaded nodes remain intact without becoming creation-eligible through ghost ports", () => {
  const { schema, document } = editingFixture();
  document.nodes[0].type = "unavailable";
  const original = structuredClone(document);
  assert.equal(canCreateConnection(schema, document, "link", { nodeId: "a", portId: "out" }, { nodeId: "b", portId: "in" }), false);
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "note"), false);
  assert.deepEqual(document, original);
});

test("connected-node proposals use input permissions and source maxima without invoking live model policy", () => {
  const { schema, document } = editingFixture();
  const before = structuredClone(document);
  const source = { nodeId: "a", portId: "out" };
  assert.deepEqual(getCompatibleNodeInputs(schema, document, "link", source, "station").map(port => port.id), ["in"]);
  schema.nodes[0].rules.ports[1].maxConnections = 1;
  assert.deepEqual(getCompatibleNodeInputs(schema, document, "link", source, "station"), []);
  assert.deepEqual(document, before);
});

test("block clipboard permissions check the whole fragment and retain explicitly allowed unknown types", () => {
  const { schema, document } = editingFixture();
  schema.nodes[0].rules.blockSlots[0].allowedTypes = ["unavailable"];
  schema.nodes[0].rules.blockSlots[0].maxItems = 1;
  const opaque = { id: "opaque", type: "unavailable", values: { retain: true } };
  const before = structuredClone(document);
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "unavailable"), false);
  assert.equal(canPasteBlocks(schema, document, { kind: "node", id: "a" }, "notes", [opaque]), true);
  assert.equal(canPasteBlocks(schema, document, { kind: "node", id: "a" }, "notes", [opaque, { ...opaque, id: "opaque-2" }]), false);
  assert.deepEqual(document, before);
});
