import assert from "node:assert/strict";
import test from "node:test";
import { createEditor } from "@flowgraph/editor";
import { graphFixture } from "./fixtures/consumer/graph-data.mjs";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const port = (nodeId, portId) => ({ nodeId, portId });
const node = (id) => ({ kind: "node", id });

/** A reentrant model selection updates which nodes graph deletion removes. */
test("reentrant model selection changes replace graph deletion marks", (t) => {
  // Arrange: Subscribe a listener that selects a replacement node during publication.
  const editor = createEditor(editingFixture());
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const stop = model.subscribe(() => {
    if (model.selection.primary?.id === "a") {
      model.select({ targets: [node("b")], primary: node("b") });
    }
  });
  t.after(stop);

  // Act: Select the first node, allowing the model listener to run.
  graph.selectNode("a");
  // Assert: The replacement node is selected and marked.
  assert.deepEqual(model.selection.primary, node("b"));
  assert.deepEqual(graph.markedNodeIds, ["b"]);
  // Act and assert: Delete the replacement node and restore it through undo.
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

/** Reentrant graph selection preserves explicit multi-node marks for deletion. */
test("reentrant graph selection retains an explicitly marked group", (t) => {
  // Arrange: Have a listener explicitly mark a group during selection publication.
  const editor = createEditor(editingFixture());
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const stop = model.subscribe(() => {
    if (model.selection.primary?.id === "a") {
      graph.select({ targets: [node("b")], primary: node("b") }, ["a", "b"]);
    }
  });
  t.after(stop);

  // Act: Select one node and let the listener choose the group.
  graph.selectNode("a");
  // Assert: The resulting marks include both members and deletion applies to both.
  assert.deepEqual(model.selection.primary, node("b"));
  assert.deepEqual(graph.markedNodeIds, ["a", "b"]);
  assert.equal(graph.deleteSelection().kind, "accepted");
  assert.equal(model.document.nodes.length, 0);
});

/** Equivalent selection values retain explicit graph marks regardless of key order. */
test("equivalent selection objects retain explicit marks regardless of property order", (t) => {
  // Arrange: Start from one marked node in the graph.
  const editor = createEditor(editingFixture());
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  graph.selectNode("a");
  const selected = { id: "a", kind: "node" };
  // Act: Pass an equivalent primary selection while marking both nodes.
  graph.select({ primary: selected, targets: [selected] }, ["a", "b"]);
  // Assert: Both marks survive and graph deletion removes them.
  assert.deepEqual(model.selection.primary, node("a"));
  assert.deepEqual(graph.markedNodeIds, ["a", "b"]);
  assert.equal(graph.deleteSelection().kind, "accepted");
  assert.equal(model.document.nodes.length, 0);
});

/** Deletion during selection publication follows the listener's replacement selection. */
test("graph deletion observes a reentrant external selection during publication", (t) => {
  // Arrange: Register a listener that selects a replacement node and then deletes it.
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

  // Act: Select the original node and let the listener delete the selection.
  graph.selectNode("a");
  // Assert: The original node remains and no stale marks survive.
  assert.deepEqual(
    model.document.nodes.map(({ id }) => id),
    ["a"],
  );
  assert.deepEqual(graph.markedNodeIds, []);
});

/** Standalone paste respects the inferred destination slot's capacity. */
test("standalone block paste checks the selected block's slot capacity", (t) => {
  // Arrange: Copy a block already occupying the only allowed slot.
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
  // Act and assert: The preview and attempted paste reject the full slot without publishing.
  assert.ok(graph.pasteIssue);
  assert.equal(graph.paste().kind, "rejected");
  assert.equal(model.snapshot, before);

  // Act: Free the slot and switch to its connection owner.
  model.transact("Allow another effect", (draft) => draft.remove(block));
  graph.select({ targets: [connection], primary: connection });
  // Assert: The same clipboard now pastes successfully within capacity.
  assert.equal(graph.pasteIssue, undefined);
  assert.equal(graph.paste().kind, "accepted");
  assert.equal(model.document.connections[0].blocks.effects.length, 1);
});

/** Pasting into a compatible selected block's slot allocates a new ID and supports history. */
test("standalone block paste into a compatible selected block slot preserves history", (t) => {
  // Arrange: Allow a second effect and copy the selected source block.
  const { schema, document } = editingFixture();
  schema.connections[0].blockSlots[0].maxItems = 2;
  const editor = createEditor({ schema, document });
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const block = { kind: "block", id: "edge-note" };
  graph.select({ targets: [block], primary: block });
  graph.copy();
  // Act and assert: Paste into the inferred slot and preserve the original block's data.
  assert.equal(graph.pasteIssue, undefined);
  assert.equal(graph.paste().kind, "accepted");
  const blocks = model.document.connections[0].blocks.effects;
  assert.equal(blocks.length, 2);
  assert.notEqual(blocks[0].id, blocks[1].id);
  assert.deepEqual(blocks[0].values, blocks[1].values);
  // Act and assert: Undo removes the duplicate and redo restores it.
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
  assert.equal(model.redo(), true);
  assert.equal(model.document.connections[0].blocks.effects.length, 2);
});

/** A selected block does not bypass its slot's compatibility rule during paste. */
test("standalone block paste rejects a selected block's incompatible slot", (t) => {
  // Arrange: Load an existing block into a slot that accepts no new types.
  const { schema, document } = editingFixture();
  schema.connections[0].blockSlots[0].allowedTypes = [];
  const editor = createEditor({ schema, document });
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  const block = { kind: "block", id: "edge-note" };
  graph.select({ targets: [block], primary: block });
  // Act: Copy the block for a paste back into the same slot.
  graph.copy();
  // Act and assert: Reject the paste and leave the authored document and history intact.
  assert.ok(graph.pasteIssue);
  assert.equal(graph.paste().kind, "rejected");
  assert.deepEqual(model.document, document);
  assert.equal(model.canUndo, false);
});

/** Connected node creation applies policy once to a single node-and-link edit. */
test("headless graph creates a linked node atomically and obeys current connection policy", (t) => {
  // Arrange: Track policy attempts and start with approval disabled.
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
  const create = () =>
    graph.createConnectedNode("station", "link", port("a", "alternate"), "in", { id: "created", position: { x: 550, y: 120 } });
  // Act and assert: Reject both the node and link while policy denies the draft.
  assert.equal(create().kind, "rejected");
  assert.deepEqual(model.document, document);
  assert.equal(model.canUndo, false);

  // Act: Approve the same operation without changing its request.
  allowed = true;
  assert.equal(create().kind, "accepted");
  // Assert: The new node, link and selection publish together and can be undone.
  assert.deepEqual(attempts, ["Add connected node", "Add connected node"]);
  assert.deepEqual(model.selection, { targets: [node("created")], primary: node("created") });
  assert.equal(model.document.nodes.at(-1).values["Asset.Name"], "New station");
  assert.deepEqual(model.document.connections.at(-1).target, port("created", "in"));
  assert.deepEqual(graph.markedNodeIds, ["created"]);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document, document);
  assert.deepEqual(graph.markedNodeIds, []);
  assert.throws(() => graph.createConnection("link", port("a", "ok"), port("c", "in")), { code: "connection-limit" });
  assert.deepEqual(model.document, document);
});

/** Graph clipboard offsets advance on accepted pastes and preserve opaque content. */
test("headless graph shares mark and clipboard rules, including offsets after rejection", (t) => {
  // Arrange: Use a subgraph with an authored link position and a policy that initially rejects paste.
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

  // Act: Mark both nodes for the clipboard through graph selection.
  graph.selectNode("a");
  graph.selectNode("b", true);
  assert.deepEqual(graph.markedNodeIds, ["a", "b"]);
  graph.toggleMark();
  assert.deepEqual(graph.markedNodeIds, ["a"]);
  assert.deepEqual(model.selection.primary, node("b"));
  graph.toggleMark();

  // Act and assert: A rejected paste leaves the authored graph and next offset unchanged.
  assert.equal(graph.copy(), true);
  assert.equal(graph.paste().kind, "rejected");
  assert.deepEqual(model.document, document);
  // Act: Allow the next two pastes.
  rejectPaste = false;
  assert.equal(graph.paste().kind, "accepted");
  assert.equal(graph.paste().kind, "accepted");
  const copies = model.document.nodes.slice(document.nodes.length);
  const links = model.document.connections.slice(document.connections.length);
  // Assert: Check successive offsets, remapped endpoints and preserved opaque fields.
  assert.deepEqual(
    copies.map(({ position }) => position),
    [
      { x: 88, y: 88 },
      { x: 428, y: 93 },
      { x: 136, y: 136 },
      { x: 476, y: 141 },
    ],
  );
  assert.deepEqual(copies[0].values.hidden, document.nodes[0].values.hidden);
  assert.deepEqual(links[0].source, port(copies[0].id, "ok"));
  assert.deepEqual(links[0].target, port(copies[1].id, "in"));
  assert.deepEqual(links[0].position, { x: 230, y: 150, retained: true });

  // Act and assert: Paste a standalone block only into a compatible selected owner.
  const firstCopy = links[0].id;
  const block = { kind: "block", id: "note-a" };
  graph.select({ targets: [block], primary: block });
  assert.equal(graph.copy(), true);
  graph.selectNode("external");
  assert.equal(graph.paste().kind, "rejected");
  graph.selectNode("b");
  assert.equal(graph.paste().kind, "accepted");
  assert.equal(model.document.nodes[1].blocks.notes[0].values.message, "Keep this note");
  assert.equal(
    model.document.connections.some(({ id }) => id === firstCopy),
    true,
  );
});

/** Headless graph edits use authored positions and restore linked structures through history. */
test("headless graph moves, reconnects and deletes authored elements with undo", (t) => {
  // Arrange: Start with both automatic node placement and an explicit link position.
  const { schema, document } = graphFixture();
  document.nodes[0].position = null;
  document.connections[1].position = { x: 600, y: 150, retained: true };
  const editor = createEditor({ schema, document });
  t.after(() => editor.dispose());
  const { graph, model } = editor;
  // Act: Mark two nodes and nudge them together.
  graph.selectNode("a");
  graph.selectNode("b", true);
  graph.nudgeNodes({ x: 8, y: -8 });
  // Assert: The positions update and undo restores automatic placement.
  assert.deepEqual(
    model.document.nodes.slice(0, 2).map(({ position }) => position),
    [
      { x: 56, y: 40 },
      { x: 388, y: 37 },
    ],
  );
  assert.equal(model.undo(), true);
  assert.equal(model.document.nodes[0].position, null);
  assert.equal(graph.layout().kind, "accepted");
  assert.deepEqual(model.document.nodes[2].position, { x: 440, y: 320 });

  // Act and assert: Reconnect and reposition the link while retaining its authored payload.
  const original = model.document.connections[1];
  assert.equal(graph.reconnect("edge-2", port("b", "retry"), port("c", "in")).kind, "accepted");
  assert.deepEqual(model.document.connections[1], { ...original, source: port("b", "retry") });
  assert.equal(graph.moveConnectionPosition("edge-2", { x: 610, y: 160 }).kind, "accepted");
  assert.deepEqual(model.document.connections[1].position, { x: 610, y: 160, retained: true });
  assert.equal(graph.resetConnectionPosition("edge-2").kind, "accepted");
  assert.equal(model.document.connections[1].position, undefined);
  assert.equal(model.undo(), true);
  assert.deepEqual(model.document.connections[1].position, { x: 610, y: 160, retained: true });

  // Act and assert: Edit the selected blocks, delete a linked node, and restore its connections through undo.
  assert.equal(graph.createBlock(node("a"), "notes", "check").kind, "accepted");
  const createdBlock = model.selection.primary.id;
  assert.equal(graph.moveBlock(createdBlock, 0).kind, "accepted");
  assert.equal(model.document.nodes[0].blocks.notes[0].id, createdBlock);
  assert.equal(graph.deleteBlock(createdBlock).kind, "accepted");
  graph.selectNode("b");
  assert.equal(graph.deleteSelection().kind, "accepted");
  assert.deepEqual(
    model.document.connections.map(({ id }) => id),
    ["unknown-edge"],
  );
  assert.equal(model.undo(), true);
  assert.deepEqual(
    model.document.connections.map(({ id }) => id),
    ["edge-1", "edge-2", "unknown-edge"],
  );
});
