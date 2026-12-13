import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel, FlowGraphError, canCreateBlock, canPasteBlocks, getCreateBlockPermission } from "@flowgraph/editor";

const node = (id) => ({ kind: "node", id });
const connection = (id) => ({ kind: "connection", id });
const block = (id) => ({ kind: "block", id });
const effect = (id, type = "note", values = { message: "Authored" }) => ({ id, type, values });
const clipboard = (blocks) => ({ nodes: [], connections: [], blocks });
const selectedNodes = { targets: [node("a"), node("b")] };
const allTypes = ["note", "allowed", "denied", "unknown"];

/** Supplies independent node, opted-in effect and legacy attachment declarations. */
function fixture() {
  const message = {
    id: "message",
    label: "Message",
    binding: ["values", "message"],
    control: "text",
    value: { type: "string" },
    defaultValue: "New record",
  };
  const schema = {
    kind: "schema",
    formatVersion: "1.0",
    id: "effect-schema",
    fields: [],
    panels: [],
    operations: [],
    nodes: [
      {
        type: "station",
        label: "Station",
        fields: [],
        rules: {
          ports: [
            { id: "in", label: "Input", direction: "input" },
            { id: "out", label: "Output", direction: "output" },
          ],
          blockSlots: [{ id: "notes", label: "Notes", allowedTypes: allTypes }],
        },
      },
    ],
    blocks: [
      { type: "note", label: "Note", fields: [message] },
      { type: "allowed", label: "Allowed effect", allowAsEffect: true, fields: [message] },
      { type: "denied", label: "Node component", allowAsEffect: false, fields: [message] },
    ],
    connections: [
      {
        type: "link",
        label: "Link",
        fields: [],
        blockSlots: [
          { id: "effects", label: "Effects", allowedTypes: allTypes, maxItems: 4 },
          { id: "alternate", label: "Alternate", allowedTypes: allTypes },
          { id: "restricted", label: "Restricted", allowedTypes: ["note"] },
        ],
      },
    ],
  };
  const document = {
    kind: "document",
    formatVersion: "1.0",
    id: "effect-board",
    schemaId: schema.id,
    values: {},
    nodes: ["a", "b", "c"].map((id, index) => ({
      id,
      type: "station",
      position: { x: index * 160, y: 40 },
      values: {},
      blocks: {},
    })),
    connections: [
      {
        id: "edge",
        type: "link",
        source: { nodeId: "a", portId: "out" },
        target: { nodeId: "b", portId: "in" },
        values: {},
        blocks: { effects: [effect("legacy")] },
      },
    ],
  };

  return { schema, document };
}

/** Checks the public failure reason and atomic rollback of rejected attachments. */
function assertDenied(model, edit, code = "block-incompatible") {
  const before = model.snapshot;

  assert.throws(edit, (error) => error instanceof FlowGraphError && error.code === code);
  assert.equal(model.snapshot, before, "rejected structural edits leave state and history intact");
}

/** Only a literal true opt-in permits connection effects. */
test("new connection attachments require strict true, while node use ignores the effect flag", () => {
  for (const flag of [undefined, false, "true", 1, null]) {
    // Arrange: Use a block without an explicit effect opt-in.
    const { schema, document } = fixture();
    if (flag !== undefined) {
      schema.blocks[0].allowAsEffect = flag;
    }

    const model = new DocumentModel(schema, document);
    // Act: Probe the block against a connection slot.
    const permission = getCreateBlockPermission(model.schema, model.document, connection("edge"), "effects", "note");

    // Assert: Reject the effect while allowing the same type on a node.
    assert.equal(permission.ok, false);
    assert.equal(permission.code, "block-incompatible");
    assert.match(permission.message, /effect/);
    assertDenied(model, () =>
      model.transact("Disallowed effect", (draft) => draft.createBlock(connection("edge"), "effects", "note")),
    );

    assert.equal(canCreateBlock(model.schema, model.document, node("a"), "notes", "note"), true);
    assert.equal(model.transact("Node attachment", (draft) => draft.createBlock(node("a"), "notes", "note")).kind, "accepted");
  }
});

/** An opted-in effect keeps its defaults and identity through history. */
test("opted-in blocks attach to either owner, keep defaults and participate in history", () => {
  // Arrange: Start with an existing connection effect.
  const { schema, document } = fixture();
  const model = new DocumentModel(schema, document);
  const initial = model.snapshot;
  let effectId;

  assert.equal(canCreateBlock(model.schema, model.document, connection("edge"), "effects", "allowed"), true);
  // Act: Attach the opted-in type to the connection.
  model.transact("Add effect", (draft) => {
    effectId = draft.createBlock(connection("edge"), "effects", "allowed");
  });
  // Assert: Verify the defaults and stable identity across undo and redo.
  assert.deepEqual(model.document.connections[0].blocks.effects[1], {
    id: effectId,
    type: "allowed",
    values: { message: "New record" },
  });

  assert.equal(model.undo(), true);
  assert.equal(model.document, initial.document);
  assert.equal(model.redo(), true);
  assert.equal(model.document.connections[0].blocks.effects[1].id, effectId);

  assert.equal(model.transact("Reuse on node", (draft) => draft.createBlock(node("a"), "notes", "allowed")).kind, "accepted");
});

/** Effect opt-in still respects slot definitions, membership and capacity. */
test("effect opt-in never overrides slot membership, declared slots or maximum counts", () => {
  // Arrange: Provide full, incompatible and undeclared destination slots.
  const { schema, document } = fixture();
  schema.connections[0].blockSlots[0].maxItems = 1;

  const model = new DocumentModel(schema, document);

  // Act and assert: Check each rejection and confirm a full-slot edit cannot commit.
  assert.equal(
    getCreateBlockPermission(model.schema, model.document, connection("edge"), "effects", "allowed").code,
    "slot-full",
  );
  assert.equal(
    getCreateBlockPermission(model.schema, model.document, connection("edge"), "restricted", "allowed").code,
    "block-incompatible",
  );
  assert.equal(
    getCreateBlockPermission(model.schema, model.document, connection("edge"), "missing", "allowed").code,
    "unknown-slot",
  );
  assertDenied(
    model,
    () => model.transact("Full slot", (draft) => draft.createBlock(connection("edge"), "effects", "allowed")),
    "slot-full",
  );
});

/** Permission probes leave policy, identity allocation and authoring state untouched. */
test("permission probes neither invoke policy nor consume model identities or change state", () => {
  // Arrange: Track identity allocation and policy evaluation.
  const { schema, document } = fixture();
  let identities = 0;
  let policies = 0;
  const model = new DocumentModel(schema, document, {
    idFactory: (kind) => `${kind}-${++identities}`,
    policy: {
      evaluate(proposal) {
        ++policies;
        return { kind: "accept", document: proposal.proposed };
      },
    },
  });
  const before = model.snapshot;

  // Act: Run both allowed and denied permission probes.
  assert.equal(canCreateBlock(model.schema, model.document, connection("edge"), "effects", "denied"), false);
  assert.equal(
    canPasteBlocks(model.schema, model.document, connection("edge"), "effects", [effect("copied", "unknown")]),
    false,
  );
  assert.equal(canCreateBlock(model.schema, model.document, connection("edge"), "effects", "allowed"), true);
  // Assert: Neither collaborator runs until an actual attachment.
  assert.deepEqual([identities, policies], [0, 0]);
  assert.equal(model.snapshot, before);

  model.transact("First actual effect", (draft) => draft.createBlock(connection("edge"), "effects", "allowed"));
  assert.deepEqual([identities, policies], [1, 1]);
  assert.equal(model.document.connections[0].blocks.effects[1].id, "block-1");
});

/** Proposals and policy output both enforce effect eligibility. */
test("proposed replacements and policy-injected effects cannot bypass eligibility", () => {
  // Arrange: Prepare a replacement with an ineligible effect.
  const { schema, document } = fixture();
  const model = new DocumentModel(schema, document);
  const candidate = structuredClone(document);
  candidate.connections[0].blocks.effects.push(effect("injected", "denied"));

  // Act and assert: Reject the replacement before publishing it.
  assertDenied(model, () => model.propose("Imported action result", candidate));

  // Arrange: Have policy inject the same ineligible type during another edit.
  const policyModel = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        const accepted = structuredClone(proposal.proposed);
        accepted.connections[0].blocks.effects.push(effect("policy-effect", "denied"));

        return { kind: "accept", document: accepted };
      },
    },
  });

  // Act and assert: Reject the injected effect at the same boundary.
  assertDenied(policyModel, () =>
    policyModel.transact("Ordinary edit", (draft) => draft.set({ kind: "document" }, ["values", "changed"], true)),
  );
});

/** The final policy schema governs new effect attachments while preserving existing ones. */
test("the final policy schema can opt a definition in atomically or revoke future attachments", () => {
  // Arrange: Use a policy that can grant or revoke effect eligibility.
  const { schema, document } = fixture();
  let permit = true;
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate(proposal) {
        const acceptedSchema = structuredClone(proposal.schema);
        acceptedSchema.blocks[0].allowAsEffect = permit;

        return { kind: "accept", schema: acceptedSchema, document: proposal.proposed };
      },
    },
  });

  // Act and assert: Accept the attachment under the new grant.
  assert.equal(
    model.transact("Policy opts in", (draft) => draft.createBlock(connection("edge"), "effects", "note")).kind,
    "accepted",
  );

  // Act: Revoke the grant after an effect already exists.
  permit = false;
  assert.equal(
    model.transact("Revoke future effects", (draft) => draft.set({ kind: "document" }, ["values", "version"], 1)).kind,
    "accepted",
  );
  // Assert: Keep the existing effect while rejecting another attachment.
  assert.equal(model.schema.blocks[0].allowAsEffect, false);
  assert.equal(model.document.connections[0].blocks.effects.length, 2);
  assertDenied(model, () =>
    model.transact("No longer enabled", (draft) => draft.createBlock(connection("edge"), "effects", "note")),
  );

  assert.equal(model.undo(), true);
  assert.equal(model.schema.blocks[0].allowAsEffect, true);
});

/** Standalone pasted effects require opt-in while node pastes use ordinary slot rules. */
test("standalone effect paste requires opt-in, including for unknown types, without changing node paste", () => {
  // Arrange: Copy a loaded legacy connection effect.
  const { schema, document } = fixture();
  const model = new DocumentModel(schema, document);
  const legacy = model.copy({ targets: [block("legacy")] });

  // Act and assert: Reject legacy and unknown effects as new connection attachments.
  assert.equal(canPasteBlocks(model.schema, model.document, connection("edge"), "effects", legacy.blocks), false);
  assertDenied(model, () =>
    model.transact("Paste legacy as new effect", (draft) => draft.paste(legacy, { owner: connection("edge"), slot: "effects" })),
  );
  assertDenied(model, () =>
    model.transact("Paste unknown effect", (draft) =>
      draft.paste(clipboard([effect("unknown-copy", "unknown")]), { owner: connection("edge"), slot: "effects" }),
    ),
  );

  // Act and assert: Reuse the legacy block on a node and allow a fresh opted-in effect.
  assert.equal(
    model.transact("Paste node content", (draft) => draft.paste(legacy, { owner: node("a"), slot: "notes" })).kind,
    "accepted",
  );
  assert.equal(model.document.nodes[0].blocks.notes[0].type, "note");
  assert.equal(
    model.transact("Paste opted-in effect", (draft) =>
      draft.paste(clipboard([effect("copy", "allowed")]), { owner: connection("edge"), slot: "effects" }),
    ).kind,
    "accepted",
  );
});

/** Changing a block type checks effect opt-in for connection owners only. */
test("retyping a connection-owned block requires opt-in; node retyping remains ordinary slot use", () => {
  // Arrange: Use a legacy connection effect and a node block.
  const { schema, document } = fixture();
  document.nodes[0].blocks.notes = [effect("node-component", "allowed")];

  const model = new DocumentModel(schema, document);

  // Act and assert: Reject a node-only type for the effect, then accept an opted-in type.
  assertDenied(model, () => model.transact("Retype as node-only", (draft) => draft.changeType(block("legacy"), "denied")));
  assert.equal(model.transact("Retype as effect", (draft) => draft.changeType(block("legacy"), "allowed")).kind, "accepted");
  assert.equal(model.document.connections[0].blocks.effects[0].id, "legacy");
  assert.equal(model.undo(), true);
  assert.equal(model.document.connections[0].blocks.effects[0].type, "note");

  // Act and assert: Allow node retyping under its slot rules.
  assert.equal(
    model.transact("Retype node component", (draft) => draft.changeType(block("node-component"), "denied")).kind,
    "accepted",
  );
});

/** Moving a legacy effect to a new owner or slot counts as a new attachment. */
test("moving an authored block to a different connection owner or slot is a new attachment", () => {
  for (const destination of ["owner", "slot"]) {
    // Arrange: Provide a second connection and preserve the block identity.
    const { schema, document } = fixture();
    document.connections.push({ ...structuredClone(document.connections[0]), id: "other", blocks: { effects: [] } });

    const model = new DocumentModel(schema, document);
    const candidate = structuredClone(document);
    const [existing] = candidate.connections[0].blocks.effects.splice(0, 1);

    // Act: Move the existing block to a different owner or slot.
    if (destination === "owner") {
      candidate.connections[1].blocks.effects.push(existing);
    } else {
      candidate.connections[0].blocks.alternate = [existing];
    }

    // Act and assert: Reject the move until the type opts into new effects.
    assertDenied(model, () => model.propose("Retarget legacy block", candidate));

    schema.blocks[0].allowAsEffect = true;
    assert.equal(new DocumentModel(schema, document).propose("Retarget opted-in effect", candidate).kind, "accepted");
  }
});

/** Reusing an owner ID cannot turn node blocks into grandfathered effects. */
test("reusing a node identity as a connection cannot disguise its blocks as existing effects", () => {
  // Arrange: Give the original node a block that cannot be a new effect.
  const { schema, document } = fixture();
  document.nodes[0].blocks.effects = [effect("node-only", "denied")];

  const model = new DocumentModel(schema, document);
  const candidate = structuredClone(document);
  // Act: Replace the node with a connection using the same ID.
  candidate.nodes = candidate.nodes.filter((item) => item.id !== "a");
  candidate.connections = [
    {
      id: "a",
      type: "link",
      source: { nodeId: "b", portId: "out" },
      target: { nodeId: "c", portId: "in" },
      values: {},
      blocks: structuredClone(document.nodes[0].blocks),
    },
  ];

  // Act and assert: Reject the new connection effect despite the matching IDs.
  assertDenied(model, () => model.propose("Repurpose owner identity", candidate));
});

/** Clipboard ownership retains the authored kind when opaque fields resemble another entity. */
test("copied owner baselines keep their kind even when unknown node members resemble a connection", () => {
  // Arrange: Give copied nodes opaque connection-shaped members.
  const { schema, document } = fixture();
  document.nodes[0].blocks.effects = [effect("node-only", "denied")];
  document.nodes[0].source = { future: "opaque source data" };
  document.nodes[0].target = { future: "opaque target data" };

  const model = new DocumentModel(schema, document);
  const copied = model.copy(selectedNodes);

  // Act and assert: Reject repurposing the copied node as a connection with an ineligible effect.
  assertDenied(model, () =>
    model.transact("Repurpose copied node", (draft) => {
      const pasted = draft.paste(copied);
      const copiedNodeId = pasted.targets.find((target) => target.kind === "node").id;
      const candidate = structuredClone(draft.snapshot.document);
      const copiedNode = candidate.nodes.find((item) => item.id === copiedNodeId);
      const pastedConnectionIds = new Set(
        pasted.targets.filter((target) => target.kind === "connection").map((target) => target.id),
      );

      candidate.nodes = candidate.nodes.filter((item) => item.id !== copiedNodeId);
      candidate.connections = candidate.connections.filter((item) => !pastedConnectionIds.has(item.id));
      candidate.connections.push({
        id: copiedNodeId,
        type: "link",
        source: { nodeId: "a", portId: "out" },
        target: { nodeId: "b", portId: "in" },
        values: {},
        blocks: copiedNode.blocks,
      });

      draft.replace(candidate);
    }),
  );
});

/** External proposals cannot attach effects to unknown owners or undeclared slots. */
test("new effects still require declared slots and owner definitions when proposed externally", () => {
  for (const location of ["unknown-slot", "unknown-owner"]) {
    // Arrange: Create a candidate from the authored document.
    const { schema, document } = fixture();
    const model = new DocumentModel(schema, document);
    const candidate = structuredClone(document);

    // Act: Attach a permitted effect in an undeclared destination.
    if (location === "unknown-slot") {
      candidate.connections[0].blocks.future = [effect("new-effect", "allowed")];
    } else {
      candidate.connections.push({
        ...structuredClone(document.connections[0]),
        id: "future-edge",
        type: "future",
        blocks: { effects: [effect("new-effect", "allowed")] },
      });
    }

    // Act and assert: Reject the candidate at the normal slot boundary.
    assertDenied(model, () => model.propose("Undeclared effect location", candidate), "unknown-slot");
  }
});

/** Loaded legacy effects retain editing, reordering and history support. */
test("legacy effects remain editable, reorderable, removable and redirectable with history", () => {
  // Arrange: Load known and unknown legacy effects.
  const { schema, document } = fixture();
  document.connections[0].blocks.effects.push(
    effect("legacy-false", "denied"),
    effect("legacy-unknown", "unknown", { opaque: [true, null] }),
  );
  schema.connections[0].blockSlots[0].allowedTypes = [];
  schema.connections[0].blockSlots[0].maxItems = 0;

  const model = new DocumentModel(schema, document);
  const initial = model.document;

  // Act: Edit, reorder and remove effects and redirect their connection.
  model.transact("Edit legacy", (draft) => draft.set(block("legacy"), ["values", "message"], "Still editable"));
  model.transact("Reorder legacy", (draft) => draft.moveBlock("legacy-unknown", 0));
  model.transact("Redirect existing route", (draft) =>
    draft.setEndpoints("edge", { nodeId: "a", portId: "out" }, { nodeId: "c", portId: "in" }),
  );
  model.transact("Remove legacy", (draft) => draft.remove(block("legacy-false")));
  // Assert: The edits preserve remaining effects, and undo restores the exact authored document.
  assert.deepEqual(
    model.document.connections[0].blocks.effects.map((item) => item.id),
    ["legacy-unknown", "legacy"],
  );

  for (let index = 0; index < 4; ++index) {
    assert.equal(model.undo(), true);
  }
  assert.equal(model.document, initial);

  for (let index = 0; index < 4; ++index) {
    assert.equal(model.redo(), true);
  }
  assert.deepEqual(model.document.connections[0].blocks.effects[0].values, { opaque: [true, null] });
});

/** A copied authored subgraph preserves legacy effects and opaque slots. */
test("whole copied subgraphs preserve legacy and unknown effects, including unfamiliar slots", () => {
  // Arrange: Include loaded known and unknown effects in the clipboard.
  const { schema, document } = fixture();
  document.connections[0].blocks.effects.push(effect("legacy-false", "denied"));
  document.connections[0].blocks.future = [effect("future-effect", "unknown", { nested: ["retained", null] })];
  schema.connections[0].blockSlots = [];

  const model = new DocumentModel(schema, document);
  const initial = model.document;
  const copied = model.copy(selectedNodes);

  // Act: Paste the graph with a position offset.
  model.transact("Copy authored subgraph", (draft) => draft.paste(copied, { offset: { x: 300, y: 40 } }));
  const pasted = model.document.connections.find((item) => item.id !== "edge");

  // Assert: Preserve the authored effect payloads and remap their identities.
  assert.deepEqual(
    pasted.blocks.effects.map((item) => [item.type, item.values]),
    document.connections[0].blocks.effects.map((item) => [item.type, item.values]),
  );
  assert.deepEqual(pasted.blocks.future[0].values, { nested: ["retained", null] });
  assert.notEqual(pasted.blocks.future[0].id, "future-effect");

  assert.equal(model.undo(), true);
  assert.equal(model.document, initial);
  assert.equal(model.redo(), true);
  assert.equal(model.document.connections[1], pasted);
});
