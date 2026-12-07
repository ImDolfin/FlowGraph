import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel, getDocumentIndex, getSchemaIndex, canConnect, getCreateConnectionPermission, getCreateBlockPermission, FlowGraphError } from "../dist/model.js";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

test("indexes memoize immutable versions and resolve entities, ownership, definitions and effective rules", () => {
  const { schema, document } = editingFixture();
  schema.instanceRules = { documentId: document.id, nodes: { a: { ports: [], blockSlots: [] } } };
  const model = new DocumentModel(schema, document);
  const index = getDocumentIndex(model.schema, model.document);
  assert.equal(index, getDocumentIndex(model.schema, model.document));
  assert.equal(getSchemaIndex(model.schema), index.definitions);
  assert.equal(index.entity({ kind: "document" }), model.document);
  assert.equal(index.node("a"), model.document.nodes[0]);
  assert.equal(index.entity({ kind: "block", id: "edge-note" }), model.document.connections[0].blocks.effects[0]);
  assert.deepEqual(index.blockLocation("edge-note"), { owner: { kind: "connection", id: "edge" }, slot: "effects", index: 0 });
  assert.equal(index.definition({ kind: "node", id: "a" }), model.schema.nodes[0]);
  assert.equal(index.fields({ kind: "node", id: "a" }), model.schema.nodes[0].fields);
  assert.deepEqual(index.rules("a").ports, []);
  assert.equal(index.rules("b"), model.schema.nodes[0].rules);
  assert.equal(index.incident("a")[0], index.connection("edge"));
  assert.equal(index.incoming("b")[0], index.outgoing("a")[0]);
  assert.ok(Object.isFrozen(index.incident("a")));
  assert.equal(index.entity({ kind: "node", id: "missing" }), undefined);
  model.select({ targets: [{ kind: "node", id: "b" }] });
  assert.equal(getDocumentIndex(model.schema, model.document), index);
  model.transact("Value", draft => draft.set({ kind: "document" }, ["values", "x"], 1));
  assert.notEqual(getDocumentIndex(model.schema, model.document), index);
  model.undo();
  assert.equal(getDocumentIndex(model.schema, model.document), index);
});

test("mutable inputs are never incorrectly cached between permission probes", () => {
  const { schema, document } = editingFixture();
  const before = getDocumentIndex(schema, document);
  document.nodes[0].id = "changed";
  assert.equal(getDocumentIndex(schema, document).node("changed"), document.nodes[0]);
  assert.equal(before.node("changed"), undefined);
  schema.nodes[0].type = "different";
  assert.equal(getSchemaIndex(schema).node("different"), schema.nodes[0]);
});

test("cheap connection preview agrees with authoritative permissions across limits, types and redirects", () => {
  const { schema, document } = editingFixture();
  const source = { nodeId: "a", portId: "out" }, target = { nodeId: "b", portId: "in" };
  const check = (type = "link", from = source, to = target, id) => {
    const preview = canConnect(getDocumentIndex(schema, document), type, from, to, id);
    const authoritative = getCreateConnectionPermission(schema, document, type, from, to, id);
    assert.equal(preview.ok, authoritative.ok);
    if (!preview.ok) assert.equal(preview.code, authoritative.code);
    return preview;
  };
  assert.equal(check().ok, true);
  assert.equal(check("missing").code, "unknown-definition");
  assert.equal(check("link", target, source).code, "port-incompatible");
  assert.equal(check("link", source, { nodeId: "a", portId: "in" }).code, "self-connection");
  assert.equal(check("link", source, target, "missing").code, "unknown-target");
  schema.nodes[0].rules.ports[1].maxConnections = 1;
  assert.equal(check().code, "connection-limit");
  assert.equal(check("link", source, target, "edge").ok, true);
  schema.nodes[0].rules.ports[0].connectionTypes = [];
  assert.equal(check("link", source, target, "edge").code, "port-incompatible");
});

test("editing errors and permission reasons are stable and retain TypeError compatibility", () => {
  const { schema, document } = editingFixture();
  schema.nodes[0].fields[0].readOnly = true;
  schema.nodes[0].rules.blockSlots[0].maxItems = 0;
  const model = new DocumentModel(schema, document);
  assert.throws(() => model.transact("Unknown", draft => draft.createNode("missing")), error => error instanceof FlowGraphError && error instanceof TypeError && error.code === "unknown-definition");
  assert.throws(() => model.transact("Read only", draft => draft.set({ kind: "node", id: "a" }, ["values", "settings"], {})), error => error.code === "read-only-field");
  assert.equal(getCreateBlockPermission(schema, document, { kind: "node", id: "a" }, "notes", "note").code, "slot-full");
});
