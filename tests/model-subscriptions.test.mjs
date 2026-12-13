import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const root = { kind: "document" };
const node = (id) => ({ kind: "node", id });
const edit = (model, count) => model.transact("Count", (draft) => draft.set(root, ["values", "count"], count));

/** Snapshots are immutable and reuse unchanged branches through edits and history. */
test("immutable snapshots share unchanged branches and history without cloning on read", () => {
  // Arrange: Keep the original authored inputs and the initial model snapshot.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const initial = model.snapshot;
  // Act: Mutate caller-owned values after opening the model.
  schema.nodes[0].label = "Outside";
  document.nodes[0].values.outside = true;
  // Assert: The detached snapshot remains frozen and repeated reads retain its identity.
  assert.equal(model.schema.nodes[0].label, "Station");
  assert.equal(model.document.nodes[0].values.outside, undefined);
  assert.ok(Object.isFrozen(initial));
  assert.ok(Object.isFrozen(initial.document.nodes[0].values));
  assert.throws(() => {
    initial.document.nodes[0].values.changed = true;
  }, TypeError);
  for (let i = 0; i < 10_000; i++) {
    assert.equal(model.snapshot, initial);
  }
  // Act: Change a document value.
  edit(model, 1);
  const accepted = model.snapshot;
  // Assert: The accepted snapshot shares untouched branches and history restores existing versions.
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

/** Subscribers receive post-publication events only for effective model changes. */
test("notifications describe transactions, selections, replacements and history after publication", () => {
  // Arrange: Record changes and check the published ID inside each callback.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const events = [];
  model.subscribe((change) => {
    assert.equal(change.changeId, model.changeId);
    assert.ok(Object.isFrozen(change));
    events.push(change);
  });
  assert.deepEqual(events, []);
  // Act: Combine effective changes with duplicate selections and no-op edits.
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
  // Assert: Only effective changes produce events in publication order.
  assert.deepEqual(
    events.map((event) => [event.reason, event.changeId, event.schemaChanged]),
    [
      ["selection", "0", false],
      ["transaction", "1", false],
      ["undo", "2", false],
      ["redo", "3", false],
      ["replace", "4", false],
    ],
  );
  assert.equal(events.at(-1).label, "External");
  assert.equal(events[2].label, "Count");
  // Act and assert: A failed edit leaves the event stream unchanged.
  assert.throws(() =>
    model.transact("Broken", () => {
      throw Error("Stop");
    }),
  );
  assert.equal(events.length, 5);
});

/** Policy schema changes publish detached data and report changes through history. */
test("policy schema publications and undo/redo report schemaChanged with detached decisions", () => {
  // Arrange: Retain the mutable policy decision and record change events.
  const { schema, document } = editingFixture();
  let retained;
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        retained = { kind: "accept", document: proposal.proposed, schema: { ...proposal.schema, revision: "new" } };
        return retained;
      },
    },
  });
  const events = [];
  model.subscribe((change) => events.push(change));
  // Act: Commit the decision, then mutate the policy-owned copy.
  edit(model, 1);
  retained.document.values.count = 900;
  retained.schema.revision = "outside";
  // Assert: The published document and schema retain their accepted values.
  assert.equal(model.document.values.count, 1);
  assert.equal(model.schema.revision, "new");
  // Act and assert: Undo and redo each report the restored schema.
  model.undo();
  model.redo();
  assert.deepEqual(
    events.map((event) => event.schemaChanged),
    [true, true, true],
  );
});

/** Rejected edits and empty history stay silent while a selection-only draft publishes selection. */
test("rejected policy, selection-only drafts and no-op history have precise notification behavior", () => {
  // Arrange: Subscribe to a model whose policy rejects authored edits.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate() {
        return { kind: "reject", diagnostics: [] };
      },
    },
  });
  const events = [];
  model.subscribe((change) => events.push(change));
  // Act and assert: Reject the edit and leave history and subscribers untouched.
  assert.equal(edit(model, 1).kind, "rejected");
  assert.equal(model.undo(), false);
  assert.equal(model.redo(), false);
  assert.deepEqual(events, []);
  // Act and assert: An accepted selection-only draft publishes selection outside authored history.
  assert.equal(model.transact("Pick", (draft) => draft.select({ targets: [node("b")] })).kind, "unchanged");
  assert.deepEqual(
    events.map((event) => event.reason),
    ["selection"],
  );
  assert.equal(model.changeId, "0");
  assert.equal(model.canUndo, false);
});

/** Independent subscriptions preserve event order during cancellation, listener errors and reentry. */
test("subscriber lifetimes, failures and reentrant notification order are independent", () => {
  // Arrange: Register the same callback with separate lifetimes.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const abort = new AbortController(),
    preAborted = new AbortController();
  preAborted.abort();
  let calls = 0;
  const same = () => calls++;
  const stop = model.subscribe(same, abort.signal);
  model.subscribe(same, abort.signal);
  model.subscribe(same, preAborted.signal);
  // Act: Unsubscribe one registration and then abort the other.
  stop();
  stop();
  edit(model, 1);
  // Assert: The remaining active registration observes the first edit.
  assert.equal(calls, 1);
  abort.abort();
  edit(model, 2);
  assert.equal(calls, 1);
  const order = [];
  // Arrange: Add a throwing listener that commits a new edit during publication.
  model.subscribe((change) => {
    order.push(`a:${change.changeId}`);
    if (change.changeId === "3") {
      edit(model, 4);
    }
    throw Error("Observer failure");
  });
  model.subscribe((change) => order.push(`b:${change.changeId}`));
  // Act and assert: All listeners see the original edit before the reentrant edit.
  assert.equal(edit(model, 3).kind, "accepted");
  assert.equal(model.document.values.count, 4);
  assert.deepEqual(order, ["a:3", "b:3", "a:4", "b:4"]);
});

/** A replacement with an accessor is rejected before evaluation or publication. */
test("replacement rejects accessors without evaluating them or publishing state", () => {
  // Arrange: Add an accessor to a proposed document identity.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  let getterCalls = 0;
  const candidate = { ...document };
  Object.defineProperty(candidate, "id", {
    enumerable: true,
    get() {
      getterCalls++;
      return document.id;
    },
  });
  const before = model.snapshot;
  // Act and assert: Reject the proposal without calling the getter or changing the snapshot.
  assert.throws(() => model.propose("Accessor", candidate), /data properties/);
  assert.equal(getterCalls, 0);
  assert.equal(model.snapshot, before);
});
