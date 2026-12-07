import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel, FlowGraphError, canCreateBlock, canPasteBlocks, getCreateBlockPermission } from "../dist/model.js";

const node = id => ({ kind: "node", id });
const connection = id => ({ kind: "connection", id });
const block = id => ({ kind: "block", id });
const effect = (id, type = "note", values = { message: "Authored" }) => ({ id, type, values });
const clipboard = blocks => ({ nodes: [], connections: [], blocks });
const selectedNodes = { targets: [node("a"), node("b")] };
const allTypes = ["note", "allowed", "denied", "unknown"];

/** Supplies independent node, opted-in effect and legacy attachment declarations. */
function fixture() {
  const message = { id: "message", label: "Message", binding: ["values", "message"], control: "text", value: { type: "string" }, defaultValue: "New record" };
  const schema = {
    kind: "schema", formatVersion: "1.0", id: "effect-schema", fields: [], panels: [], operations: [],
    nodes: [{ type: "station", label: "Station", fields: [], rules: {
      ports: [{ id: "in", label: "Input", direction: "input" }, { id: "out", label: "Output", direction: "output" }],
      blockSlots: [{ id: "notes", label: "Notes", allowedTypes: allTypes }]
    } }],
    blocks: [
      { type: "note", label: "Note", fields: [message] },
      { type: "allowed", label: "Allowed effect", allowAsEffect: true, fields: [message] },
      { type: "denied", label: "Node component", allowAsEffect: false, fields: [message] }
    ],
    connections: [{ type: "link", label: "Link", fields: [], blockSlots: [
      { id: "effects", label: "Effects", allowedTypes: allTypes, maxItems: 4 },
      { id: "alternate", label: "Alternate", allowedTypes: allTypes },
      { id: "restricted", label: "Restricted", allowedTypes: ["note"] }
    ] }]
  };
  const document = {
    kind: "document", formatVersion: "1.0", id: "effect-board", schemaId: schema.id, values: {},
    nodes: ["a", "b", "c"].map((id, index) => ({ id, type: "station", position: { x: index * 160, y: 40 }, values: {}, blocks: {} })),
    connections: [{ id: "edge", type: "link", source: { nodeId: "a", portId: "out" }, target: { nodeId: "b", portId: "in" }, values: {}, blocks: { effects: [effect("legacy")] } }]
  };

  return { schema, document };
}

/** Checks the public failure reason and atomic rollback of rejected attachments. */
function assertDenied(model, edit, code = "block-incompatible") {
  const before = model.snapshot;

  assert.throws(edit, error => error instanceof FlowGraphError && error.code === code);
  assert.equal(model.snapshot, before, "rejected structural edits leave state and history intact");
}

test("new connection attachments require strict true, while node use ignores the effect flag", () => {
  for (const flag of [undefined, false, "true", 1, null]) {
    const { schema, document } = fixture();
    if (flag !== undefined) {
      schema.blocks[0].allowAsEffect = flag;
    }

    const model = new DocumentModel(schema, document);
    const permission = getCreateBlockPermission(model.schema, model.document, connection("edge"), "effects", "note");

    assert.equal(permission.ok, false);
    assert.equal(permission.code, "block-incompatible");
    assert.match(permission.message, /effect/);
    assertDenied(model, () => model.transact("Disallowed effect", draft => draft.createBlock(connection("edge"), "effects", "note")));

    assert.equal(canCreateBlock(model.schema, model.document, node("a"), "notes", "note"), true);
    assert.equal(model.transact("Node attachment", draft => draft.createBlock(node("a"), "notes", "note")).kind, "accepted");
  }
});

test("opted-in blocks attach to either owner, keep defaults and participate in history", () => {
  const { schema, document } = fixture();
  const model = new DocumentModel(schema, document);
  const initial = model.snapshot;
  let effectId;

  assert.equal(canCreateBlock(model.schema, model.document, connection("edge"), "effects", "allowed"), true);
  model.transact("Add effect", draft => {
    effectId = draft.createBlock(connection("edge"), "effects", "allowed");
  });
  assert.deepEqual(model.document.connections[0].blocks.effects[1], { id: effectId, type: "allowed", values: { message: "New record" } });

  assert.equal(model.undo(), true);
  assert.equal(model.document, initial.document);
  assert.equal(model.redo(), true);
  assert.equal(model.document.connections[0].blocks.effects[1].id, effectId);

  assert.equal(model.transact("Reuse on node", draft => draft.createBlock(node("a"), "notes", "allowed")).kind, "accepted");
});

test("effect opt-in never overrides slot membership, declared slots or maximum counts", () => {
  const { schema, document } = fixture();
  schema.connections[0].blockSlots[0].maxItems = 1;

  const model = new DocumentModel(schema, document);

  assert.equal(getCreateBlockPermission(model.schema, model.document, connection("edge"), "effects", "allowed").code, "slot-full");
  assert.equal(getCreateBlockPermission(model.schema, model.document, connection("edge"), "restricted", "allowed").code, "block-incompatible");
  assert.equal(getCreateBlockPermission(model.schema, model.document, connection("edge"), "missing", "allowed").code, "unknown-slot");
  assertDenied(model, () => model.transact("Full slot", draft => draft.createBlock(connection("edge"), "effects", "allowed")), "slot-full");
});

test("permission probes neither invoke policy nor consume model identities or change state", () => {
  const { schema, document } = fixture();
  let identities = 0;
  let policies = 0;
  const model = new DocumentModel(schema, document, {
    idFactory: kind => `${kind}-${++identities}`,
    policy: {
      evaluate(proposal) {
        ++policies;
        return { kind: "accept", document: proposal.proposed };
      }
    }
  });
  const before = model.snapshot;

  assert.equal(canCreateBlock(model.schema, model.document, connection("edge"), "effects", "denied"), false);
  assert.equal(canPasteBlocks(model.schema, model.document, connection("edge"), "effects", [effect("copied", "unknown")]), false);
  assert.equal(canCreateBlock(model.schema, model.document, connection("edge"), "effects", "allowed"), true);
  assert.deepEqual([identities, policies], [0, 0]);
  assert.equal(model.snapshot, before);

  model.transact("First actual effect", draft => draft.createBlock(connection("edge"), "effects", "allowed"));
  assert.deepEqual([identities, policies], [1, 1]);
  assert.equal(model.document.connections[0].blocks.effects[1].id, "block-1");
});

test("proposed replacements and policy-injected effects cannot bypass eligibility", () => {
  const { schema, document } = fixture();
  const model = new DocumentModel(schema, document);
  const candidate = structuredClone(document);
  candidate.connections[0].blocks.effects.push(effect("injected", "denied"));

  assertDenied(model, () => model.propose("Imported action result", candidate));

  const policyModel = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        const accepted = structuredClone(proposal.proposed);
        accepted.connections[0].blocks.effects.push(effect("policy-effect", "denied"));

        return { kind: "accept", document: accepted };
      }
    }
  });

  assertDenied(policyModel, () => policyModel.transact("Ordinary edit", draft => draft.set({ kind: "document" }, ["values", "changed"], true)));
});

test("the final policy schema can opt a definition in atomically or revoke future attachments", () => {
  const { schema, document } = fixture();
  let permit = true;
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        const acceptedSchema = structuredClone(proposal.schema);
        acceptedSchema.blocks[0].allowAsEffect = permit;

        return { kind: "accept", schema: acceptedSchema, document: proposal.proposed };
      }
    }
  });

  assert.equal(model.transact("Policy opts in", draft => draft.createBlock(connection("edge"), "effects", "note")).kind, "accepted");

  permit = false;
  assert.equal(model.transact("Revoke future effects", draft => draft.set({ kind: "document" }, ["values", "version"], 1)).kind, "accepted");
  assert.equal(model.schema.blocks[0].allowAsEffect, false);
  assert.equal(model.document.connections[0].blocks.effects.length, 2);
  assertDenied(model, () => model.transact("No longer enabled", draft => draft.createBlock(connection("edge"), "effects", "note")));

  assert.equal(model.undo(), true);
  assert.equal(model.schema.blocks[0].allowAsEffect, true);
});

test("standalone effect paste requires opt-in, including for unknown types, without changing node paste", () => {
  const { schema, document } = fixture();
  const model = new DocumentModel(schema, document);
  const legacy = model.copy({ targets: [block("legacy")] });

  assert.equal(canPasteBlocks(model.schema, model.document, connection("edge"), "effects", legacy.blocks), false);
  assertDenied(model, () => model.transact("Paste legacy as new effect", draft => draft.paste(legacy, { owner: connection("edge"), slot: "effects" })));
  assertDenied(model, () => model.transact("Paste unknown effect", draft => draft.paste(clipboard([effect("unknown-copy", "unknown")]), { owner: connection("edge"), slot: "effects" })));

  assert.equal(model.transact("Paste node content", draft => draft.paste(legacy, { owner: node("a"), slot: "notes" })).kind, "accepted");
  assert.equal(model.document.nodes[0].blocks.notes[0].type, "note");
  assert.equal(model.transact("Paste opted-in effect", draft => draft.paste(clipboard([effect("copy", "allowed")]), { owner: connection("edge"), slot: "effects" })).kind, "accepted");
});

test("retyping a connection-owned block requires opt-in; node retyping remains ordinary slot use", () => {
  const { schema, document } = fixture();
  document.nodes[0].blocks.notes = [effect("node-component", "allowed")];

  const model = new DocumentModel(schema, document);

  assertDenied(model, () => model.transact("Retype as node-only", draft => draft.changeType(block("legacy"), "denied")));
  assert.equal(model.transact("Retype as effect", draft => draft.changeType(block("legacy"), "allowed")).kind, "accepted");
  assert.equal(model.document.connections[0].blocks.effects[0].id, "legacy");
  assert.equal(model.undo(), true);
  assert.equal(model.document.connections[0].blocks.effects[0].type, "note");

  assert.equal(model.transact("Retype node component", draft => draft.changeType(block("node-component"), "denied")).kind, "accepted");
});

test("moving an authored block to a different connection owner or slot is a new attachment", () => {
  for (const destination of ["owner", "slot"]) {
    const { schema, document } = fixture();
    document.connections.push({ ...structuredClone(document.connections[0]), id: "other", blocks: { effects: [] } });

    const model = new DocumentModel(schema, document);
    const candidate = structuredClone(document);
    const [existing] = candidate.connections[0].blocks.effects.splice(0, 1);

    if (destination === "owner") {
      candidate.connections[1].blocks.effects.push(existing);
    } else {
      candidate.connections[0].blocks.alternate = [existing];
    }

    assertDenied(model, () => model.propose("Retarget legacy block", candidate));

    schema.blocks[0].allowAsEffect = true;
    assert.equal(new DocumentModel(schema, document).propose("Retarget opted-in effect", candidate).kind, "accepted");
  }
});

test("reusing a node identity as a connection cannot disguise its blocks as existing effects", () => {
  const { schema, document } = fixture();
  document.nodes[0].blocks.effects = [effect("node-only", "denied")];

  const model = new DocumentModel(schema, document);
  const candidate = structuredClone(document);
  candidate.nodes = candidate.nodes.filter(item => item.id !== "a");
  candidate.connections = [{ id: "a", type: "link", source: { nodeId: "b", portId: "out" }, target: { nodeId: "c", portId: "in" }, values: {}, blocks: structuredClone(document.nodes[0].blocks) }];

  assertDenied(model, () => model.propose("Repurpose owner identity", candidate));
});

test("copied owner baselines keep their kind even when unknown node members resemble a connection", () => {
  const { schema, document } = fixture();
  document.nodes[0].blocks.effects = [effect("node-only", "denied")];
  document.nodes[0].source = { future: "opaque source data" };
  document.nodes[0].target = { future: "opaque target data" };

  const model = new DocumentModel(schema, document);
  const copied = model.copy(selectedNodes);

  assertDenied(model, () => model.transact("Repurpose copied node", draft => {
    const pasted = draft.paste(copied);
    const copiedNodeId = pasted.targets.find(target => target.kind === "node").id;
    const candidate = structuredClone(draft.snapshot.document);
    const copiedNode = candidate.nodes.find(item => item.id === copiedNodeId);
    const pastedConnectionIds = new Set(pasted.targets.filter(target => target.kind === "connection").map(target => target.id));

    candidate.nodes = candidate.nodes.filter(item => item.id !== copiedNodeId);
    candidate.connections = candidate.connections.filter(item => !pastedConnectionIds.has(item.id));
    candidate.connections.push({ id: copiedNodeId, type: "link", source: { nodeId: "a", portId: "out" }, target: { nodeId: "b", portId: "in" }, values: {}, blocks: copiedNode.blocks });

    draft.replace(candidate);
  }));
});

test("new effects still require declared slots and owner definitions when proposed externally", () => {
  for (const location of ["unknown-slot", "unknown-owner"]) {
    const { schema, document } = fixture();
    const model = new DocumentModel(schema, document);
    const candidate = structuredClone(document);

    if (location === "unknown-slot") {
      candidate.connections[0].blocks.future = [effect("new-effect", "allowed")];
    } else {
      candidate.connections.push({ ...structuredClone(document.connections[0]), id: "future-edge", type: "future", blocks: { effects: [effect("new-effect", "allowed")] } });
    }

    assertDenied(model, () => model.propose("Undeclared effect location", candidate), "unknown-slot");
  }
});

test("legacy effects remain editable, reorderable, removable and redirectable with history", () => {
  const { schema, document } = fixture();
  document.connections[0].blocks.effects.push(effect("legacy-false", "denied"), effect("legacy-unknown", "unknown", { opaque: [true, null] }));
  schema.connections[0].blockSlots[0].allowedTypes = [];
  schema.connections[0].blockSlots[0].maxItems = 0;

  const model = new DocumentModel(schema, document);
  const initial = model.document;

  model.transact("Edit legacy", draft => draft.set(block("legacy"), ["values", "message"], "Still editable"));
  model.transact("Reorder legacy", draft => draft.moveBlock("legacy-unknown", 0));
  model.transact("Redirect existing route", draft => draft.setEndpoints("edge", { nodeId: "a", portId: "out" }, { nodeId: "c", portId: "in" }));
  model.transact("Remove legacy", draft => draft.remove(block("legacy-false")));
  assert.deepEqual(model.document.connections[0].blocks.effects.map(item => item.id), ["legacy-unknown", "legacy"]);

  for (let index = 0; index < 4; ++index) {
    assert.equal(model.undo(), true);
  }
  assert.equal(model.document, initial);

  for (let index = 0; index < 4; ++index) {
    assert.equal(model.redo(), true);
  }
  assert.deepEqual(model.document.connections[0].blocks.effects[0].values, { opaque: [true, null] });
});

test("whole copied subgraphs preserve legacy and unknown effects, including unfamiliar slots", () => {
  const { schema, document } = fixture();
  document.connections[0].blocks.effects.push(effect("legacy-false", "denied"));
  document.connections[0].blocks.future = [effect("future-effect", "unknown", { nested: ["retained", null] })];
  schema.connections[0].blockSlots = [];

  const model = new DocumentModel(schema, document);
  const initial = model.document;
  const copied = model.copy(selectedNodes);

  model.transact("Copy authored subgraph", draft => draft.paste(copied, { offset: { x: 300, y: 40 } }));
  const pasted = model.document.connections.find(item => item.id !== "edge");

  assert.deepEqual(pasted.blocks.effects.map(item => [item.type, item.values]), document.connections[0].blocks.effects.map(item => [item.type, item.values]));
  assert.deepEqual(pasted.blocks.future[0].values, { nested: ["retained", null] });
  assert.notEqual(pasted.blocks.future[0].id, "future-effect");

  assert.equal(model.undo(), true);
  assert.equal(model.document, initial);
  assert.equal(model.redo(), true);
  assert.equal(model.document.connections[1], pasted);
});
