import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel } from "../dist/model.js";
import { parseContract, serializeContract } from "../dist/contracts.js";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const target = { kind: "connection", id: "edge" };
const source = { nodeId: "a", portId: "out" };
const destination = { nodeId: "b", portId: "in" };
const selection = { targets: [{ kind: "node", id: "a" }, { kind: "node", id: "b" }] };

test("connection placement preserves absent, null and extended points through model and JSON round trips", () => {
  for (const position of [undefined, null, { x: -12.5, y: 80.125, future: { keep: [null, "a"] } }]) {
    const { schema, document } = editingFixture();
    if (position !== undefined) document.connections[0].position = structuredClone(position);
    document.connections[0].future = { opaque: true };
    const expected = structuredClone(document);
    const model = new DocumentModel(schema, document);
    if (position) {
      document.connections[0].position.future.keep.push("outside");
      assert.equal(Object.isFrozen(model.document.connections[0].position.future.keep), true);
    }
    assert.deepEqual(model.document, expected);
    const roundTrip = parseContract(serializeContract(model.document));
    assert.deepEqual(roundTrip, expected);
    assert.deepEqual(new DocumentModel(schema, roundTrip).document, expected);
    model.transact("Unrelated metadata", draft => draft.set({ kind: "document" }, ["values", "edited"], true));
    assert.deepEqual(model.document.connections[0], expected.connections[0]);
    assert.equal(Object.hasOwn(model.document.connections[0], "position"), position !== undefined);
  }
});

test("connection position editing, reconnecting and automatic reset retain content and undo exact authored states", () => {
  const { schema, document } = editingFixture();
  schema.connections.push({ ...structuredClone(schema.connections[0]), type: "alternate" });
  const model = new DocumentModel(schema, document);
  const initial = model.document;
  const supplied = { x: 25.5, y: -3, future: { keep: true } };
  model.transact("Move link", draft => draft.set(target, ["position"], supplied));
  supplied.x = 999;
  assert.deepEqual(model.document.connections[0].position, { x: 25.5, y: -3, future: { keep: true } });
  const positioned = model.document;
  model.transact("Reconnect", draft => {
    draft.setEndpoints("edge", { nodeId: "b", portId: "out" }, { nodeId: "a", portId: "in" });
    draft.changeType(target, "alternate");
    draft.set(target, ["position", "y"], 10.25);
  });
  assert.deepEqual(model.document.connections[0].position, { x: 25.5, y: 10.25, future: { keep: true } });
  assert.deepEqual(model.document.connections[0].blocks, initial.connections[0].blocks);
  model.undo();
  assert.equal(model.document, positioned);
  model.transact("Explicit automatic placement", draft => draft.set(target, ["position"], null));
  assert.equal(model.document.connections[0].position, null);
  model.transact("Reset automatic placement", draft => draft.unset(target, ["position"]));
  assert.deepEqual(model.document, initial, "unset restores the original serialized payload without synthesizing null");
  model.undo();
  assert.equal(model.document.connections[0].position, null);
  model.undo();
  assert.equal(model.document, positioned);
  model.undo();
  assert.equal(model.document, initial);
  model.redo();
  assert.equal(model.document, positioned);
});

test("connection creation keeps omission absent and lets explicit positions override detached schema defaults", () => {
  const { schema, document } = editingFixture();
  const automatic = new DocumentModel(schema, document);
  let omitted;
  automatic.transact("Create automatic link", draft => { omitted = draft.createConnection("link", source, destination); });
  assert.equal(Object.hasOwn(automatic.document.connections.find(connection => connection.id === omitted), "position"), false);

  schema.connections[0].fields.push({
    id: "position", label: "Position", binding: ["position"], control: "json", value: { type: "any" },
    defaultValue: { x: 20, y: 40, extra: ["retained"] }
  });
  const model = new DocumentModel(schema, document);
  const explicit = { x: 8, y: 9, extra: ["explicit"] };
  let defaultId, nullId, explicitId;
  model.transact("Create positioned links", draft => {
    defaultId = draft.createConnection("link", source, destination);
    nullId = draft.createConnection("link", source, destination, { position: null });
    explicitId = draft.createConnection("link", source, destination, { position: explicit });
  });
  explicit.extra.push("outside");
  const connection = id => model.document.connections.find(item => item.id === id);
  assert.deepEqual(connection(defaultId).position, { x: 20, y: 40, extra: ["retained"] });
  assert.equal(connection(nullId).position, null);
  assert.deepEqual(connection(explicitId).position, { x: 8, y: 9, extra: ["explicit"] });
  assert.equal(Object.hasOwn(model.document.connections[0], "position"), false, "loading does not apply the new default");
});

test("malformed connection positions reject load, direct edits, proposals and policy output atomically", () => {
  for (const position of [true, 0, "manual", [], {}, { x: 1 }, { x: "1", y: 2 }, { x: 1, y: null }, { x: NaN, y: 2 }, { x: 1, y: Infinity }, undefined]) {
    const { schema, document } = editingFixture();
    const invalid = structuredClone(document);
    invalid.connections[0].position = position;
    assert.throws(() => new DocumentModel(schema, invalid), TypeError);

    const model = new DocumentModel(schema, document);
    const before = model.snapshot;
    if (position !== undefined) assert.throws(() => model.transact("Malformed position", draft => draft.set(target, ["position"], position)), TypeError);
    assert.throws(() => model.propose("Malformed proposal", invalid), TypeError);
    assert.equal(model.snapshot, before);
    assert.equal(model.canUndo, false);

    const policyModel = new DocumentModel(schema, document, {
      policy: { evaluate(proposal) { proposal.proposed.connections[0].position = position; return { kind: "accept", document: proposal.proposed }; } }
    });
    const policyBefore = policyModel.snapshot;
    assert.throws(() => policyModel.transact("Policy edit", draft => draft.set({ kind: "document" }, ["values", "edit"], true)), TypeError);
    assert.equal(policyModel.snapshot, policyBefore);
    assert.equal(policyModel.canUndo, false);
  }
  const { document } = editingFixture();
  document.connections[0].position = { futureCoordinates: "opaque JSON" };
  assert.deepEqual(parseContract(serializeContract(document)), document, "envelope helpers remain raw JSON helpers rather than typed model validation");
});

test("position accessors are rejected at JSON trust boundaries without running them", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const before = model.snapshot;
  let calls = 0;
  const point = { y: 2 };
  Object.defineProperty(point, "x", { enumerable: true, get() { calls++; return 1; } });
  const invalid = structuredClone(document);
  invalid.connections[0].position = point;
  assert.throws(() => new DocumentModel(schema, invalid), TypeError);
  assert.throws(() => model.propose("Accessor position", invalid), TypeError);
  assert.throws(() => model.transact("Accessor point", draft => draft.set(target, ["position"], point)), TypeError);
  assert.equal(calls, 0);
  assert.equal(model.snapshot, before);
});

test("policy can reject or transform a link move while position history stays isolated", () => {
  const { schema, document } = editingFixture();
  let returned;
  const model = new DocumentModel(schema, document, {
    policy: { evaluate(proposal) {
      if (proposal.label === "Blocked move") return { kind: "reject", diagnostics: [] };
      proposal.proposed.connections[0].position.x = Math.round(proposal.proposed.connections[0].position.x);
      returned = proposal.proposed;
      return { kind: "accept", document: returned };
    } }
  });
  const initial = model.document;
  assert.equal(model.transact("Blocked move", draft => draft.set(target, ["position"], { x: 1, y: 2 })).kind, "rejected");
  assert.equal(model.document, initial);
  assert.equal(model.canUndo, false);
  model.transact("Adjusted move", draft => draft.set(target, ["position"], { x: 3.75, y: 8, extra: { keep: true } }));
  returned.connections[0].position.extra.keep = false;
  assert.deepEqual(model.document.connections[0].position, { x: 4, y: 8, extra: { keep: true } });
  model.undo();
  assert.equal(model.document, initial);
  model.redo();
  assert.deepEqual(model.document.connections[0].position, { x: 4, y: 8, extra: { keep: true } });
});

test("subgraph copying offsets authored link positions and preserves opaque coordinate members", () => {
  for (const position of [undefined, null, { x: 12.5, y: -8.25, relativeTo: "a", future: { keep: [1, null] } }]) {
    const { schema, document } = editingFixture();
    if (position !== undefined) document.connections[0].position = structuredClone(position);
    const model = new DocumentModel(schema, document);
    const initial = model.document;
    const clipboard = model.copy(selection);
    const originalClipboard = structuredClone(clipboard);
    model.transact("Paste subgraph", draft => draft.paste(clipboard, { offset: { x: 100, y: -20 } }));
    const pasted = model.document.connections.find(connection => connection.id !== "edge");
    if (position) {
      assert.deepEqual(pasted.position, { ...position, x: 112.5, y: -28.25 });
      assert.notEqual(pasted.source.nodeId, position.relativeTo, "declared endpoints remap while opaque point members stay exact");
      clipboard.connections[0].position.future.keep.push("outside");
      assert.deepEqual(pasted.position.future.keep, [1, null]);
    } else {
      assert.equal(Object.hasOwn(pasted, "position"), position !== undefined);
      if (position === null) assert.equal(pasted.position, null);
    }
    assert.deepEqual(model.document.nodes.find(node => node.id === pasted.source.nodeId).position, { x: 110, y: 0 });
    assert.deepEqual(model.document.connections[0], initial.connections[0]);
    const copied = model.document;
    model.undo();
    assert.equal(model.document, initial);
    model.redo();
    assert.equal(model.document, copied);
    assert.deepEqual(originalClipboard, model.copy(selection), "copying the originals remains detached from paste offsets");
  }
});
