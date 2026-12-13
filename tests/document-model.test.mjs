import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { DocumentModel } from "@flowgraph/editor";
import { schema, document } from "./fixtures/consumer/workspace.mjs";

const node = (id) => ({ kind: "node", id });
const edge = (id) => ({ kind: "connection", id });
const block = (id) => ({ kind: "block", id });
const root = { kind: "document" };
const endpoint = (nodeId, portId) => ({ nodeId, portId });
const fresh = () => ({
  kind: "document",
  formatVersion: "1.0",
  id: "fresh",
  schemaId: schema.id,
  values: {},
  nodes: [],
  connections: [],
});

/** One model creates a defaulted graph with globally unique IDs in a single history entry. */
test("schema-driven creation is instance-owned, applies defaults and keeps all global IDs unique", () => {
  // Arrange: Open independent models from the same empty fixture.
  const a = new DocumentModel(schema, fresh());
  const b = new DocumentModel(schema, fresh());
  let first, second, note, connection;
  // Act: Create two nodes, a block and a link in one transaction.
  const outcome = a.transact("Create graph", (draft) => {
    first = draft.createNode("station", { id: "node-1", label: "First", position: { x: 20.25, y: -3 } });
    second = draft.createNode("sink");
    note = draft.createBlock(node(first), "checks", "note");
    connection = draft.createConnection("link", endpoint(first, "ok"), endpoint(second, "in"));
  });
  // Assert: Verify defaults and unique IDs while the second model stays empty.
  assert.equal(outcome.kind, "accepted");
  assert.notEqual(second, first);
  assert.equal(a.snapshot.document.nodes[0].values["Asset.Name"], "");
  assert.equal(a.snapshot.document.nodes[0].blocks.checks[0].values.message, null);
  assert.equal(new Set([first, second, note, connection]).size, 4);
  assert.deepEqual(b.snapshot.document, fresh());
  // Act and assert: Undo removes the graph and redo restores the allocated connection ID.
  assert.equal(a.undo(), true);
  assert.deepEqual(a.snapshot.document, fresh());
  assert.equal(a.redo(), true);
  assert.equal(a.snapshot.document.connections[0].id, connection);
});

/** Creation applies declared defaults without replacing explicit placement or loaded authored values. */
test("root values and omitted position defaults apply on creation without replacing explicit or existing authored data", () => {
  // Arrange: Give node, block and link definitions root values and position defaults.
  const definitions = structuredClone(schema);
  const rootValues = {
    id: "root-values",
    label: "Values",
    binding: ["values"],
    control: "json",
    value: { type: "object", properties: {} },
    defaultValue: { settings: { items: [1, null] } },
  };
  for (const definition of [definitions.nodes[0], definitions.blocks[0], definitions.connections[0]]) {
    // Place the parent after existing child defaults to verify declaration order does not suppress either.
    definition.fields.push(structuredClone(rootValues));
  }
  definitions.nodes[0].fields.push({
    id: "initial-position",
    label: "Position",
    binding: ["position"],
    control: "json",
    value: { type: "any" },
    defaultValue: { x: 100, y: 200 },
  });
  const model = new DocumentModel(definitions, fresh());
  // Act: Create a graph with omitted and explicit positions.
  model.transact("Default roots", (draft) => {
    const first = draft.createNode("station");
    draft.createNode("station", { position: null });
    draft.createNode("station", { position: { x: 3, y: 4 } });
    const destination = draft.createNode("sink");
    draft.createBlock(node(first), "checks", "note");
    draft.createConnection("link", endpoint(first, "ok"), endpoint(destination, "in"));
  });
  const created = model.snapshot.document;
  // Assert: Defaults fill omissions while explicit values win.
  assert.deepEqual(created.nodes[0].position, { x: 100, y: 200 });
  assert.equal(created.nodes[1].position, null);
  assert.deepEqual(created.nodes[2].position, { x: 3, y: 4 });
  assert.deepEqual(created.nodes[0].values.settings, { items: [1, null] });
  assert.equal(created.nodes[0].values["Asset.Name"], "");
  assert.deepEqual(created.nodes[0].blocks.checks[0].values.settings, { items: [1, null] });
  assert.equal(created.nodes[0].blocks.checks[0].values.message, null);
  assert.deepEqual(created.connections[0].values.settings, { items: [1, null] });
  assert.throws(() => created.nodes[0].values.settings.items.push("outside"), TypeError);
  assert.deepEqual(model.snapshot.document.nodes[0].values.settings.items, [1, null]);
  // Arrange: Load explicit placement and authored values under the same schema.
  const loaded = structuredClone(document);
  loaded.nodes[0].position = null;
  const existing = new DocumentModel(definitions, loaded);
  // Act: Change the existing node type.
  existing.transact("Retain authored values", (draft) => draft.changeType(node("a"), "station"));
  // Assert: The edit preserves the loaded position and values.
  assert.equal(existing.snapshot.document.nodes[0].position, null);
  assert.deepEqual(existing.snapshot.document.nodes[0].values, loaded.nodes[0].values);
});

/** Nested defaults create missing containers and preserve explicit ancestor values. */
test("nested position defaults create omitted containers and retain explicit null or scalar ancestors", () => {
  // Arrange: Declare defaults below position and configuration paths.
  const definitions = structuredClone(schema);
  definitions.nodes[0].fields.push(
    { id: "x", label: "X", binding: ["position", "x"], control: "number", value: { type: "number" }, defaultValue: 10 },
    { id: "y", label: "Y", binding: ["position", "y"], control: "number", value: { type: "number" }, defaultValue: 20 },
    {
      id: "nested",
      label: "Nested",
      binding: ["values", "config", "child"],
      control: "text",
      value: { type: "string" },
      defaultValue: "default",
    },
  );
  const model = new DocumentModel(definitions, fresh());
  // Act: Create nodes with missing and explicit placements.
  model.transact("Nested defaults", (draft) => {
    draft.createNode("station");
    draft.createNode("station", { position: null });
    draft.createNode("station", { position: { x: 3, y: 4 } });
  });
  // Assert: Only omitted containers receive their nested defaults.
  assert.deepEqual(model.snapshot.document.nodes[0].position, { x: 10, y: 20 });
  assert.equal(model.snapshot.document.nodes[1].position, null);
  assert.deepEqual(model.snapshot.document.nodes[2].position, { x: 3, y: 4 });
  // Arrange: Load both null and scalar ancestors.
  const loaded = structuredClone(document);
  loaded.nodes[0].position = null;
  loaded.nodes[0].values.config = null;
  loaded.nodes[1].values.config = 4;
  const existing = new DocumentModel(definitions, loaded);
  // Act: Edit the loaded nodes without changing those ancestors.
  existing.transact("Keep explicit ancestors", (draft) => {
    draft.changeType(node("a"), "station");
    draft.changeType(node("b"), "station");
  });
  // Assert: Null and scalar values remain authored as supplied.
  assert.equal(existing.snapshot.document.nodes[0].position, null);
  assert.equal(existing.snapshot.document.nodes[0].values.config, null);
  assert.equal(existing.snapshot.document.nodes[1].values.config, 4);
});

/** Changing connection endpoints keeps the edge identity and attached content. */
test("stable connection endpoint changes preserve edge blocks and opaque values", () => {
  // Arrange: Load a document containing an authored connection and blocks.
  const model = new DocumentModel(schema, document);
  // Act: Redirect the connection's source.
  model.transact("Rewire", (draft) => draft.setEndpoints("edge-1", endpoint("a", "retry"), endpoint("b", "in")));
  const changed = model.snapshot.document.connections[0];
  // Assert: Keep its identity, blocks and values.
  assert.equal(changed.id, "edge-1");
  assert.equal(changed.source.portId, "retry");
  assert.deepEqual(changed.blocks, document.connections[0].blocks);
  assert.deepEqual(changed.values, document.connections[0].values);
});

/** Endpoint edits preserve opaque members and reserved keys in document history. */
test("endpoint edits preserve unknown nested own members and safely merge reserved names through history", () => {
  // Arrange: Load opaque endpoint members including reserved keys.
  const loaded = structuredClone(document);
  loaded.connections[0].source = JSON.parse(
    '{"nodeId":"a","portId":"ok","future":{"raw":[1,null]},"constructor":"opaque","__proto__":{"retained":true}}',
  );
  loaded.connections[0].target = JSON.parse(
    '{"nodeId":"b","portId":"in","future":{"target":true},"__proto__":{"targetOnly":true}}',
  );
  const model = new DocumentModel(schema, loaded);
  const nextSource = JSON.parse('{"nodeId":"a","portId":"retry","__proto__":{"replacement":true}}');
  // Act: Redirect the source with a replacement for one opaque member.
  model.transact("Redirect", (draft) => draft.setEndpoints("edge-1", nextSource, endpoint("b", "in")));
  const changed = model.snapshot.document.connections[0];
  // Assert: Merge the source payload while preserving the target and object prototype.
  assert.equal(changed.source.portId, "retry");
  assert.deepEqual(changed.source.future, { raw: [1, null] });
  assert.equal(changed.source.constructor, "opaque");
  assert.equal(Object.hasOwn(changed.source, "__proto__"), true);
  assert.deepEqual(changed.source.__proto__, { replacement: true });
  assert.deepEqual(changed.target, loaded.connections[0].target);
  assert.equal({}.replacement, undefined);
  assert.equal({}.targetOnly, undefined);
  // Act and assert: Undo and redo restore the full endpoint payloads.
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, loaded);
  assert.equal(model.redo(), true);
  assert.deepEqual(model.snapshot.document.connections[0], changed);
});

/** New structural edits reject routes that violate declared port or capacity rules. */
test("new structural edits enforce declared port directions, type lists, self loops and maxima atomically", () => {
  // Arrange: Use baseline connection rules without instance overrides.
  const strict = structuredClone(schema);
  delete strict.instanceRules;
  const model = new DocumentModel(strict, document);
  // Act and assert: Reject invalid port direction, self loops and exhausted capacity.
  for (const [source, target] of [
    [endpoint("a", "in"), endpoint("b", "in")],
    [endpoint("a", "missing"), endpoint("b", "in")],
    [endpoint("a", "ok"), endpoint("a", "in")],
    [endpoint("a", "ok"), endpoint("b", "in")],
  ]) {
    assert.throws(() => model.transact("Invalid route", (draft) => draft.createConnection("link", source, target)));
    assert.deepEqual(model.snapshot.document, document);
  }
  // Arrange: Configure an explicit empty connection type list.
  const restricted = structuredClone(schema);
  restricted.instanceRules.nodes.a.ports.find((port) => port.id === "retry").connectionTypes = [];
  const other = new DocumentModel(restricted, document);
  // Act and assert: Reject redirecting an existing edge to the restricted port.
  assert.throws(() =>
    other.transact("Forbidden type", (draft) => draft.setEndpoints("edge-1", endpoint("a", "retry"), endpoint("b", "in"))),
  );
});

/** Document-scoped rules replace defaults while authoring can temporarily violate minima. */
test("effective rules are document-scoped full replacements and minima allow incomplete authoring", () => {
  // Arrange: Remove default ports and add incoming and block minima.
  const changed = structuredClone(schema);
  changed.nodes[0].rules.ports = [];
  changed.nodes[0].rules.minIncoming = 2;
  changed.nodes[0].rules.blockSlots[0].minItems = 3;
  const model = new DocumentModel(changed, document);
  // Act and assert: Use document-scoped ports for an existing route and allow an incomplete slot.
  assert.equal(
    model.transact("Effective route", (draft) => draft.setEndpoints("edge-1", endpoint("a", "retry"), endpoint("b", "in"))).kind,
    "accepted",
  );
  assert.equal(model.transact("Remove incomplete block", (draft) => draft.remove(block("note-2"))).kind, "accepted");
  // Act and assert: Allow an incomplete known node without allowing an unregistered type.
  const blank = new DocumentModel(changed, fresh());
  assert.equal(blank.transact("Incomplete node", (draft) => draft.createNode("station")).kind, "accepted");
  assert.throws(() => blank.transact("Unknown node", (draft) => draft.createNode("unregistered")));
});

/** Block attachment obeys slot compatibility and capacity while authored order can change. */
test("block slot compatibility and maximum counts apply to attachments without application ordering policy", () => {
  // Arrange: Use the catalog's full slot and preserve the existing block list.
  const strict = structuredClone(schema);
  delete strict.instanceRules;
  strict.nodes[0].rules.blockSlots[0].maxItems = 2;
  const model = new DocumentModel(strict, document);
  // Act and assert: Reject an over-capacity attachment and an undeclared slot.
  assert.throws(() => model.transact("Too many", (draft) => draft.createBlock(node("a"), "checks", "note")));
  assert.throws(() => model.transact("Unknown slot", (draft) => draft.createBlock(node("a"), "missing", "note")));
  // Act: Reorder, remove and attach within available capacity.
  model.transact("Reorder and remove", (draft) => {
    draft.moveBlock("note-1", 0);
    draft.remove(block("note-2"));
    draft.createBlock(node("a"), "checks", "note", { index: 0, id: "new-note" });
  });
  // Assert: The new list reflects the explicit authored order.
  assert.deepEqual(
    model.snapshot.document.nodes[0].blocks.checks.map((item) => item.id),
    ["new-note", "note-1"],
  );
  // Arrange: Configure an empty list of permitted block types.
  const noNotes = structuredClone(strict);
  noNotes.nodes[0].rules.blockSlots[0].allowedTypes = [];
  const forbidden = new DocumentModel(noNotes, document);
  // Act and assert: Reject the otherwise valid attachment under the new restriction.
  assert.throws(() => forbidden.transact("Forbidden block", (draft) => draft.createBlock(node("a"), "checks", "note")));
});

/** Policy can remove an incompatible route after a node type edit without replacing authored payloads. */
test("type changes preserve authored content and route policy runs before final compatibility checks", () => {
  // Arrange: Let policy remove connections after the incompatible node type change.
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        proposal.proposed.connections = [];
        return { kind: "accept", document: proposal.proposed };
      },
    },
  });
  const original = structuredClone(document.nodes[0]);
  // Act: Change the first node to the incompatible type.
  model.transact("Change type", (draft) => draft.changeType(node("a"), "sink"));
  // Assert: Retain its values and blocks while removing the route.
  assert.equal(model.snapshot.document.nodes[0].type, "sink");
  assert.deepEqual(model.snapshot.document.nodes[0].values, original.values);
  assert.deepEqual(model.snapshot.document.nodes[0].blocks, original.blocks);
  assert.equal(model.snapshot.document.connections.length, 0);
  // Act and assert: Undo restores node and connection together.
  model.undo();
  assert.deepEqual(model.snapshot.document, document);
});

/** Policy can free a port before final connection capacity validation. */
test("policy may compensate for a temporary incompatible route before publication", () => {
  // Arrange: Use an occupied source port and a policy that removes its old connection.
  const strict = structuredClone(schema);
  delete strict.instanceRules;
  const model = new DocumentModel(strict, document, {
    policy: {
      evaluate(proposal) {
        proposal.proposed.connections = proposal.proposed.connections.filter((item) => item.id !== "edge-1");
        return { kind: "accept", document: proposal.proposed };
      },
    },
  });
  // Act: Create a replacement route on the occupied source.
  model.transact("Replace occupied output", (draft) =>
    draft.createConnection("link", endpoint("a", "ok"), endpoint("b", "in"), { id: "replacement" }),
  );
  // Assert: The accepted document contains only the replacement.
  assert.equal(model.snapshot.document.connections.length, 1);
  assert.equal(model.snapshot.document.connections[0].id, "replacement");
});

/** Failed transactions expire draft access and leave later edits usable. */
test("failed callbacks, malformed state and expired draft capabilities cannot poison later transactions", () => {
  // Arrange: Retain a draft reference from a transaction that fails.
  const model = new DocumentModel(schema, document);
  let stale;
  // Act and assert: Reject a callback that writes temporary data and then throws.
  assert.throws(
    () =>
      model.transact("Fail", (draft) => {
        stale = draft;
        draft.set(root, ["values", "temporary"], true);
        throw new Error("abort");
      }),
    /abort/,
  );
  // Act and assert: Reject the expired draft and malformed transactions.
  assert.throws(() => stale.set(root, ["values", "late"], true), /expired/);
  assert.throws(() => model.transact("Manual finish", (draft) => draft.finish()), /expired/);
  assert.throws(() => model.transact("Malformed", (draft) => draft.unset(node("a"), ["position"])));
  // Act and assert: A valid later edit succeeds without publishing temporary data.
  assert.equal(model.transact("Recovered", (draft) => draft.set(root, ["values", "ok"], true)).kind, "accepted");
  assert.equal(model.snapshot.document.values.ok, true);
  assert.equal(model.snapshot.document.values.temporary, undefined);
});

/** Rejected identity, read-only and path changes preserve the original document. */
test("identity collisions, readonly fields and invalid exact path traversals roll back", () => {
  // Arrange: Use a read-only field and an identity allocator that returns a collision.
  const changed = structuredClone(schema);
  changed.nodes[0].fields[0].readOnly = true;
  const model = new DocumentModel(changed, document, { idFactory: () => "a" });
  // Act and assert: Attempt edits that violate identity, writability or path rules.
  for (const action of [
    (draft) => draft.createNode("station"),
    (draft) => draft.set(node("a"), ["id"], "new"),
    (draft) => draft.set(node("a"), ["values", "Asset.Name"], "new"),
    (draft) => draft.set(node("a"), ["values", "retained", "extra", 9], "sparse"),
    (draft) => draft.set(node("a"), ["values", "retained", "extra", "0"], "wrong key kind"),
  ]) {
    assert.throws(() => model.transact("Invalid", action));
  }
  // Assert: No invalid edit changes the authored document.
  assert.deepEqual(model.snapshot.document, document);
});

/** Undo respects the configured history limit and new edits replace the redo branch. */
test("history limit bounds undo and accepted edits after undo retire only the abandoned branch", () => {
  // Arrange: Limit history to two transactions.
  const model = new DocumentModel(schema, document, { historyLimit: 2 });
  // Act: Make three successive edits.
  for (const value of [1, 2, 3]) {
    model.transact("Edit", (draft) => draft.set(root, ["values", "count"], value));
  }
  // Act and assert: Undo the two retained edits and stop at the reachable state.
  assert.equal(model.undo(), true);
  assert.equal(model.undo(), true);
  assert.equal(model.undo(), false);
  assert.equal(model.snapshot.document.values.count, 1);
  // Act: Create a different edit from that state.
  model.transact("New branch", (draft) => draft.set(root, ["values", "count"], 4));
  // Assert: The abandoned branch cannot be redone.
  assert.equal(model.redo(), false);
  assert.equal(model.snapshot.changeId, "6");
});

/** Clipboard subgraphs retain invalid loaded routes when both endpoints are included. */
test("copying a subgraph retains invalid loaded content but standalone connection copying is explicit failure", () => {
  // Arrange: Load a route that references an unavailable port.
  const invalid = structuredClone(document);
  invalid.connections[0].source.portId = "unavailable-port";
  const model = new DocumentModel(schema, invalid);
  // Act and assert: Reject copying the route without its endpoint nodes.
  assert.throws(() => model.copy({ targets: [edge("edge-1")] }), /both endpoint nodes/);
  // Act: Copy and paste both endpoint nodes together.
  const clipboard = model.copy({ targets: [node("a"), node("b")] });
  model.transact("Paste preserved fragment", (draft) => draft.paste(clipboard));
  // Assert: The pasted fragment retains its opaque port and block type.
  assert.equal(model.snapshot.document.connections[1].source.portId, "unavailable-port");
  assert.equal(model.snapshot.document.nodes[2].blocks.checks[1].type, "unavailable-note");
});

/** A document candidate cannot silently rename the document or reuse an authored ID. */
test("action candidates cannot change document identity or duplicate an element identity", () => {
  // Arrange: Start with an authored document containing distinct identities.
  const model = new DocumentModel(schema, document);
  // Act and assert: Reject an unexpected document rename and a duplicate element ID.
  assert.throws(() => model.propose("Wrong document", { ...document, id: "other" }));
  const duplicate = structuredClone(document);
  duplicate.nodes[1].id = duplicate.nodes[0].id;
  assert.throws(() => model.propose("Duplicate", duplicate));
  // Assert: Both failures preserve the original document and history.
  assert.equal(model.canUndo, false);
  assert.deepEqual(model.snapshot.document, document);
});

/** Clipboard preservation does not grant permission for new attachments in the pasted fragment. */
test("clipboard preservation does not exempt subsequent attachments from slot compatibility or maxima", () => {
  for (const restriction of [{ allowedTypes: [] }, { maxItems: 2 }]) {
    // Arrange: Copy a node from a model with a restricted block slot.
    const restricted = structuredClone(schema);
    delete restricted.instanceRules;
    Object.assign(restricted.nodes[0].rules.blockSlots[0], restriction);
    const model = new DocumentModel(restricted, document);
    const clipboard = model.copy({ targets: [node("a")] });
    // Act and assert: Adding a new block during paste fails and rolls back the transaction.
    assert.throws(() =>
      model.transact("Paste and add forbidden attachment", (draft) => {
        const selection = draft.paste(clipboard);
        draft.createBlock(selection.primary, "checks", "note");
      }),
    );
    assert.deepEqual(model.snapshot.document, document);
    // Act and assert: The unchanged clipboard fragment can still be pasted.
    assert.equal(model.transact("Preserve unchanged clipboard", (draft) => draft.paste(clipboard)).kind, "accepted");
  }
});

/** An opaque standalone block requires an explicit compatible destination slot. */
test("unknown standalone blocks must satisfy the destination's explicit allowedTypes", () => {
  // Arrange: Copy a loaded unknown block with the allowed list empty.
  const restricted = structuredClone(schema);
  delete restricted.instanceRules;
  restricted.nodes[0].rules.blockSlots[0].allowedTypes = [];
  const model = new DocumentModel(restricted, document);
  const clipboard = model.copy({ targets: [block("note-1")] });
  // Act and assert: Reject the empty whitelist and missing destination slot.
  assert.throws(() =>
    model.transact("Attach unknown to empty whitelist", (draft) => draft.paste(clipboard, { owner: node("a"), slot: "checks" })),
  );
  assert.throws(() =>
    model.transact("Attach into unknown slot", (draft) => draft.paste(clipboard, { owner: node("a"), slot: "missing" })),
  );
  assert.deepEqual(model.snapshot.document, document);
  // Arrange: Create a destination that explicitly permits the opaque type.
  const allowed = structuredClone(restricted);
  allowed.nodes[0].rules.blockSlots[0].allowedTypes = ["unavailable-note"];
  const other = new DocumentModel(allowed, document);
  // Act and assert: Pasting the same block now succeeds.
  assert.equal(
    other.transact("Explicitly allowed opaque block", (draft) => draft.paste(clipboard, { owner: node("a"), slot: "checks" }))
      .kind,
    "accepted",
  );
});

/** New clipboard effects are checked separately from preserved authored content. */
test("policy structural effects on pasted content are checked against the copied baseline", () => {
  // Arrange: Configure policy to append an incompatible block to a pasted node.
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        proposal.proposed.nodes.at(-1).blocks.checks.push({ id: "policy-block", type: "sink", values: {} });
        return { kind: "accept", document: proposal.proposed };
      },
    },
  });
  const clipboard = model.copy({ targets: [node("a")] });
  // Act and assert: Reject the policy-added block without publishing the paste.
  assert.throws(() => model.transact("Paste with forbidden policy effect", (draft) => draft.paste(clipboard)));
  assert.deepEqual(model.snapshot.document, document);
  // Arrange: Configure policy to corrupt a pasted endpoint.
  const routes = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        proposal.proposed.connections.at(-1).source.portId = "missing";
        return { kind: "accept", document: proposal.proposed };
      },
    },
  });
  const graph = routes.copy({ targets: [node("a"), node("b")] });
  // Act and assert: Reject the changed route without affecting the document.
  assert.throws(() => routes.transact("Paste and corrupt route", (draft) => draft.paste(graph)));
  assert.deepEqual(routes.snapshot.document, document);
  // Arrange: Use the same fragment without policy.
  const local = new DocumentModel(schema, document);
  const localGraph = local.copy({ targets: [node("a"), node("b")] });
  // Act and assert: Reject a direct edit that introduces the same invalid endpoint.
  assert.throws(() =>
    local.transact("Paste then rewire invalid port", (draft) => {
      draft.paste(localGraph);
      const pasted = draft.snapshot.document.connections.at(-1);
      draft.setEndpoints(pasted.id, { ...pasted.source, portId: "missing" }, pasted.target);
    }),
  );
  assert.deepEqual(local.snapshot.document, document);
});

/** Rejecting an asynchronous draft callback prevents late writes and unhandled rejections. */
test("invalid async callbacks cannot publish late edits or cause an unhandled rejection", () => {
  // Arrange: Use a child process to observe asynchronous failures independently.
  const entry = new URL("../dist/index.js", import.meta.url).href;
  // Act: Attempt a delayed draft write, then perform a valid synchronous transaction.
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
    import assert from 'node:assert/strict';
    import { DocumentModel } from ${JSON.stringify(entry)};
    const schema = ${JSON.stringify(schema)};
    const document = ${JSON.stringify(document)};
    const model = new DocumentModel(schema, document);
    assert.throws(() => model.transact('async', async draft => {
      await Promise.resolve();
      draft.set({kind:'document'}, ['values','late'], true);
    }), /synchronous/);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(model.snapshot.document.values.late, undefined);
    assert.equal(model.transact('recovered', draft => draft.set({kind:'document'}, ['values','ok'], true)).kind, 'accepted');
  `,
    ],
    { encoding: "utf8", timeout: 10000 },
  );
  // Assert: The child confirms that the delayed edit never publishes and exits cleanly.
  assert.equal(child.status, 0, child.stderr || child.error?.message);
});
