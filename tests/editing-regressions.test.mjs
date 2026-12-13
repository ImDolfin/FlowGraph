import assert from "node:assert/strict";
import test from "node:test";
import { canCreateConnection, DocumentModel, parseContract, serializeContract } from "../dist/index.js";
import { authoredIds, editingFixture } from "./helpers/regression-fixtures.mjs";

const nodeTarget = id => ({ kind: "node", id });

test("externally proposed unknown connection types remain opaque authored content", () => {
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
  assert.equal(model.propose("Import opaque route", candidate).kind, "accepted");
  assert.deepEqual(model.document.connections.at(-1), opaque);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
});

test("loading and editing preserve unsupported authored content without applying fallback defaults", () => {
  const { schema, document } = editingFixture();
  document.nodes[0].type = "unavailable";
  document.nodes[0].blocks.unknown = [{
    id: "unknown-block", type: "external-block", values: { hidden: [null, { keep: true }] },
    foreignBlock: { retain: "yes" }
  }];
  document.nodes[0].foreignNode = JSON.parse('{"__proto__":{"kept":true},"constructor":"literal"}');
  document.foreignEnvelope = { retained: [false, 4] };
  document.connections[0].foreignConnection = { note: "keep" };
  const initial = structuredClone(document);
  const model = new DocumentModel(schema, document);
  assert.deepEqual(model.snapshot.document, initial);

  model.transact("Edit metadata", draft => {
    draft.set({ kind: "document" }, ["values", "metadata"], { owner: "local" });
  });
  initial.values.metadata = { owner: "local" };
  assert.deepEqual(parseContract(serializeContract(model.snapshot.document)), initial);
  assert.equal(model.snapshot.document.nodes[0].values.settings, undefined);
  assert.equal(Object.hasOwn(model.snapshot.document.nodes[0].foreignNode, "__proto__"), true);
});

test("exact field paths keep case, literal dots, array indexes and reserved keys separate", () => {
  const { schema, document } = editingFixture();
  document.nodes[0].values = JSON.parse('{"Title":"upper","title":"lower","a.b":"dot","a":{"b":"nested"},"items":[{"keep":1}],"__proto__":{"old":true}}');
  const model = new DocumentModel(schema, document);
  model.transact("Exact paths", draft => {
    draft.set(nodeTarget("a"), ["values", "title"], "updated");
    draft.set(nodeTarget("a"), ["values", "a.b"], "literal");
    draft.set(nodeTarget("a"), ["values", "items", 0, "next"], null);
    draft.set(nodeTarget("a"), ["values", "__proto__", "new"], "data");
    draft.set(nodeTarget("a"), ["values", "constructor"], { prototype: "data" });
  });
  const values = model.snapshot.document.nodes[0].values;
  assert.equal(values.Title, "upper");
  assert.equal(values.title, "updated");
  assert.equal(values["a.b"], "literal");
  assert.deepEqual(values.a, { b: "nested" });
  assert.deepEqual(values.items, [{ keep: 1, next: null }]);
  assert.deepEqual(values.__proto__, { old: true, new: "data" });
  assert.deepEqual(values.constructor, { prototype: "data" });
  assert.equal(Object.prototype.new, undefined);
});

test("array removals cannot shift read-only field paths", () => {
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

  assert.equal(
    model.transact("Remove following items", (draft) => {
      draft.unset(target, ["values", "items", 2]);
      draft.unset(target, ["values", "groups", 1, "items", 2]);
      draft.unset(target, ["values", "groups", 0, "items", 0]);
    }).kind,
    "accepted",
  );
  const after = model.document;
  assert.deepEqual(after.nodes[0].values, {
    items: ["first", "locked"],
    groups: [{ items: [] }, { items: [{ name: "first" }, { name: "locked" }] }],
  });
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
  assert.equal(model.redo(), true);
  assert.deepEqual(model.document, after);
});

test("creation and reset clone declared defaults while preserving null and hidden authored siblings", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  model.transact("Create", draft => {
    draft.createNode("station", { id: "first" });
    draft.createNode("station", { id: "second" });
  });
  model.transact("Change nested default", draft => {
    draft.set(nodeTarget("first"), ["values", "settings", "choices", 0], "changed");
    draft.set(nodeTarget("first"), ["values", "unknown"], { hidden: [7] });
    draft.set(nodeTarget("first"), ["values", "nullable"], "changed");
    draft.set(nodeTarget("first"), ["values", "absent"], "remove on reset");
  });
  model.transact("Reset", draft => {
    draft.resetField(nodeTarget("first"), "settings");
    draft.resetField(nodeTarget("first"), "nullable");
    draft.resetField(nodeTarget("first"), "absent");
  });
  const first = model.snapshot.document.nodes.find(node => node.id === "first");
  const second = model.snapshot.document.nodes.find(node => node.id === "second");
  assert.deepEqual(first.values.settings, { choices: ["first"] });
  assert.deepEqual(second.values.settings, { choices: ["first"] });
  assert.equal(first.values.nullable, null);
  assert.equal(Object.hasOwn(first.values, "absent"), false);
  assert.deepEqual(first.values.hidden, ["retained"]);
  assert.deepEqual(first.values.unknown, { hidden: [7] });
  assert.deepEqual(schema.nodes[0].fields[0].defaultValue, { choices: ["first"] });
});

test("clipboard remaps only authored identities and internal endpoints while preserving opaque content", () => {
  const { schema, document } = editingFixture();
  document.nodes[0].blocks.unknown = [{
    id: "hidden-block", type: "unavailable", values: { reference: "a", hidden: { keep: true } }
  }];
  document.nodes.push({ id: "external", type: "unknown", position: null, values: { raw: true }, blocks: {} });
  document.connections[0].foreign = { retained: ["a", "edge"] };
  document.connections.push({
    id: "crossing", type: "link", source: { nodeId: "b", portId: "out" },
    target: { nodeId: "external", portId: "missing" }, values: {}, blocks: {}
  });
  const model = new DocumentModel(schema, document);
  const clipboard = model.copy({ targets: [nodeTarget("a"), nodeTarget("b")] });
  model.transact("Paste", draft => draft.paste(clipboard, { offset: { x: 30, y: 40 } }));
  const result = model.snapshot.document;
  assert.equal(result.nodes.length, 5);
  assert.equal(result.connections.length, 3);
  const originalIds = new Set(authoredIds(document));
  const pastedNodes = result.nodes.filter(node => !originalIds.has(node.id));
  const pastedEdge = result.connections.find(edge => !originalIds.has(edge.id));
  assert.equal(pastedNodes.length, 2);
  assert.equal(new Set(authoredIds(result)).size, authoredIds(result).length);
  assert.equal(pastedNodes.some(node => node.id === pastedEdge.source.nodeId), true);
  assert.equal(pastedNodes.some(node => node.id === pastedEdge.target.nodeId), true);
  const pastedSource = pastedNodes.find(node => node.id === pastedEdge.source.nodeId);
  assert.deepEqual(pastedSource.position, { x: 40, y: 60 });
  assert.deepEqual(pastedSource.blocks.unknown[0].values, { reference: "a", hidden: { keep: true } });
  assert.notEqual(pastedSource.blocks.unknown[0].id, "hidden-block");
  assert.notEqual(pastedEdge.blocks.effects[0].id, "edge-note");
  assert.deepEqual(pastedEdge.foreign, { retained: ["a", "edge"] });
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, document);
  assert.equal(model.redo(), true);
  assert.deepEqual(model.snapshot.document, result);
});

test("loaded and pasted subgraphs preserve routes with unknown endpoint rules", () => {
  const { schema, document } = editingFixture();
  document.nodes[0].type = "unknown-station";
  document.nodes[0].values = { opaque: { untouched: [null] } };
  const model = new DocumentModel(schema, document);
  const candidate = structuredClone(document);
  candidate.connections[0].source.extension = { retained: true };
  assert.equal(model.propose("Edit opaque endpoint metadata", candidate).kind, "accepted");
  const clipboard = model.copy({ targets: [nodeTarget("a"), nodeTarget("b")] });
  assert.equal(model.transact("Paste unknown", (draft) => draft.paste(clipboard)).kind, "accepted");
  const pasted = model.document.connections.at(-1);
  const pastedSource = model.document.nodes.find((node) => node.id === pasted.source.nodeId);
  assert.equal(pastedSource.type, "unknown-station");
  assert.deepEqual(pastedSource.values, document.nodes[0].values);
  assert.deepEqual(pasted.source.extension, candidate.connections[0].source.extension);
  assert.throws(
    () =>
      model.transact("Redirect pasted route", (draft) => {
        draft.setEndpoints(pasted.id, { ...pasted.source, portId: "missing" }, pasted.target);
      }),
    { code: "unknown-definition" },
  );
});

test("new and redirected routes require effective rules at both endpoints", () => {
  const { schema, document } = editingFixture();
  document.nodes[1].type = "unknown-station";
  const model = new DocumentModel(schema, document);
  const source = { nodeId: "a", portId: "in" };
  const target = { nodeId: "b", portId: "ghost" };
  const before = model.snapshot;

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

test("policy can provide endpoint rules before a new route is checked", () => {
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
  assert.equal(canCreateConnection(schema, document, "link", source, target), false);
  assert.equal(
    model.transact("Add route with supplied rules", (draft) => {
      draft.createConnection("link", source, target);
    }).kind,
    "accepted",
  );
  assert.deepEqual(model.document.connections.at(-1).target, target);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
  assert.deepEqual(model.schema, schema);
});

test("block clipboard and endpoint changes retain authored data and stable connection identity", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const clipboard = model.copy({ targets: [{ kind: "block", id: "edge-note" }] });
  model.transact("Copy effect into node", draft => {
    draft.paste(clipboard, { owner: nodeTarget("a"), slot: "notes" });
  });
  const pasted = model.snapshot.document.nodes[0].blocks.notes[0];
  assert.notEqual(pasted.id, "edge-note");
  assert.deepEqual(pasted.values, { message: "Audit" });
  model.transact("Redirect", draft => {
    draft.setEndpoints("edge", { nodeId: "b", portId: "out" }, { nodeId: "a", portId: "in" });
  });
  const edge = model.snapshot.document.connections[0];
  assert.equal(edge.id, "edge");
  assert.deepEqual(edge.source, { nodeId: "b", portId: "out" });
  assert.deepEqual(edge.target, { nodeId: "a", portId: "in" });
  assert.deepEqual(edge.values, document.connections[0].values);
  assert.deepEqual(edge.blocks, document.connections[0].blocks);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document.connections, document.connections);
});

test("block order uses authored slot array positions independently of application phase values", () => {
  const { schema, document } = editingFixture();
  document.nodes[0].blocks.notes = [
    { id: "early", type: "note", values: { applicationPhase: 100 } },
    { id: "late", type: "note", values: { applicationPhase: 0 } }
  ];
  const model = new DocumentModel(schema, document);
  model.transact("Move block", draft => draft.moveBlock("early", 1));
  assert.deepEqual(model.snapshot.document.nodes[0].blocks.notes.map(block => block.id), ["late", "early"]);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document.nodes[0].blocks.notes, document.nodes[0].blocks.notes);
});

test("deletion clears dependent selections and undo restores positions, components and selection", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  const selection = {
    targets: [nodeTarget("a"), { kind: "connection", id: "edge" }, { kind: "block", id: "edge-note" }],
    primary: nodeTarget("a")
  };
  model.select(selection);
  model.transact("Remove node", draft => draft.remove(nodeTarget("a")));
  assert.deepEqual(model.snapshot.document.nodes.map(node => node.id), ["b"]);
  assert.deepEqual(model.snapshot.document.connections, []);
  assert.deepEqual(model.snapshot.selection.targets, []);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, document);
  assert.deepEqual(model.snapshot.selection, selection);
  const immutable = model.snapshot;
  assert.throws(() => { immutable.document.nodes[0].position.x = 900; }, TypeError);
  assert.throws(() => { immutable.selection.targets.length = 0; }, TypeError);
  assert.deepEqual(model.snapshot.document, document);
  assert.deepEqual(model.snapshot.selection, selection);
});

test("adapter route effects and effective schema changes share one undoable edit", () => {
  const { schema, document } = editingFixture();
  let calls = 0;
  let retainedProposal;
  const model = new DocumentModel(schema, document, { policy: {
    evaluate(proposal) {
      calls++;
      retainedProposal = proposal;
      const nextDocument = structuredClone(proposal.proposed);
      nextDocument.connections = [];
      const nextSchema = structuredClone(proposal.schema);
      nextSchema.instanceRules = {
        documentId: document.id,
        nodes: { a: { ports: [], blockSlots: [] } }
      };
      return {
        kind: "accept", document: nextDocument, schema: nextSchema,
        selection: { targets: [nodeTarget("b")], primary: nodeTarget("b") }
      };
    }
  } });
  model.transact("Application field", draft => draft.set(nodeTarget("a"), ["values", "mode"], "closed"));
  assert.equal(calls, 1);
  const accepted = model.snapshot;
  retainedProposal.before.nodes[0].values.leaked = true;
  retainedProposal.proposed.nodes[0].values.leaked = true;
  assert.equal(model.snapshot.document.nodes[0].values.leaked, undefined);
  assert.equal(model.snapshot.document.connections.length, 0);
  assert.deepEqual(model.snapshot.schema.instanceRules.nodes.a.ports, []);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, document);
  assert.deepEqual(model.snapshot.schema, schema);
  assert.equal(model.redo(), true);
  assert.deepEqual(model.snapshot.document, accepted.document);
  assert.deepEqual(model.snapshot.schema, accepted.schema);
  assert.deepEqual(model.snapshot.selection, accepted.selection);
  assert.equal(calls, 1);
});

test("rejected policy and nested transactions leave authored state and history untouched", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document, { policy: {
    evaluate(proposal) {
      proposal.before.values.mutated = true;
      proposal.proposed.values.mutated = true;
      return { kind: "reject", diagnostics: [{ severity: "error", code: "blocked", message: "Blocked" }] };
    }
  } });
  const rejected = model.transact("Reject", draft => draft.set(nodeTarget("a"), ["label"], "Changed"));
  assert.equal(rejected.kind, "rejected");
  assert.equal(rejected.diagnostics[0].code, "blocked");
  assert.deepEqual(model.snapshot.document, document);
  assert.equal(model.canUndo, false);
  assert.throws(() => model.transact("Outer", draft => {
    draft.set(nodeTarget("a"), ["label"], "Changed");
    model.transact("Inner", () => {});
  }));
  assert.deepEqual(model.snapshot.document, document);
  assert.equal(model.canUndo, false);
});

test("a no-op after undo retains redo and real edits create a new branch", () => {
  const { schema, document } = editingFixture();
  const model = new DocumentModel(schema, document);
  model.transact("First", draft => draft.set(nodeTarget("a"), ["label"], "First"));
  const firstChange = model.snapshot.changeId;
  assert.equal(model.undo(), true);
  assert.notEqual(model.snapshot.changeId, firstChange);
  const beforeNoop = model.snapshot.changeId;
  const noOp = model.transact("No change", () => {});
  assert.equal(noOp.kind, "unchanged");
  assert.equal(model.snapshot.changeId, beforeNoop);
  assert.equal(model.canRedo, true);
  model.transact("Branch", draft => draft.set(nodeTarget("b"), ["label"], "Branch"));
  assert.equal(model.canRedo, false);
  assert.equal(model.redo(), false);
  assert.equal(model.snapshot.document.nodes[0].label, undefined);
});

test("models own separate state and empty input documents stay empty", () => {
  const { schema, document } = editingFixture();
  const first = new DocumentModel(schema, document);
  const second = new DocumentModel(schema, document);
  first.transact("Move", draft => draft.set(nodeTarget("a"), ["position"], { x: 123, y: 456 }));
  assert.deepEqual(second.snapshot.document, document);
  assert.equal(second.canUndo, false);
  const empty = { ...document, nodes: [], connections: [] };
  assert.deepEqual(new DocumentModel(schema, empty).snapshot.document, empty);
});
