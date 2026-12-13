import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel } from "@flowgraph/editor";
import { parseContract, serializeContract } from "@flowgraph/editor/contracts";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const target = { kind: "connection", id: "edge" };
const source = { nodeId: "a", portId: "out" };
const destination = { nodeId: "b", portId: "in" };
const selection = {
  targets: [
    { kind: "node", id: "a" },
    { kind: "node", id: "b" },
  ],
};

/** Loading and encoding preserve omitted, automatic and explicit link placement. */
test("connection placement preserves absent, null and extended points through model and JSON round trips", () => {
  for (const position of [undefined, null, { x: -12.5, y: 80.125, future: { keep: [null, "a"] } }]) {
    // Arrange: Create a connection with the current placement case and opaque data.
    const { schema, document } = editingFixture();
    if (position !== undefined) {
      document.connections[0].position = structuredClone(position);
    }
    document.connections[0].future = { opaque: true };
    const expected = structuredClone(document);
    // Act: Load the document and round-trip the accepted state.
    const model = new DocumentModel(schema, document);
    if (position) {
      document.connections[0].position.future.keep.push("outside");
      assert.equal(Object.isFrozen(model.document.connections[0].position.future.keep), true);
    }
    assert.deepEqual(model.document, expected);
    const roundTrip = parseContract(serializeContract(model.document));
    // Assert: Preserve the exact placement and opaque graph payload.
    assert.deepEqual(roundTrip, expected);
    assert.deepEqual(new DocumentModel(schema, roundTrip).document, expected);
    model.transact("Unrelated metadata", (draft) => draft.set({ kind: "document" }, ["values", "edited"], true));
    assert.deepEqual(model.document.connections[0], expected.connections[0]);
    assert.equal(Object.hasOwn(model.document.connections[0], "position"), position !== undefined);
  }
});

/** Moving, reconnecting and clearing a link position preserve authored content and history. */
test("connection position editing, reconnecting and automatic reset retain content and undo exact authored states", () => {
  // Arrange: Start with an automatically placed connection and its original contents.
  const { schema, document } = editingFixture();
  schema.connections.push({ ...structuredClone(schema.connections[0]), type: "alternate" });
  const model = new DocumentModel(schema, document);
  const initial = model.document;
  const supplied = { x: 25.5, y: -3, future: { keep: true } };
  // Act: Move the link using a caller-owned point.
  model.transact("Move link", (draft) => draft.set(target, ["position"], supplied));
  supplied.x = 999;
  // Assert: Preserve the detached point and its opaque fields.
  assert.deepEqual(model.document.connections[0].position, { x: 25.5, y: -3, future: { keep: true } });
  const positioned = model.document;
  // Act: Reconnect and edit one coordinate in the same transaction.
  model.transact("Reconnect", (draft) => {
    draft.setEndpoints("edge", { nodeId: "b", portId: "out" }, { nodeId: "a", portId: "in" });
    draft.changeType(target, "alternate");
    draft.set(target, ["position", "y"], 10.25);
  });
  // Assert: Keep the remaining coordinates and attached blocks.
  assert.deepEqual(model.document.connections[0].position, { x: 25.5, y: 10.25, future: { keep: true } });
  assert.deepEqual(model.document.connections[0].blocks, initial.connections[0].blocks);
  model.undo();
  assert.equal(model.document, positioned);
  // Act: Store explicit automatic placement before removing the position property.
  model.transact("Explicit automatic placement", (draft) => draft.set(target, ["position"], null));
  assert.equal(model.document.connections[0].position, null);
  model.transact("Reset automatic placement", (draft) => draft.unset(target, ["position"]));
  // Assert: Removing the property restores the original serialized shape; undo retains each step.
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

/** Connection defaults apply only to new links that omit their position. */
test("connection creation keeps omission absent and lets explicit positions override detached schema defaults", () => {
  // Arrange: Start with a connection type that has no position default.
  const { schema, document } = editingFixture();
  const automatic = new DocumentModel(schema, document);
  let omitted;
  // Act: Create a link without supplying a position.
  automatic.transact("Create automatic link", (draft) => {
    omitted = draft.createConnection("link", source, destination);
  });
  // Assert: The created link leaves the property absent.
  assert.equal(
    Object.hasOwn(
      automatic.document.connections.find((connection) => connection.id === omitted),
      "position",
    ),
    false,
  );

  schema.connections[0].fields.push({
    id: "position",
    label: "Position",
    binding: ["position"],
    control: "json",
    value: { type: "any" },
    defaultValue: { x: 20, y: 40, extra: ["retained"] },
  });
  const model = new DocumentModel(schema, document);
  const explicit = { x: 8, y: 9, extra: ["explicit"] };
  let defaultId, nullId, explicitId;
  // Act: With a schema default, create omitted, null and explicitly placed links.
  model.transact("Create positioned links", (draft) => {
    defaultId = draft.createConnection("link", source, destination);
    nullId = draft.createConnection("link", source, destination, { position: null });
    explicitId = draft.createConnection("link", source, destination, { position: explicit });
  });
  explicit.extra.push("outside");
  const connection = (id) => model.document.connections.find((item) => item.id === id);
  // Assert: Only omission uses the default. Prior authored links stay untouched.
  assert.deepEqual(connection(defaultId).position, { x: 20, y: 40, extra: ["retained"] });
  assert.equal(connection(nullId).position, null);
  assert.deepEqual(connection(explicitId).position, { x: 8, y: 9, extra: ["explicit"] });
  assert.equal(Object.hasOwn(model.document.connections[0], "position"), false, "loading does not apply the new default");
});

/** Position validation guards every model trust boundary before publication. */
test("malformed connection positions reject load, direct edits, proposals and policy output atomically", () => {
  for (const position of [
    true,
    0,
    "manual",
    [],
    {},
    { x: 1 },
    { x: "1", y: 2 },
    { x: 1, y: null },
    { x: NaN, y: 2 },
    { x: 1, y: Infinity },
    undefined,
  ]) {
    // Arrange: Put a malformed position in a candidate document.
    const { schema, document } = editingFixture();
    const invalid = structuredClone(document);
    invalid.connections[0].position = position;
    // Act and assert: Loading the candidate rejects it.
    assert.throws(() => new DocumentModel(schema, invalid), TypeError);

    const model = new DocumentModel(schema, document);
    const before = model.snapshot;
    // Act and assert: Direct edits and proposals reject without changing history.
    if (position !== undefined) {
      assert.throws(() => model.transact("Malformed position", (draft) => draft.set(target, ["position"], position)), TypeError);
    }
    assert.throws(() => model.propose("Malformed proposal", invalid), TypeError);
    assert.equal(model.snapshot, before);
    assert.equal(model.canUndo, false);

    const policyModel = new DocumentModel(schema, document, {
      policy: {
        evaluate(proposal) {
          proposal.proposed.connections[0].position = position;
          return { kind: "accept", document: proposal.proposed };
        },
      },
    });
    const policyBefore = policyModel.snapshot;
    // Act and assert: Invalid policy output also leaves the model unchanged.
    assert.throws(
      () => policyModel.transact("Policy edit", (draft) => draft.set({ kind: "document" }, ["values", "edit"], true)),
      TypeError,
    );
    assert.equal(policyModel.snapshot, policyBefore);
    assert.equal(policyModel.canUndo, false);
  }
  const { document } = editingFixture();
  document.connections[0].position = { futureCoordinates: "opaque JSON" };
  assert.deepEqual(
    parseContract(serializeContract(document)),
    document,
    "envelope helpers remain raw JSON helpers rather than typed model validation",
  );
});

/** Model position validation rejects getters without evaluating them. */
test("position accessors are rejected at JSON trust boundaries without running them", () => {
  // Arrange: Build an authored point with a getter and track calls to it.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const before = model.snapshot;
  let calls = 0;
  const point = { y: 2 };
  Object.defineProperty(point, "x", {
    enumerable: true,
    get() {
      calls++;
      return 1;
    },
  });
  const invalid = structuredClone(document);
  invalid.connections[0].position = point;
  // Act and assert: Reject the point at load, proposal and edit boundaries.
  assert.throws(() => new DocumentModel(schema, invalid), TypeError);
  assert.throws(() => model.propose("Accessor position", invalid), TypeError);
  assert.throws(() => model.transact("Accessor point", (draft) => draft.set(target, ["position"], point)), TypeError);
  // Assert: The getter did not run and the snapshot is still current.
  assert.equal(calls, 0);
  assert.equal(model.snapshot, before);
});

/** Position policy rejection and adjustment are reflected in undo and redo. */
test("policy can reject or transform a link move while position history stays isolated", () => {
  // Arrange: Configure policy to reject one move and adjust another.
  const { schema, document } = editingFixture();
  let returned;
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        if (proposal.label === "Blocked move") {
          return { kind: "reject", diagnostics: [] };
        }
        proposal.proposed.connections[0].position.x = Math.round(proposal.proposed.connections[0].position.x);
        returned = proposal.proposed;
        return { kind: "accept", document: returned };
      },
    },
  });
  const initial = model.document;
  // Act and assert: Reject the blocked move without publishing history.
  assert.equal(model.transact("Blocked move", (draft) => draft.set(target, ["position"], { x: 1, y: 2 })).kind, "rejected");
  assert.equal(model.document, initial);
  assert.equal(model.canUndo, false);
  // Act: Send a position that policy adjusts before acceptance.
  model.transact("Adjusted move", (draft) => draft.set(target, ["position"], { x: 3.75, y: 8, extra: { keep: true } }));
  returned.connections[0].position.extra.keep = false;
  // Assert: History stores the adjusted position, detached from policy-owned data.
  assert.deepEqual(model.document.connections[0].position, { x: 4, y: 8, extra: { keep: true } });
  model.undo();
  assert.equal(model.document, initial);
  model.redo();
  assert.deepEqual(model.document.connections[0].position, { x: 4, y: 8, extra: { keep: true } });
});

/** Pasting a subgraph offsets authored link coordinates while retaining opaque fields. */
test("subgraph copying offsets authored link positions and preserves opaque coordinate members", () => {
  for (const position of [undefined, null, { x: 12.5, y: -8.25, relativeTo: "a", future: { keep: [1, null] } }]) {
    // Arrange: Copy a subgraph for each supported link placement form.
    const { schema, document } = editingFixture();
    if (position !== undefined) {
      document.connections[0].position = structuredClone(position);
    }
    const model = new DocumentModel(schema, document);
    const initial = model.document;
    const clipboard = model.copy(selection);
    const originalClipboard = structuredClone(clipboard);
    // Act: Paste with a nonzero offset.
    model.transact("Paste subgraph", (draft) => draft.paste(clipboard, { offset: { x: 100, y: -20 } }));
    const pasted = model.document.connections.find((connection) => connection.id !== "edge");
    // Assert: Offset explicit coordinates and preserve omission, null and opaque point values.
    if (position) {
      assert.deepEqual(pasted.position, { ...position, x: 112.5, y: -28.25 });
      assert.notEqual(
        pasted.source.nodeId,
        position.relativeTo,
        "declared endpoints remap while opaque point members stay exact",
      );
      clipboard.connections[0].position.future.keep.push("outside");
      assert.deepEqual(pasted.position.future.keep, [1, null]);
    } else {
      assert.equal(Object.hasOwn(pasted, "position"), position !== undefined);
      if (position === null) {
        assert.equal(pasted.position, null);
      }
    }
    assert.deepEqual(model.document.nodes.find((node) => node.id === pasted.source.nodeId).position, { x: 110, y: 0 });
    assert.deepEqual(model.document.connections[0], initial.connections[0]);
    const copied = model.document;
    model.undo();
    assert.equal(model.document, initial);
    model.redo();
    assert.equal(model.document, copied);
    assert.deepEqual(originalClipboard, model.copy(selection), "copying the originals remains detached from paste offsets");
  }
});
