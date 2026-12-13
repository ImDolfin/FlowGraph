import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel } from "@flowgraph/editor";
import { schema, document } from "./fixtures/consumer/workspace.mjs";

/** A document rename rescoping instance rules preserves authored data through history. */
test("explicit document rename preserves content and scoped rules through undo and redo", () => {
  // Arrange: Use document-scoped rules and opaque authored extensions.
  const catalog = { ...schema, instanceRules: { documentId: document.id, nodes: {} } };
  const original = structuredClone(document);
  original.extensions = { future: { marker: 7 } };
  const model = new DocumentModel(catalog, original);
  // Act and assert: Rename and trim the new identity while preserving payload and rule scope.
  assert.equal(model.transact("Rename document", (draft) => draft.renameDocument(" renamed ")).kind, "accepted");
  assert.equal(model.snapshot.document.id, "renamed");
  assert.equal(model.snapshot.schema.instanceRules.documentId, "renamed");
  assert.deepEqual(model.snapshot.document, { ...original, id: "renamed" });
  // Act and assert: Undo and redo restore the appropriate identity and scoped rules.
  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot.document, original);
  assert.equal(model.snapshot.schema.instanceRules.documentId, document.id);
  assert.equal(model.redo(), true);
  assert.equal(model.snapshot.document.id, "renamed");
});

/** An atomic rename retains instance-only slots for new and pasted blocks. */
test("instance-only slots remain available to block creation and paste during rename", () => {
  // Arrange: Add a slot defined only for the initial document ID.
  const slot = "instance-only";
  const owner = { kind: "node", id: "a" };
  const catalog = structuredClone(schema);
  catalog.instanceRules.nodes.a.blockSlots.push({ id: slot, label: "Instance only", allowedTypes: ["note"] });
  const startingCatalog = structuredClone(catalog);

  // Act and assert: Exercise both transaction orders to keep creation and paste valid across the rename.
  for (const renameFirst of [true, false]) {
    const model = new DocumentModel(catalog, document, {
      policy: {
        evaluate(proposal) {
          assert.equal(proposal.before.id, document.id);
          assert.equal(proposal.proposed.id, "renamed");
          assert.deepEqual(proposal.schema, startingCatalog);
          return { kind: "accept", document: proposal.proposed };
        },
      },
    });
    const clipboard = model.copy({ targets: [{ kind: "block", id: "audit-1" }] });
    assert.equal(
      model.transact("Rename and add blocks", (draft) => {
        if (renameFirst) {
          draft.renameDocument("renamed");
        }

        draft.createBlock(owner, slot, "note", { id: "added" });
        draft.paste(clipboard, { owner, slot });

        if (!renameFirst) {
          draft.renameDocument("renamed");
        }
      }).kind,
      "accepted",
    );

    const after = model.snapshot;
    assert.deepEqual(
      after.document.nodes[0].blocks[slot].map((block) => block.values.message),
      [null, "Record"],
    );
    assert.equal(after.schema.instanceRules.documentId, "renamed");
    assert.equal(model.undo(), true);
    assert.deepEqual(model.document, document);
    assert.deepEqual(model.schema, startingCatalog);
    assert.equal(model.redo(), true);
    assert.deepEqual(model.document, after.document);
    assert.deepEqual(model.schema, after.schema);
  }

  // Assert: The caller's catalog remains unchanged.
  assert.deepEqual(catalog, startingCatalog);
});

/** Explicit document identity edits protect element IDs and reject invalid renames. */
test("identity field edits remain explicit while element identities and invalid renames are protected", () => {
  // Arrange: Create a model using the authored identity fields.
  const model = new DocumentModel(schema, document);
  // Act: Rename the document using its writable identity field.
  model.transact("Edit identity", (draft) => draft.set({ kind: "document" }, ["id"], "field-renamed"));
  // Assert: The new identity becomes the authored document ID.
  assert.equal(model.snapshot.document.id, "field-renamed");
  const before = model.snapshot;
  // Act and assert: Reject invalid identity writes and leave the accepted snapshot intact.
  for (const edit of [
    (draft) => draft.renameDocument("   "),
    (draft) => draft.set({ kind: "document" }, ["id"], null),
    (draft) => draft.unset({ kind: "document" }, ["id"]),
    (draft) => draft.set({ kind: "node", id: document.nodes[0].id }, ["id"], "changed-node"),
  ]) {
    assert.throws(() => model.transact("Invalid identity", edit));
    assert.deepEqual(model.snapshot, before);
  }
  // Act and assert: Reject implicit identity changes through proposals and writes to a read-only identity.
  assert.throws(() => model.propose("Different action document", { ...model.snapshot.document, id: "unrequested" }));
  const locked = new DocumentModel(
    {
      ...schema,
      fields: [
        ...schema.fields,
        { id: "identity", label: "ID", binding: ["id"], control: "text", value: { type: "string" }, readOnly: true },
      ],
    },
    document,
  );
  assert.throws(() => locked.transact("Readonly identity", (draft) => draft.renameDocument("changed")), /read-only/);
});

/** Document identity changes require explicit intent and policy acceptance. */
test("rename uses policy and unrelated edits cannot acquire a different identity from policy", () => {
  // Arrange: Use policy that can reject or try to alter a proposed identity.
  let reject = true;
  const model = new DocumentModel(schema, document, {
    policy: {
      evaluate: (proposal) =>
        reject
          ? { kind: "reject", diagnostics: [{ code: "identity", severity: "error", message: "Identity rejected" }] }
          : { kind: "accept", document: { ...proposal.proposed, id: "unrequested" } },
    },
  });
  // Act and assert: Reject an explicit rename without allocating history.
  assert.equal(model.transact("Rename", (draft) => draft.renameDocument("requested")).kind, "rejected");
  assert.equal(model.canUndo, false);
  // Act: Allow policy to return a different identity during a separate edit.
  reject = false;
  // Act and assert: Reject the unexpected rename and keep the original document.
  assert.throws(
    () => model.transact("Other edit", (draft) => draft.set({ kind: "document" }, ["values", "note"], "changed")),
    /explicit rename/,
  );
  assert.deepEqual(model.snapshot.document, document);
});
