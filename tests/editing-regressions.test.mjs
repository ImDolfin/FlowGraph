import assert from "node:assert/strict";
import test from "node:test";
import { canCreateConnection, DocumentModel, parseContract, serializeContract } from "@flowgraph/editor";
import { authoredIds, editingFixture } from "./helpers/regression-fixtures.mjs";

const nodeTarget = (id) => ({ kind: "node", id });

/** Unknown connection types can survive an external candidate as opaque authored data. */
test("externally proposed unknown connection types remain opaque authored content", () => {
  // Arrange: Build an external candidate with an unsupported route type.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const candidate = structuredClone(document);
  const opaque = {
    id: "future-edge",
    type: "future",
    source: { nodeId: "a", portId: "future-output", retained: true },
    target: { nodeId: "b", portId: "future-input" },
    values: { unknown: [null, { keep: true }] },
    blocks: {},
  };
  candidate.connections.push(opaque);
  // Act and assert: Accept the candidate and preserve the unknown connection exactly.
  assert.equal(model.propose("Import opaque route", candidate).kind, "accepted");
  assert.deepEqual(model.document.connections.at(-1), opaque);
  // Act and assert: Undo returns to the original document.
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
});

/** Loading and editing generic metadata retain unsupported authored graph content. */
test("loading and editing preserve unsupported authored content without applying fallback defaults", () => {
  // Arrange: Add unknown nodes, blocks and opaque reserved members to the fixture.
  const { schema, document } = editingFixture();
  document.nodes[0].type = "unavailable";
  document.nodes[0].blocks.unknown = [
    {
      id: "unknown-block",
      type: "external-block",
      values: { hidden: [null, { keep: true }] },
      foreignBlock: { retain: "yes" },
    },
  ];
  document.nodes[0].foreignNode = JSON.parse('{"__proto__":{"kept":true},"constructor":"literal"}');
  document.foreignEnvelope = { retained: [false, 4] };
  document.connections[0].foreignConnection = { note: "keep" };
  const initial = structuredClone(document);
  // Act and assert: Loading preserves the authored shape without adding fallback values.
  const model = new DocumentModel(schema, document);
  assert.deepEqual(model.snapshot.document, initial);

  // Act: Edit only document metadata.
  model.transact("Edit metadata", (draft) => {
    draft.set({ kind: "document" }, ["values", "metadata"], { owner: "local" });
  });
  initial.values.metadata = { owner: "local" };
  // Assert: The codec still preserves unsupported payloads and omission.
  assert.deepEqual(parseContract(serializeContract(model.snapshot.document)), initial);
  assert.equal(model.snapshot.document.nodes[0].values.settings, undefined);
  assert.equal(Object.hasOwn(model.snapshot.document.nodes[0].foreignNode, "__proto__"), true);
});

/** Exact edits distinguish casing, literal dotted keys, list indices and reserved members. */
test("exact field paths keep case, literal dots, array indexes and reserved keys separate", () => {
  // Arrange: Give the node independently authored keys that resemble other paths.
  const { schema, document } = editingFixture();
  document.nodes[0].values = JSON.parse(
    '{"Title":"upper","title":"lower","a.b":"dot","a":{"b":"nested"},"items":[{"keep":1}],"__proto__":{"old":true}}',
  );
  const model = new DocumentModel(schema, document);
  // Act: Edit exact paths in one transaction.
  model.transact("Exact paths", (draft) => {
    draft.set(nodeTarget("a"), ["values", "title"], "updated");
    draft.set(nodeTarget("a"), ["values", "a.b"], "literal");
    draft.set(nodeTarget("a"), ["values", "items", 0, "next"], null);
    draft.set(nodeTarget("a"), ["values", "__proto__", "new"], "data");
    draft.set(nodeTarget("a"), ["values", "constructor"], { prototype: "data" });
  });
  const values = model.snapshot.document.nodes[0].values;
  // Assert: Only the addressed values change and the prototype remains untouched.
  assert.equal(values.Title, "upper");
  assert.equal(values.title, "updated");
  assert.equal(values["a.b"], "literal");
  assert.deepEqual(values.a, { b: "nested" });
  assert.deepEqual(values.items, [{ keep: 1, next: null }]);
  assert.deepEqual(values.__proto__, { old: true, new: "data" });
  assert.deepEqual(values.constructor, { prototype: "data" });
  assert.equal(Object.prototype.new, undefined);
});

/** Array edits cannot shift a read-only binding to another item. */
test("array removals cannot shift read-only field paths", () => {
  // Arrange: Declare read-only bindings into nested arrays and keep the original snapshot.
  const { schema, document } = editingFixture();
  schema.nodes[0].fields.push(
    ...[
      ["locked-item", ["values", "items", 1]],
      ["locked-child", ["values", "groups", 1, "items", 1, "name"]],
    ].map(([id, binding]) => ({ id, label: id, binding, control: "text", value: { type: "string" }, readOnly: true })),
  );
  document.nodes[0].values = {
    items: ["first", "locked", "other"],
    groups: [{ items: [] }, { items: [{ name: "first" }, { name: "locked" }, { name: "other" }] }],
  };
  const model = new DocumentModel(schema, document);
  const target = nodeTarget("a");
  const before = model.snapshot;
  // Act and assert: Reject removals that would shift a read-only path.
  for (const path of [
    ["values", "items", 0],
    ["values", "groups", 0],
    ["values", "groups", 1, "items", 0],
  ]) {
    assert.throws(
      () =>
        model.transact("Remove a preceding item", (draft) => {
          draft.set(target, ["label"], "Unpublished");
          draft.unset(target, path);
        }),
      { code: "read-only-field" },
    );
    assert.strictEqual(model.snapshot, before);
    assert.equal(model.canUndo, false);
  }

  // Act and assert: Allow removals that leave the protected index unchanged.
  assert.equal(
    model.transact("Remove following items", (draft) => {
      draft.unset(target, ["values", "items", 2]);
      draft.unset(target, ["values", "groups", 1, "items", 2]);
      draft.unset(target, ["values", "groups", 0, "items", 0]);
    }).kind,
    "accepted",
  );
  const after = model.document;
  // Assert: The accepted array edit retains protected values and supports undo and redo.
  assert.deepEqual(after.nodes[0].values, {
    items: ["first", "locked"],
    groups: [{ items: [] }, { items: [{ name: "first" }, { name: "locked" }] }],
  });
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
  assert.equal(model.redo(), true);
  assert.deepEqual(model.document, after);
});

/** Creation and reset apply detached defaults while retaining unrelated authored values. */
test("creation and reset clone declared defaults while preserving null and hidden authored siblings", () => {
  // Arrange: Use defaults that include a nested object, explicit null and hidden fields.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  // Act: Create two instances, edit one and reset just its declared fields.
  model.transact("Create", (draft) => {
    draft.createNode("station", { id: "first" });
    draft.createNode("station", { id: "second" });
  });
  model.transact("Change nested default", (draft) => {
    draft.set(nodeTarget("first"), ["values", "settings", "choices", 0], "changed");
    draft.set(nodeTarget("first"), ["values", "unknown"], { hidden: [7] });
    draft.set(nodeTarget("first"), ["values", "nullable"], "changed");
    draft.set(nodeTarget("first"), ["values", "absent"], "remove on reset");
  });
  model.transact("Reset", (draft) => {
    draft.resetField(nodeTarget("first"), "settings");
    draft.resetField(nodeTarget("first"), "nullable");
    draft.resetField(nodeTarget("first"), "absent");
  });
  const first = model.snapshot.document.nodes.find((node) => node.id === "first");
  const second = model.snapshot.document.nodes.find((node) => node.id === "second");
  // Assert: The instances retain independent defaults and preserve opaque or hidden siblings.
  assert.deepEqual(first.values.settings, { choices: ["first"] });
  assert.deepEqual(second.values.settings, { choices: ["first"] });
  assert.equal(first.values.nullable, null);
  assert.equal(Object.hasOwn(first.values, "absent"), false);
  assert.deepEqual(first.values.hidden, ["retained"]);
  assert.deepEqual(first.values.unknown, { hidden: [7] });
  assert.deepEqual(schema.nodes[0].fields[0].defaultValue, { choices: ["first"] });
});

/** Copying a subgraph remaps only authored graph identities and internal endpoints. */
test("clipboard remaps only authored identities and internal endpoints while preserving opaque content", () => {
  // Arrange: Include an opaque block and a route to a node outside the selection.
  const { schema, document } = editingFixture();
  document.nodes[0].blocks.unknown = [
    {
      id: "hidden-block",
      type: "unavailable",
      values: { reference: "a", hidden: { keep: true } },
    },
  ];
  document.nodes.push({ id: "external", type: "unknown", position: null, values: { raw: true }, blocks: {} });
  document.connections[0].foreign = { retained: ["a", "edge"] };
  document.connections.push({
    id: "crossing",
    type: "link",
    source: { nodeId: "b", portId: "out" },
    target: { nodeId: "external", portId: "missing" },
    values: {},
    blocks: {},
  });
  const model = new DocumentModel(schema, document);
  // Act: Copy the internal subgraph and paste with an offset.
  const clipboard = model.copy({ targets: [nodeTarget("a"), nodeTarget("b")] });
  model.transact("Paste", (draft) => draft.paste(clipboard, { offset: { x: 30, y: 40 } }));
  const result = model.snapshot.document;
  // Assert: Paste only internal links and remap authored IDs while preserving opaque references.
  assert.equal(result.nodes.length, 5);
  assert.equal(result.connections.length, 3);
  const originalIds = new Set(authoredIds(document));
  const pastedNodes = result.nodes.filter((node) => !originalIds.has(node.id));
  const pastedEdge = result.connections.find((edge) => !originalIds.has(edge.id));
  assert.equal(pastedNodes.length, 2);
  assert.equal(new Set(authoredIds(result)).size, authoredIds(result).length);
  assert.equal(
    pastedNodes.some((node) => node.id === pastedEdge.source.nodeId),
    true,
  );
  assert.equal(
    pastedNodes.some((node) => node.id === pastedEdge.target.nodeId),
    true,
  );
  const pastedSource = pastedNodes.find((node) => node.id === pastedEdge.source.nodeId);
  assert.deepEqual(pastedSource.position, { x: 40, y: 60 });
  assert.deepEqual(pastedSource.blocks.unknown[0].values, { reference: "a", hidden: { keep: true } });
  assert.notEqual(pastedSource.blocks.unknown[0].id, "hidden-block");
  assert.notEqual(pastedEdge.blocks.effects[0].id, "edge-note");
  assert.deepEqual(pastedEdge.foreign, { retained: ["a", "edge"] });
  // Act and assert: Undo removes the copy and redo restores the accepted result.
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, document);
  assert.equal(model.redo(), true);
  assert.deepEqual(model.snapshot.document, result);
});

/** Copied routes retain unknown endpoint content but cannot bypass current creation rules. */
test("loaded and pasted subgraphs preserve routes with unknown endpoint rules", () => {
  // Arrange: Use a loaded route with an unsupported endpoint node.
  const { schema, document } = editingFixture();
  document.nodes[0].type = "unknown-station";
  document.nodes[0].values = { opaque: { untouched: [null] } };
  const model = new DocumentModel(schema, document);
  const candidate = structuredClone(document);
  candidate.connections[0].source.extension = { retained: true };
  // Act and assert: Accept opaque endpoint metadata and paste the authored subgraph.
  assert.equal(model.propose("Edit opaque endpoint metadata", candidate).kind, "accepted");
  const clipboard = model.copy({ targets: [nodeTarget("a"), nodeTarget("b")] });
  assert.equal(model.transact("Paste unknown", (draft) => draft.paste(clipboard)).kind, "accepted");
  const pasted = model.document.connections.at(-1);
  const pastedSource = model.document.nodes.find((node) => node.id === pasted.source.nodeId);
  // Assert: The pasted endpoint retains its unsupported type, values and metadata.
  assert.equal(pastedSource.type, "unknown-station");
  assert.deepEqual(pastedSource.values, document.nodes[0].values);
  assert.deepEqual(pasted.source.extension, candidate.connections[0].source.extension);
  // Act and assert: A newly authored route still requires effective endpoint rules.
  assert.throws(
    () =>
      model.transact("Redirect pasted route", (draft) => {
        draft.setEndpoints(pasted.id, { ...pasted.source, portId: "missing" }, pasted.target);
      }),
    { code: "unknown-definition" },
  );
});

/** Creating or redirecting a route requires applicable rules at both endpoints. */
test("new and redirected routes require effective rules at both endpoints", () => {
  // Arrange: Use an unknown node alongside an incompatible source port.
  const { schema, document } = editingFixture();
  document.nodes[1].type = "unknown-station";
  const model = new DocumentModel(schema, document);
  const source = { nodeId: "a", portId: "in" };
  const target = { nodeId: "b", portId: "ghost" };
  const before = model.snapshot;

  // Act and assert: Reject the preview, creation and redirect without changing the state.
  assert.equal(canCreateConnection(schema, document, "link", source, target), false);
  assert.throws(
    () =>
      model.transact("Add invalid route", (draft) => {
        draft.createConnection("link", source, target);
      }),
    { code: "unknown-definition" },
  );
  assert.throws(
    () =>
      model.transact("Redirect invalid route", (draft) => {
        draft.setEndpoints("edge", source, target);
      }),
    { code: "unknown-definition" },
  );
  assert.strictEqual(model.snapshot, before);
  assert.equal(model.canUndo, false);
});

/** Policy can supply effective endpoint rules before a new route is validated. */
test("policy can provide endpoint rules before a new route is checked", () => {
  // Arrange: Configure policy to expose an input on an otherwise unknown node.
  const { schema, document } = editingFixture();
  document.nodes[1].type = "unknown-station";
  const source = { nodeId: "a", portId: "out" };
  const target = { nodeId: "b", portId: "in" };
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        return {
          kind: "accept",
          document: proposal.proposed,
          schema: {
            ...proposal.schema,
            instanceRules: { documentId: document.id, nodes: { b: schema.nodes[0].rules } },
          },
        };
      },
    },
  });
  // Act and assert: The preview has no rule, but the committed edit can use policy's rule.
  assert.equal(canCreateConnection(schema, document, "link", source, target), false);
  assert.equal(
    model.transact("Add route with supplied rules", (draft) => {
      draft.createConnection("link", source, target);
    }).kind,
    "accepted",
  );
  // Assert: The route points to the supplied input and undo restores the original schema.
  assert.deepEqual(model.document.connections.at(-1).target, target);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
  assert.deepEqual(model.schema, schema);
});

/** Pasting a block and redirecting its original connection preserve authored data and link identity. */
test("block clipboard and endpoint changes retain authored data and stable connection identity", () => {
  // Arrange: Copy an authored connection effect.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const clipboard = model.copy({ targets: [{ kind: "block", id: "edge-note" }] });
  // Act: Paste that effect as a node block.
  model.transact("Copy effect into node", (draft) => {
    draft.paste(clipboard, { owner: nodeTarget("a"), slot: "notes" });
  });
  const pasted = model.snapshot.document.nodes[0].blocks.notes[0];
  // Assert: The new block has a new ID and the original values.
  assert.notEqual(pasted.id, "edge-note");
  assert.deepEqual(pasted.values, { message: "Audit" });
  // Act: Redirect the original connection.
  model.transact("Redirect", (draft) => {
    draft.setEndpoints("edge", { nodeId: "b", portId: "out" }, { nodeId: "a", portId: "in" });
  });
  const edge = model.snapshot.document.connections[0];
  // Assert: Connection identity and attached content survive the edit and undo.
  assert.equal(edge.id, "edge");
  assert.deepEqual(edge.source, { nodeId: "b", portId: "out" });
  assert.deepEqual(edge.target, { nodeId: "a", portId: "in" });
  assert.deepEqual(edge.values, document.connections[0].values);
  assert.deepEqual(edge.blocks, document.connections[0].blocks);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document.connections, document.connections);
});

/** Block ordering is determined by the authored slot order, independently of field values. */
test("block order uses authored slot array positions independently of application phase values", () => {
  // Arrange: Load two blocks with application phase values.
  const { schema, document } = editingFixture();
  document.nodes[0].blocks.notes = [
    { id: "early", type: "note", values: { applicationPhase: 100 } },
    { id: "late", type: "note", values: { applicationPhase: 0 } },
  ];
  const model = new DocumentModel(schema, document);
  // Act: Move the first block after the second.
  model.transact("Move block", (draft) => draft.moveBlock("early", 1));
  // Assert: Only authored order changes, and undo restores the original slot.
  assert.deepEqual(
    model.snapshot.document.nodes[0].blocks.notes.map((block) => block.id),
    ["late", "early"],
  );
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document.nodes[0].blocks.notes, document.nodes[0].blocks.notes);
});

/** Deleting a node removes dependent selections and undo restores the authored graph. */
test("deletion clears dependent selections and undo restores positions, components and selection", () => {
  // Arrange: Select a node together with a dependent connection and block.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const selection = {
    targets: [nodeTarget("a"), { kind: "connection", id: "edge" }, { kind: "block", id: "edge-note" }],
    primary: nodeTarget("a"),
  };
  model.select(selection);
  // Act: Remove the selected node.
  model.transact("Remove node", (draft) => draft.remove(nodeTarget("a")));
  // Assert: The dependent route and selections are cleared.
  assert.deepEqual(
    model.snapshot.document.nodes.map((node) => node.id),
    ["b"],
  );
  assert.deepEqual(model.snapshot.document.connections, []);
  assert.deepEqual(model.snapshot.selection.targets, []);
  // Act and assert: Undo restores the document and selection as immutable snapshots.
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, document);
  assert.deepEqual(model.snapshot.selection, selection);
  const immutable = model.snapshot;
  assert.throws(() => {
    immutable.document.nodes[0].position.x = 900;
  }, TypeError);
  assert.throws(() => {
    immutable.selection.targets.length = 0;
  }, TypeError);
  assert.deepEqual(model.snapshot.document, document);
  assert.deepEqual(model.snapshot.selection, selection);
});

/** Policy route effects and schema updates publish and undo as one transaction. */
test("adapter route effects and effective schema changes share one undoable edit", () => {
  // Arrange: Set up policy that changes effective rules and removes a route.
  const { schema, document } = editingFixture();
  let calls = 0;
  let retainedProposal;
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        calls++;
        retainedProposal = proposal;
        const nextDocument = structuredClone(proposal.proposed);
        nextDocument.connections = [];
        const nextSchema = structuredClone(proposal.schema);
        nextSchema.instanceRules = {
          documentId: document.id,
          nodes: { a: { ports: [], blockSlots: [] } },
        };
        return {
          kind: "accept",
          document: nextDocument,
          schema: nextSchema,
          selection: { targets: [nodeTarget("b")], primary: nodeTarget("b") },
        };
      },
    },
  });
  // Act: Edit the field that triggers the policy changes.
  model.transact("Application field", (draft) => draft.set(nodeTarget("a"), ["values", "mode"], "closed"));
  // Assert: One policy decision produces a detached document and schema.
  assert.equal(calls, 1);
  const accepted = model.snapshot;
  retainedProposal.before.nodes[0].values.leaked = true;
  retainedProposal.proposed.nodes[0].values.leaked = true;
  assert.equal(model.snapshot.document.nodes[0].values.leaked, undefined);
  assert.equal(model.snapshot.document.connections.length, 0);
  assert.deepEqual(model.snapshot.schema.instanceRules.nodes.a.ports, []);
  // Act and assert: History restores both parts without reevaluating policy.
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, document);
  assert.deepEqual(model.snapshot.schema, schema);
  assert.equal(model.redo(), true);
  assert.deepEqual(model.snapshot.document, accepted.document);
  assert.deepEqual(model.snapshot.schema, accepted.schema);
  assert.deepEqual(model.snapshot.selection, accepted.selection);
  assert.equal(calls, 1);
});

/** Policy rejection and nested edits cannot publish partial state or create history. */
test("rejected policy and nested transactions leave authored state and history untouched", () => {
  // Arrange: Use a rejecting policy with a structured diagnostic.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        proposal.before.values.mutated = true;
        proposal.proposed.values.mutated = true;
        return { kind: "reject", diagnostics: [{ severity: "error", code: "blocked", message: "Blocked" }] };
      },
    },
  });
  // Act: Submit an edit that the policy rejects.
  const rejected = model.transact("Reject", (draft) => draft.set(nodeTarget("a"), ["label"], "Changed"));
  // Assert: Expose the diagnostic and keep the authored state and history intact.
  assert.equal(rejected.kind, "rejected");
  assert.equal(rejected.diagnostics[0].code, "blocked");
  assert.deepEqual(model.snapshot.document, document);
  assert.equal(model.canUndo, false);
  // Act and assert: A nested transaction also fails without publishing the outer edit.
  assert.throws(() =>
    model.transact("Outer", (draft) => {
      draft.set(nodeTarget("a"), ["label"], "Changed");
      model.transact("Inner", () => {});
    }),
  );
  assert.deepEqual(model.snapshot.document, document);
  assert.equal(model.canUndo, false);
});

/** A no-op after undo keeps redo available until a new edit creates a branch. */
test("a no-op after undo retains redo and real edits create a new branch", () => {
  // Arrange: Create an undoable edit and return to the original document.
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  model.transact("First", (draft) => draft.set(nodeTarget("a"), ["label"], "First"));
  const firstChange = model.snapshot.changeId;
  assert.equal(model.undo(), true);
  assert.notEqual(model.snapshot.changeId, firstChange);
  const beforeNoop = model.snapshot.changeId;
  // Act: Run a no-op transaction from the undone state.
  const noOp = model.transact("No change", () => {});
  // Assert: The change ID and redo branch remain available.
  assert.equal(noOp.kind, "unchanged");
  assert.equal(model.snapshot.changeId, beforeNoop);
  assert.equal(model.canRedo, true);
  // Act: Commit a real edit from the same state.
  model.transact("Branch", (draft) => draft.set(nodeTarget("b"), ["label"], "Branch"));
  // Assert: The new branch retires the previous redo history.
  assert.equal(model.canRedo, false);
  assert.equal(model.redo(), false);
  assert.equal(model.snapshot.document.nodes[0].label, undefined);
});
