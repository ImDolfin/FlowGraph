import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { DocumentModel } from "../dist/index.js";
import { schema, document } from "./fixtures/consumer/workspace.mjs";

const node = id => ({ kind: "node", id });
const edge = id => ({ kind: "connection", id });
const block = id => ({ kind: "block", id });
const root = { kind: "document" };
const endpoint = (nodeId, portId) => ({ nodeId, portId });
const fresh = () => ({ kind: "document", formatVersion: "1.0", id: "fresh", schemaId: schema.id, values: {}, nodes: [], connections: [] });

test("schema-driven creation is instance-owned, applies defaults and keeps all global IDs unique", () => {
  const a = new DocumentModel(schema, fresh());
  const b = new DocumentModel(schema, fresh());
  let first, second, note, connection;
  const outcome = a.transact("Create graph", draft => {
    first = draft.createNode("station", { id: "node-1", label: "First", position: { x: 20.25, y: -3 } });
    second = draft.createNode("sink");
    note = draft.createBlock(node(first), "checks", "note");
    connection = draft.createConnection("link", endpoint(first, "ok"), endpoint(second, "in"));
  });
  assert.equal(outcome.kind, "accepted");
  assert.notEqual(second, first);
  assert.equal(a.snapshot.document.nodes[0].values["Asset.Name"], "");
  assert.equal(a.snapshot.document.nodes[0].blocks.checks[0].values.message, null);
  assert.equal(new Set([first, second, note, connection]).size, 4);
  assert.deepEqual(b.snapshot.document, fresh());
  assert.equal(a.undo(), true);
  assert.deepEqual(a.snapshot.document, fresh());
  assert.equal(a.redo(), true);
  assert.equal(a.snapshot.document.connections[0].id, connection);
});

test("root values and omitted position defaults apply on creation without replacing explicit or existing authored data", () => {
  const definitions = structuredClone(schema);
  const rootValues = {
    id: "root-values", label: "Values", binding: ["values"], control: "json",
    value: { type: "object", properties: {} }, defaultValue: { settings: { items: [1, null] } }
  };
  for (const definition of [definitions.nodes[0], definitions.blocks[0], definitions.connections[0]]) {
    // Place the parent after existing child defaults to verify declaration order does not suppress either.
    definition.fields.push(structuredClone(rootValues));
  }
  definitions.nodes[0].fields.push({
    id: "initial-position", label: "Position", binding: ["position"], control: "json",
    value: { type: "any" }, defaultValue: { x: 100, y: 200 }
  });
  const model = new DocumentModel(definitions, fresh());
  model.transact("Default roots", draft => {
    const first = draft.createNode("station");
    draft.createNode("station", { position: null });
    draft.createNode("station", { position: { x: 3, y: 4 } });
    const destination = draft.createNode("sink");
    draft.createBlock(node(first), "checks", "note");
    draft.createConnection("link", endpoint(first, "ok"), endpoint(destination, "in"));
  });
  const created = model.snapshot.document;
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
  const loaded = structuredClone(document);
  loaded.nodes[0].position = null;
  const existing = new DocumentModel(definitions, loaded);
  existing.transact("Retain authored values", draft => draft.changeType(node("a"), "station"));
  assert.equal(existing.snapshot.document.nodes[0].position, null);
  assert.deepEqual(existing.snapshot.document.nodes[0].values, loaded.nodes[0].values);
});

test("nested position defaults create omitted containers and retain explicit null or scalar ancestors", () => {
  const definitions = structuredClone(schema);
  definitions.nodes[0].fields.push(
    { id: "x", label: "X", binding: ["position", "x"], control: "number", value: { type: "number" }, defaultValue: 10 },
    { id: "y", label: "Y", binding: ["position", "y"], control: "number", value: { type: "number" }, defaultValue: 20 },
    { id: "nested", label: "Nested", binding: ["values", "config", "child"], control: "text", value: { type: "string" }, defaultValue: "default" }
  );
  const model = new DocumentModel(definitions, fresh());
  model.transact("Nested defaults", draft => {
    draft.createNode("station");
    draft.createNode("station", { position: null });
    draft.createNode("station", { position: { x: 3, y: 4 } });
  });
  assert.deepEqual(model.snapshot.document.nodes[0].position, { x: 10, y: 20 });
  assert.equal(model.snapshot.document.nodes[1].position, null);
  assert.deepEqual(model.snapshot.document.nodes[2].position, { x: 3, y: 4 });
  const loaded = structuredClone(document);
  loaded.nodes[0].position = null;
  loaded.nodes[0].values.config = null;
  loaded.nodes[1].values.config = 4;
  const existing = new DocumentModel(definitions, loaded);
  existing.transact("Keep explicit ancestors", draft => {
    draft.changeType(node("a"), "station");
    draft.changeType(node("b"), "station");
  });
  assert.equal(existing.snapshot.document.nodes[0].position, null);
  assert.equal(existing.snapshot.document.nodes[0].values.config, null);
  assert.equal(existing.snapshot.document.nodes[1].values.config, 4);
});

test("stable connection endpoint changes preserve edge blocks and opaque values", () => {
  const model = new DocumentModel(schema, document);
  model.transact("Rewire", draft => draft.setEndpoints("edge-1", endpoint("a", "retry"), endpoint("b", "in")));
  const changed = model.snapshot.document.connections[0];
  assert.equal(changed.id, "edge-1");
  assert.equal(changed.source.portId, "retry");
  assert.deepEqual(changed.blocks, document.connections[0].blocks);
  assert.deepEqual(changed.values, document.connections[0].values);
});

test("endpoint edits preserve unknown nested own members and safely merge reserved names through history", () => {
  const loaded = structuredClone(document);
  loaded.connections[0].source = JSON.parse('{"nodeId":"a","portId":"ok","future":{"raw":[1,null]},"constructor":"opaque","__proto__":{"retained":true}}');
  loaded.connections[0].target = JSON.parse('{"nodeId":"b","portId":"in","future":{"target":true},"__proto__":{"targetOnly":true}}');
  const model = new DocumentModel(schema, loaded);
  const nextSource = JSON.parse('{"nodeId":"a","portId":"retry","__proto__":{"replacement":true}}');
  model.transact("Redirect", draft => draft.setEndpoints("edge-1", nextSource, endpoint("b", "in")));
  const changed = model.snapshot.document.connections[0];
  assert.equal(changed.source.portId, "retry");
  assert.deepEqual(changed.source.future, { raw: [1, null] });
  assert.equal(changed.source.constructor, "opaque");
  assert.equal(Object.hasOwn(changed.source, "__proto__"), true);
  assert.deepEqual(changed.source.__proto__, { replacement: true });
  assert.deepEqual(changed.target, loaded.connections[0].target);
  assert.equal({}.replacement, undefined);
  assert.equal({}.targetOnly, undefined);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, loaded);
  assert.equal(model.redo(), true);
  assert.deepEqual(model.snapshot.document.connections[0], changed);
});

test("new structural edits enforce declared port directions, type lists, self loops and maxima atomically", () => {
  const strict = structuredClone(schema);
  delete strict.instanceRules;
  const model = new DocumentModel(strict, document);
  for (const [source, target] of [
    [endpoint("a", "in"), endpoint("b", "in")],
    [endpoint("a", "missing"), endpoint("b", "in")],
    [endpoint("a", "ok"), endpoint("a", "in")],
    [endpoint("a", "ok"), endpoint("b", "in")]
  ]) {
    assert.throws(() => model.transact("Invalid route", draft => draft.createConnection("link", source, target)));
    assert.deepEqual(model.snapshot.document, document);
  }
  const restricted = structuredClone(schema);
  restricted.instanceRules.nodes.a.ports.find(port => port.id === "retry").connectionTypes = [];
  const other = new DocumentModel(restricted, document);
  assert.throws(() => other.transact("Forbidden type", draft => draft.setEndpoints("edge-1", endpoint("a", "retry"), endpoint("b", "in"))));
});

test("effective rules are document-scoped full replacements and minima allow incomplete authoring", () => {
  const changed = structuredClone(schema);
  changed.nodes[0].rules.ports = [];
  changed.nodes[0].rules.minIncoming = 2;
  changed.nodes[0].rules.blockSlots[0].minItems = 3;
  const model = new DocumentModel(changed, document);
  assert.equal(model.transact("Effective route", draft => draft.setEndpoints("edge-1", endpoint("a", "retry"), endpoint("b", "in"))).kind, "accepted");
  assert.equal(model.transact("Remove incomplete block", draft => draft.remove(block("note-2"))).kind, "accepted");
  const blank = new DocumentModel(changed, fresh());
  assert.equal(blank.transact("Incomplete node", draft => draft.createNode("station")).kind, "accepted");
  assert.throws(() => blank.transact("Unknown node", draft => draft.createNode("unregistered")));
});

test("block slot compatibility and maximum counts apply to attachments without application ordering policy", () => {
  const strict = structuredClone(schema);
  delete strict.instanceRules;
  strict.nodes[0].rules.blockSlots[0].maxItems = 2;
  const model = new DocumentModel(strict, document);
  assert.throws(() => model.transact("Too many", draft => draft.createBlock(node("a"), "checks", "note")));
  assert.throws(() => model.transact("Unknown slot", draft => draft.createBlock(node("a"), "missing", "note")));
  model.transact("Reorder and remove", draft => {
    draft.moveBlock("note-1", 0);
    draft.remove(block("note-2"));
    draft.createBlock(node("a"), "checks", "note", { index: 0, id: "new-note" });
  });
  assert.deepEqual(model.snapshot.document.nodes[0].blocks.checks.map(item => item.id), ["new-note", "note-1"]);
  const noNotes = structuredClone(strict);
  noNotes.nodes[0].rules.blockSlots[0].allowedTypes = [];
  const forbidden = new DocumentModel(noNotes, document);
  assert.throws(() => forbidden.transact("Forbidden block", draft => draft.createBlock(node("a"), "checks", "note")));
});

test("type changes preserve authored content and route policy runs before final compatibility checks", () => {
  const model = new DocumentModel(schema, document, {
    policy: { evaluate(proposal) {
      proposal.proposed.connections = [];
      return { kind: "accept", document: proposal.proposed };
    } }
  });
  const original = structuredClone(document.nodes[0]);
  model.transact("Change type", draft => draft.changeType(node("a"), "sink"));
  assert.equal(model.snapshot.document.nodes[0].type, "sink");
  assert.deepEqual(model.snapshot.document.nodes[0].values, original.values);
  assert.deepEqual(model.snapshot.document.nodes[0].blocks, original.blocks);
  assert.equal(model.snapshot.document.connections.length, 0);
  model.undo();
  assert.deepEqual(model.snapshot.document, document);
});

test("policy may compensate for a temporary incompatible route before publication", () => {
  const strict = structuredClone(schema);
  delete strict.instanceRules;
  const model = new DocumentModel(strict, document, {
    policy: { evaluate(proposal) {
      proposal.proposed.connections = proposal.proposed.connections.filter(item => item.id !== "edge-1");
      return { kind: "accept", document: proposal.proposed };
    } }
  });
  model.transact("Replace occupied output", draft => draft.createConnection("link", endpoint("a", "ok"), endpoint("b", "in"), { id: "replacement" }));
  assert.equal(model.snapshot.document.connections.length, 1);
  assert.equal(model.snapshot.document.connections[0].id, "replacement");
});

test("failed callbacks, malformed state and expired draft capabilities cannot poison later transactions", () => {
  const model = new DocumentModel(schema, document);
  let stale;
  assert.throws(() => model.transact("Fail", draft => {
    stale = draft;
    draft.set(root, ["values", "temporary"], true);
    throw new Error("abort");
  }), /abort/);
  assert.throws(() => stale.set(root, ["values", "late"], true), /expired/);
  assert.throws(() => model.transact("Manual finish", draft => draft.finish()), /expired/);
  assert.throws(() => model.transact("Malformed", draft => draft.unset(node("a"), ["position"])));
  assert.equal(model.transact("Recovered", draft => draft.set(root, ["values", "ok"], true)).kind, "accepted");
  assert.equal(model.snapshot.document.values.ok, true);
  assert.equal(model.snapshot.document.values.temporary, undefined);
});

test("identity collisions, readonly fields and invalid exact path traversals roll back", () => {
  const changed = structuredClone(schema);
  changed.nodes[0].fields[0].readOnly = true;
  const model = new DocumentModel(changed, document, { idFactory: () => "a" });
  for (const action of [
    draft => draft.createNode("station"),
    draft => draft.set(node("a"), ["id"], "new"),
    draft => draft.set(node("a"), ["values", "Asset.Name"], "new"),
    draft => draft.set(node("a"), ["values", "retained", "extra", 9], "sparse"),
    draft => draft.set(node("a"), ["values", "retained", "extra", "0"], "wrong key kind")
  ]) assert.throws(() => model.transact("Invalid", action));
  assert.deepEqual(model.snapshot.document, document);
});

test("history limit bounds undo and accepted edits after undo retire only the abandoned branch", () => {
  const model = new DocumentModel(schema, document, { historyLimit: 2 });
  for (const value of [1, 2, 3]) model.transact("Edit", draft => draft.set(root, ["values", "count"], value));
  assert.equal(model.undo(), true);
  assert.equal(model.undo(), true);
  assert.equal(model.undo(), false);
  assert.equal(model.snapshot.document.values.count, 1);
  model.transact("New branch", draft => draft.set(root, ["values", "count"], 4));
  assert.equal(model.redo(), false);
  assert.equal(model.snapshot.changeId, "6");
});

test("copying a subgraph retains invalid loaded content but standalone connection copying is explicit failure", () => {
  const invalid = structuredClone(document);
  invalid.connections[0].source.portId = "unavailable-port";
  const model = new DocumentModel(schema, invalid);
  assert.throws(() => model.copy({ targets: [edge("edge-1")] }), /both endpoint nodes/);
  const clipboard = model.copy({ targets: [node("a"), node("b")] });
  model.transact("Paste preserved fragment", draft => draft.paste(clipboard));
  assert.equal(model.snapshot.document.connections[1].source.portId, "unavailable-port");
  assert.equal(model.snapshot.document.nodes[2].blocks.checks[1].type, "unavailable-note");
});

test("action candidates cannot change document identity or duplicate an element identity", () => {
  const model = new DocumentModel(schema, document);
  assert.throws(() => model.propose("Wrong document", { ...document, id: "other" }));
  const duplicate = structuredClone(document);
  duplicate.nodes[1].id = duplicate.nodes[0].id;
  assert.throws(() => model.propose("Duplicate", duplicate));
  assert.equal(model.canUndo, false);
  assert.deepEqual(model.snapshot.document, document);
});

test("clipboard preservation does not exempt subsequent attachments from slot compatibility or maxima", () => {
  for (const restriction of [{ allowedTypes: [] }, { maxItems: 2 }]) {
    const restricted = structuredClone(schema);
    delete restricted.instanceRules;
    Object.assign(restricted.nodes[0].rules.blockSlots[0], restriction);
    const model = new DocumentModel(restricted, document);
    const clipboard = model.copy({ targets: [node("a")] });
    assert.throws(() => model.transact("Paste and add forbidden attachment", draft => {
      const selection = draft.paste(clipboard);
      draft.createBlock(selection.primary, "checks", "note");
    }));
    assert.deepEqual(model.snapshot.document, document);
    assert.equal(model.transact("Preserve unchanged clipboard", draft => draft.paste(clipboard)).kind, "accepted");
  }
});

test("unknown standalone blocks must satisfy the destination's explicit allowedTypes", () => {
  const restricted = structuredClone(schema);
  delete restricted.instanceRules;
  restricted.nodes[0].rules.blockSlots[0].allowedTypes = [];
  const model = new DocumentModel(restricted, document);
  const clipboard = model.copy({ targets: [block("note-1")] });
  assert.throws(() => model.transact("Attach unknown to empty whitelist", draft => draft.paste(clipboard, { owner: node("a"), slot: "checks" })));
  assert.throws(() => model.transact("Attach into unknown slot", draft => draft.paste(clipboard, { owner: node("a"), slot: "missing" })));
  assert.deepEqual(model.snapshot.document, document);
  const allowed = structuredClone(restricted);
  allowed.nodes[0].rules.blockSlots[0].allowedTypes = ["unavailable-note"];
  const other = new DocumentModel(allowed, document);
  assert.equal(other.transact("Explicitly allowed opaque block", draft => draft.paste(clipboard, { owner: node("a"), slot: "checks" })).kind, "accepted");
});

test("policy structural effects on pasted content are checked against the copied baseline", () => {
  const model = new DocumentModel(schema, document, {
    policy: { evaluate(proposal) {
      proposal.proposed.nodes.at(-1).blocks.checks.push({ id: "policy-block", type: "sink", values: {} });
      return { kind: "accept", document: proposal.proposed };
    } }
  });
  const clipboard = model.copy({ targets: [node("a")] });
  assert.throws(() => model.transact("Paste with forbidden policy effect", draft => draft.paste(clipboard)));
  assert.deepEqual(model.snapshot.document, document);
  const routes = new DocumentModel(schema, document, {
    policy: { evaluate(proposal) {
      proposal.proposed.connections.at(-1).source.portId = "missing";
      return { kind: "accept", document: proposal.proposed };
    } }
  });
  const graph = routes.copy({ targets: [node("a"), node("b")] });
  assert.throws(() => routes.transact("Paste and corrupt route", draft => draft.paste(graph)));
  assert.deepEqual(routes.snapshot.document, document);
  const local = new DocumentModel(schema, document);
  const localGraph = local.copy({ targets: [node("a"), node("b")] });
  assert.throws(() => local.transact("Paste then rewire invalid port", draft => {
    draft.paste(localGraph);
    const pasted = draft.snapshot.document.connections.at(-1);
    draft.setEndpoints(pasted.id, { ...pasted.source, portId: "missing" }, pasted.target);
  }));
  assert.deepEqual(local.snapshot.document, document);
});

test("invalid async callbacks cannot publish late edits or cause an unhandled rejection", () => {
  const entry = new URL("../dist/index.js", import.meta.url).href;
  const child = spawnSync(process.execPath, ["--input-type=module", "--eval", `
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
  `], { encoding: "utf8", timeout: 10000 });
  assert.equal(child.status, 0, child.stderr || child.error?.message);
});
