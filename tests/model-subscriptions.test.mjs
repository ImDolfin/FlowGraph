import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel } from "../dist/index.js";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const root = { kind: "document" };
const node = id => ({ kind: "node", id });
const edit = (model, count) => model.transact("Count", draft => draft.set(root, ["values", "count"], count));

test("immutable snapshots share unchanged branches and history without cloning on read", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const initial = model.snapshot;
  schema.nodes[0].label = "Outside";
  document.nodes[0].values.outside = true;
  assert.equal(model.schema.nodes[0].label, "Station");
  assert.equal(model.document.nodes[0].values.outside, undefined);
  assert.ok(Object.isFrozen(initial));
  assert.ok(Object.isFrozen(initial.document.nodes[0].values));
  assert.throws(() => { initial.document.nodes[0].values.changed = true; }, TypeError);
  for (let i = 0; i < 10_000; i++) assert.equal(model.snapshot, initial);
  edit(model, 1);
  const accepted = model.snapshot;
  assert.notEqual(accepted.document, initial.document);
  assert.equal(accepted.document.nodes, initial.document.nodes);
  assert.equal(accepted.schema, initial.schema);
  assert.equal(model.document, accepted.document);
  assert.equal(model.schema, accepted.schema);
  assert.equal(model.selection, accepted.selection);
  assert.equal(model.changeId, accepted.changeId);
  assert.ok(model.undo());
  assert.equal(model.document, initial.document);
  assert.ok(model.redo());
  assert.equal(model.document, accepted.document);
});

test("notifications describe transactions, selections, replacements and history after publication", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const events = [];
  model.subscribe(change => { assert.equal(change.changeId, model.changeId); assert.ok(Object.isFrozen(change)); events.push(change); });
  assert.deepEqual(events, []);
  model.select({ targets: [node("a")], primary: node("a") });
  model.select({ targets: [node("a")], primary: node("a") });
  model.select({ targets: [node("a"), node("missing")], primary: node("a") });
  edit(model, 1);
  edit(model, 1);
  model.undo();
  model.redo();
  const candidate = structuredClone(model.document);
  candidate.values.count = 2;
  model.propose("External", candidate);
  assert.deepEqual(events.map(event => [event.reason, event.changeId, event.schemaChanged]), [
    ["selection", "0", false], ["transaction", "1", false], ["undo", "2", false], ["redo", "3", false], ["replace", "4", false]
  ]);
  assert.equal(events.at(-1).label, "External");
  assert.equal(events[2].label, "Count");
  assert.throws(() => model.transact("Broken", () => { throw Error("Stop"); }));
  assert.equal(events.length, 5);
});

test("policy schema publications and undo/redo report schemaChanged with detached decisions", () => {
  const { schema, document } = editingFixture();
  let retained;
  const model = new DocumentModel(schema, document, { policy: { evaluate(proposal) {
    retained = { kind: "accept", document: proposal.proposed, schema: { ...proposal.schema, revision: "new" } };
    return retained;
  } } });
  const events = [];
  model.subscribe(change => events.push(change));
  edit(model, 1);
  retained.document.values.count = 900;
  retained.schema.revision = "outside";
  assert.equal(model.document.values.count, 1);
  assert.equal(model.schema.revision, "new");
  model.undo(); model.redo();
  assert.deepEqual(events.map(event => event.schemaChanged), [true, true, true]);
});

test("rejected policy, selection-only drafts and no-op history have precise notification behavior", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document, { policy: { evaluate() { return { kind: "reject", diagnostics: [] }; } } });
  const events = [];
  model.subscribe(change => events.push(change));
  assert.equal(edit(model, 1).kind, "rejected");
  assert.equal(model.undo(), false);
  assert.equal(model.redo(), false);
  assert.deepEqual(events, []);
  assert.equal(model.transact("Pick", draft => draft.select({ targets: [node("b")] })).kind, "unchanged");
  assert.deepEqual(events.map(event => event.reason), ["selection"]);
  assert.equal(model.changeId, "0");
  assert.equal(model.canUndo, false);
});

test("subscriber lifetimes, failures and reentrant notification order are independent", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const abort = new AbortController(), preAborted = new AbortController();
  preAborted.abort();
  let calls = 0;
  const same = () => calls++;
  const stop = model.subscribe(same, abort.signal);
  model.subscribe(same, abort.signal);
  model.subscribe(same, preAborted.signal);
  stop(); stop();
  edit(model, 1);
  assert.equal(calls, 1);
  abort.abort();
  edit(model, 2);
  assert.equal(calls, 1);
  const order = [];
  model.subscribe(change => { order.push(`a:${change.changeId}`); if (change.changeId === "3") edit(model, 4); throw Error("Observer failure"); });
  model.subscribe(change => order.push(`b:${change.changeId}`));
  assert.equal(edit(model, 3).kind, "accepted");
  assert.equal(model.document.values.count, 4);
  assert.deepEqual(order, ["a:3", "b:3", "a:4", "b:4"]);
});

test("500 node scaling smoke retains snapshot and untouched node identity during repeated previews", () => {
  const { schema, document } = editingFixture();
  document.nodes = Array.from({ length: 500 }, (_, i) => ({ ...document.nodes[0], id: `n${i}`, position: { x: i * 10, y: 0 } }));
  document.connections = [];
  const model = new DocumentModel(schema, document);
  const before = model.snapshot;
  for (let move = 0; move < 1000; move++) assert.equal(model.snapshot, before);
  model.transact("Move", draft => draft.set(node("n0"), ["position"], { x: 10, y: 20 }));
  assert.notEqual(model.document.nodes[0], before.document.nodes[0]);
  for (let i = 1; i < 500; i++) assert.equal(model.document.nodes[i], before.document.nodes[i]);
});

test("replacement rejects accessors without evaluating them or publishing state", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  let getterCalls = 0;
  const candidate = { ...document };
  Object.defineProperty(candidate, "id", { enumerable: true, get() { getterCalls++; return document.id; } });
  const before = model.snapshot;
  assert.throws(() => model.propose("Accessor", candidate), /data properties/);
  assert.equal(getterCalls, 0);
  assert.equal(model.snapshot, before);
});
