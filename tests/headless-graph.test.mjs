import assert from "node:assert/strict";
import test from "node:test";
import { createEditor } from "../dist/index.js";
import { graphFixture } from "./fixtures/consumer/graph-data.mjs";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const port = (nodeId, portId) => ({ nodeId, portId });
const node = (id) => ({ kind: "node", id });

test("reentrant model selection changes replace graph deletion marks", (t) => {
  const editor = createEditor(editingFixture());
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const stop = model.subscribe(() => {
    if (model.selection.primary?.id === "a") {
      model.select({ targets: [node("b")], primary: node("b") });
    }
  });
  t.after(stop);

  graph.selectNode("a");
  assert.deepEqual(model.selection.primary, node("b"));
  assert.deepEqual(graph.markedNodeIds, ["b"]);
  assert.equal(graph.deleteSelection().kind, "accepted");
  assert.deepEqual(
    model.document.nodes.map(({ id }) => id),
    ["a"],
  );
  assert.equal(model.document.connections.length, 0);
  assert.equal(model.undo(), true);
  assert.deepEqual(
    model.document.nodes.map(({ id }) => id),
    ["a", "b"],
  );
  assert.deepEqual(graph.markedNodeIds, ["b"]);
});

test("reentrant graph selection retains an explicitly marked group", (t) => {
  const editor = createEditor(editingFixture());
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const stop = model.subscribe(() => {
    if (model.selection.primary?.id === "a") {
      graph.select({ targets: [node("b")], primary: node("b") }, ["a", "b"]);
    }
  });
  t.after(stop);

  graph.selectNode("a");
  assert.deepEqual(model.selection.primary, node("b"));
  assert.deepEqual(graph.markedNodeIds, ["a", "b"]);
  assert.equal(graph.deleteSelection().kind, "accepted");
  assert.equal(model.document.nodes.length, 0);
});

test("equivalent selection objects retain explicit marks regardless of property order", (t) => {
  const editor = createEditor(editingFixture());
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  graph.selectNode("a");
  const selected = { id: "a", kind: "node" };
  graph.select({ primary: selected, targets: [selected] }, ["a", "b"]);
  assert.deepEqual(model.selection.primary, node("a"));
  assert.deepEqual(graph.markedNodeIds, ["a", "b"]);
  assert.equal(graph.deleteSelection().kind, "accepted");
  assert.equal(model.document.nodes.length, 0);
});

test("graph deletion observes a reentrant external selection during publication", (t) => {
  const editor = createEditor(editingFixture());
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const stop = model.subscribe(() => {
    if (model.selection.primary?.id === "a") {
      model.select({ targets: [node("b")], primary: node("b") });
      graph.deleteSelection();
    }
  });
  t.after(stop);

  graph.selectNode("a");
  assert.deepEqual(
    model.document.nodes.map(({ id }) => id),
    ["a"],
  );
  assert.deepEqual(graph.markedNodeIds, []);
});

test("standalone block paste checks the selected block's slot capacity", (t) => {
  const { schema, document } = editingFixture();
  const connection = { kind: "connection", id: "edge" };
  const block = { kind: "block", id: "edge-note" };
  schema.connections[0].blockSlots[0].maxItems = 1;
  const editor = createEditor({ schema, document });
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  graph.select({ targets: [block], primary: block });
  assert.equal(graph.copy(), true);
  const before = model.snapshot;
  assert.ok(graph.pasteIssue);
  assert.equal(graph.paste().kind, "rejected");
  assert.equal(model.snapshot, before);

  model.transact("Allow another effect", (draft) => draft.remove(block));
  graph.select({ targets: [connection], primary: connection });
  assert.equal(graph.pasteIssue, undefined);
  assert.equal(graph.paste().kind, "accepted");
  assert.equal(model.document.connections[0].blocks.effects.length, 1);
});

test("standalone block paste into a compatible selected block slot preserves history", (t) => {
  const { schema, document } = editingFixture();
  schema.connections[0].blockSlots[0].maxItems = 2;
  const editor = createEditor({ schema, document });
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const block = { kind: "block", id: "edge-note" };
  graph.select({ targets: [block], primary: block });
  graph.copy();
  assert.equal(graph.pasteIssue, undefined);
  assert.equal(graph.paste().kind, "accepted");
  const blocks = model.document.connections[0].blocks.effects;
  assert.equal(blocks.length, 2);
  assert.notEqual(blocks[0].id, blocks[1].id);
  assert.deepEqual(blocks[0].values, blocks[1].values);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
  assert.equal(model.redo(), true);
  assert.equal(model.document.connections[0].blocks.effects.length, 2);
});

test("standalone block paste rejects a selected block's incompatible slot", (t) => {
  const { schema, document } = editingFixture();
  schema.connections[0].blockSlots[0].allowedTypes = [];
  const editor = createEditor({ schema, document });
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const block = { kind: "block", id: "edge-note" };
  graph.select({ targets: [block], primary: block });
  graph.copy();
  assert.ok(graph.pasteIssue);
  assert.equal(graph.paste().kind, "rejected");
  assert.deepEqual(model.document, document);
  assert.equal(model.canUndo, false);
});

test("headless graph creates a linked node atomically and obeys current connection policy", (t) => {
  const { schema, document } = graphFixture();
  const attempts = [];
  let allowed = false;
  const editor = createEditor({
    schema,
    document,
    documentOptions: {
      policy: {
        evaluate(proposal) {
          attempts.push(proposal.label);
          return allowed
            ? { kind: "accept", document: proposal.proposed }
            : { kind: "reject", diagnostics: [{ code: "blocked", severity: "error", message: "Blocked." }] };
        },
      },
    },
  });
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const create = () => graph.createConnectedNode(
    "station", "link", port("a", "alternate"), "in", { id: "created", position: { x: 550, y: 120 } },
  );
  assert.equal(create().kind, "rejected");
  assert.deepEqual(model.document, document);
  assert.equal(model.canUndo, false);

  allowed = true;
  assert.equal(create().kind, "accepted");
  assert.deepEqual(attempts, ["Add connected node", "Add connected node"]);
  assert.deepEqual(model.selection, { targets: [node("created")], primary: node("created") });
  assert.equal(model.document.nodes.at(-1).values["Asset.Name"], "New station");
  assert.deepEqual(model.document.connections.at(-1).target, port("created", "in"));
  assert.deepEqual(graph.markedNodeIds, ["created"]);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
  assert.deepEqual(graph.markedNodeIds, []);
  assert.throws(
    () => graph.createConnection("link", port("a", "ok"), port("c", "in")),
    { code: "connection-limit" },
  );
  assert.deepEqual(model.document, document);
});

test("headless graph shares mark and clipboard rules, including offsets after rejection", (t) => {
  const { schema, document } = graphFixture();
  document.connections[0].position = { x: 182, y: 102, retained: true };
  let rejectPaste = true;
  const editor = createEditor({
    schema,
    document,
    documentOptions: {
      policy: {
        evaluate(proposal) {
          return rejectPaste && proposal.label === "Paste selection"
            ? { kind: "reject", diagnostics: [] }
            : { kind: "accept", document: proposal.proposed };
        },
      },
    },
  });
  t.after(() => editor.dispose());
  const { graph, model } = editor;

  graph.selectNode("a");
  graph.selectNode("b", true);
  assert.deepEqual(graph.markedNodeIds, ["a", "b"]);
  graph.toggleMark();
  assert.deepEqual(graph.markedNodeIds, ["a"]);
  assert.deepEqual(model.selection.primary, node("b"));
  graph.toggleMark();

  assert.equal(graph.copy(), true);
  assert.equal(graph.paste().kind, "rejected");
  assert.deepEqual(model.document, document);
  rejectPaste = false;
  assert.equal(graph.paste().kind, "accepted");
  assert.equal(graph.paste().kind, "accepted");
  const copies = model.document.nodes.slice(document.nodes.length);
  const links = model.document.connections.slice(document.connections.length);
  assert.deepEqual(copies.map(({ position }) => position), [
    { x: 88, y: 88 }, { x: 428, y: 93 }, { x: 136, y: 136 }, { x: 476, y: 141 },
  ]);
  assert.deepEqual(copies[0].values.hidden, document.nodes[0].values.hidden);
  assert.deepEqual(links[0].source, port(copies[0].id, "ok"));
  assert.deepEqual(links[0].target, port(copies[1].id, "in"));
  assert.deepEqual(links[0].position, { x: 230, y: 150, retained: true });

  const firstCopy = links[0].id;
  const block = { kind: "block", id: "note-a" };
  graph.select({ targets: [block], primary: block });
  assert.equal(graph.copy(), true);
  graph.selectNode("external");
  assert.equal(graph.paste().kind, "rejected");
  graph.selectNode("b");
  assert.equal(graph.paste().kind, "accepted");
  assert.equal(model.document.nodes[1].blocks.notes[0].values.message, "Keep this note");
  assert.equal(model.document.connections.some(({ id }) => id === firstCopy), true);
});

test("headless graph moves, reconnects and deletes authored elements with undo", (t) => {
  const { schema, document } = graphFixture();
  document.nodes[0].position = null;
  document.connections[1].position = { x: 600, y: 150, retained: true };
  const editor = createEditor({ schema, document });
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  graph.selectNode("a");
  graph.selectNode("b", true);
  graph.nudgeNodes({ x: 8, y: -8 });
  assert.deepEqual(model.document.nodes.slice(0, 2).map(({ position }) => position), [
    { x: 56, y: 40 }, { x: 388, y: 37 },
  ]);
  assert.equal(model.undo(), true);
  assert.equal(model.document.nodes[0].position, null);
  assert.equal(graph.layout().kind, "accepted");
  assert.deepEqual(model.document.nodes[2].position, { x: 440, y: 320 });

  const original = model.document.connections[1];
  assert.equal(graph.reconnect("edge-2", port("b", "retry"), port("c", "in")).kind, "accepted");
  assert.deepEqual(model.document.connections[1], { ...original, source: port("b", "retry") });
  assert.equal(graph.moveConnectionPosition("edge-2", { x: 610, y: 160 }).kind, "accepted");
  assert.deepEqual(model.document.connections[1].position, { x: 610, y: 160, retained: true });
  assert.equal(graph.resetConnectionPosition("edge-2").kind, "accepted");
  assert.equal(model.document.connections[1].position, undefined);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document.connections[1].position, { x: 610, y: 160, retained: true });

  assert.equal(graph.createBlock(node("a"), "notes", "check").kind, "accepted");
  const createdBlock = model.selection.primary.id;
  assert.equal(graph.moveBlock(createdBlock, 0).kind, "accepted");
  assert.equal(model.document.nodes[0].blocks.notes[0].id, createdBlock);
  assert.equal(graph.deleteBlock(createdBlock).kind, "accepted");
  graph.selectNode("b");
  assert.equal(graph.deleteSelection().kind, "accepted");
  assert.deepEqual(model.document.connections.map(({ id }) => id), ["unknown-edge"]);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document.connections.map(({ id }) => id), ["edge-1", "edge-2", "unknown-edge"]);
});
