import assert from "node:assert/strict";
import test from "node:test";
import { canCreateBlock, canCreateConnection, canPasteBlocks, getCompatibleNodeInputs } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

/** Connection permission probes apply draft compatibility and capacity without changing the model input. */
test("permission probes reuse draft cardinality and compatibility without modifying supplied state", () => {
  // Arrange: Use an authored edge and retain the original schema and document.
  const { schema, document } = editingFixture();
  const original = structuredClone({ schema, document });
  const source = { nodeId: "a", portId: "out" },
    target = { nodeId: "b", portId: "in" };
  // Act and assert: Allow a valid route before adding a source limit.
  assert.equal(canCreateConnection(schema, document, "link", source, target), true);
  schema.nodes[0].rules.ports[1].maxConnections = 1;
  // Act and assert: The existing edge may redirect within its own allocation; invalid endpoints still fail.
  assert.equal(canCreateConnection(schema, document, "link", source, target), false);
  assert.equal(canCreateConnection(schema, document, "link", source, target, "edge"), true);
  assert.equal(canCreateConnection(schema, document, "link", target, source), false);
  assert.equal(canCreateConnection(schema, document, "link", source, { nodeId: "a", portId: "in" }), false);
  assert.equal(canCreateConnection(schema, document, "missing", source, target), false);
  assert.equal(canCreateConnection(schema, document, "link", source, target, "missing"), false);
  schema.nodes[0].rules.ports[1].maxConnections = 0;
  assert.equal(canCreateConnection(schema, document, "link", source, target, "edge"), false);
  // Assert: Probing leaves the supplied graphs unchanged.
  assert.deepEqual(document, original.document);
  delete schema.nodes[0].rules.ports[1].maxConnections;
  assert.deepEqual(schema, original.schema);
});

/** Effective document rules and explicit type restrictions govern permission probes. */
test("effective rules and explicit empty type lists drive both connection and block probes", () => {
  // Arrange: Install document-scoped overrides on a node.
  const { schema, document } = editingFixture();
  schema.instanceRules = {
    documentId: document.id,
    nodes: { a: { ports: [{ id: "dynamic", direction: "output", label: "Dynamic", connectionTypes: [] }], blockSlots: [] } },
  };
  // Act and assert: Use the scoped rules only for the matching document.
  assert.equal(
    canCreateConnection(schema, document, "link", { nodeId: "a", portId: "dynamic" }, { nodeId: "b", portId: "in" }),
    false,
  );
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "note"), false);
  schema.instanceRules.documentId = "other";
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "note"), true);
  // Act and assert: An empty type list denies attachments and a full connection slot accepts no more.
  schema.nodes[0].rules.blockSlots[0].allowedTypes = [];
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "note"), false);
  assert.equal(canCreateBlock(schema, document, { kind: "connection", id: "edge" }, "effects", "note"), true);
  schema.connections[0].blockSlots[0].maxItems = 1;
  assert.equal(canCreateBlock(schema, document, { kind: "connection", id: "edge" }, "effects", "note"), false);
});

/** Unknown loaded nodes remain authored data without acquiring connection or block permissions. */
test("unknown loaded nodes remain intact without becoming creation-eligible through ghost ports", () => {
  // Arrange: Load a node whose definition is unavailable.
  const { schema, document } = editingFixture();
  document.nodes[0].type = "unavailable";
  const original = structuredClone(document);
  // Act and assert: Reject new structures on the unknown node and keep its existing data.
  assert.equal(
    canCreateConnection(schema, document, "link", { nodeId: "a", portId: "out" }, { nodeId: "b", portId: "in" }),
    false,
  );
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "note"), false);
  assert.deepEqual(document, original);
});

/** Connected-node proposals stop offering compatible inputs after source capacity fills. */
test("connected-node proposals use input permissions and source maxima without invoking live model policy", () => {
  // Arrange: Use the source of an existing authored route.
  const { schema, document } = editingFixture();
  const before = structuredClone(document);
  const source = { nodeId: "a", portId: "out" };
  // Act and assert: Offer the eligible input before limiting the source.
  assert.deepEqual(
    getCompatibleNodeInputs(schema, document, "link", source, "station").map((port) => port.id),
    ["in"],
  );
  schema.nodes[0].rules.ports[1].maxConnections = 1;
  // Assert: A full source yields no candidates and leaves the document intact.
  assert.deepEqual(getCompatibleNodeInputs(schema, document, "link", source, "station"), []);
  assert.deepEqual(document, before);
});

/** Clipboard permissions validate the complete fragment and accept explicitly allowed opaque blocks. */
test("block clipboard permissions check the whole fragment and retain explicitly allowed unknown types", () => {
  // Arrange: Create a destination with one slot for an unknown type.
  const { schema, document } = editingFixture();
  schema.nodes[0].rules.blockSlots[0].allowedTypes = ["unavailable"];
  schema.nodes[0].rules.blockSlots[0].maxItems = 1;
  const opaque = { id: "opaque", type: "unavailable", values: { retain: true } };
  const before = structuredClone(document);
  // Act and assert: Unknown types cannot be created, but the allowed authored block can be pasted within capacity.
  assert.equal(canCreateBlock(schema, document, { kind: "node", id: "a" }, "notes", "unavailable"), false);
  assert.equal(canPasteBlocks(schema, document, { kind: "node", id: "a" }, "notes", [opaque]), true);
  assert.equal(
    canPasteBlocks(schema, document, { kind: "node", id: "a" }, "notes", [opaque, { ...opaque, id: "opaque-2" }]),
    false,
  );
  assert.deepEqual(document, before);
});
