import assert from "node:assert/strict";
import test from "node:test";
import { createEditor } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const frame = (documentId, sequence, panels) => ({
  documentId,
  sequence,
  annotations: [],
  ...(panels === undefined ? {} : { panels }),
});

/** Creates an editor and records its provider subscriptions. */
function setup(t, onSubscribe) {
  const subscriptions = [];
  const { schema, document } = editingFixture();
  const editor = createEditor({
    schema,
    document,
    observations: {
      subscribe(documentId, publish, signal) {
        const entry = { documentId, publish, signal, cleanups: 0 };
        subscriptions.push(entry);
        onSubscribe?.(entry);
        return () => {
          entry.cleanups++;
        };
      },
    },
  });
  t.after(() => editor.dispose());
  return { editor, subscriptions, id: document.id };
}

/** Observation snapshots stay outside authored history and omitted panel data replaces earlier observations. */
test("observation frames stay detached during authored edits and omitted panels clear feedback", (t) => {
  // Arrange.
  const { editor, subscriptions, id } = setup(t);
  const { publish } = subscriptions[0];
  const snapshot = frame(id, 0, { summary: { count: 1 } });

  // Mutate the provider's frame after publication to check it was detached.
  publish(snapshot);
  snapshot.panels.summary.count = 8;
  assert.equal(editor.feedback.snapshot.panels.summary.count, 1);
  assert.equal(editor.model.canUndo, false);

  // An authored edit retains the subscription. A later frame clears its omitted panels.
  // Act.
  editor.model.transact("Edit board", (draft) => draft.set({ kind: "document" }, ["values", "note"], "Authored"));
  // Assert.
  assert.equal(subscriptions.length, 1);
  publish(frame(id, 1));
  assert.deepEqual(editor.feedback.snapshot.panels, {});
  assert.deepEqual(editor.model.document.values, { note: "Authored" });
});

/** Observation sequence and callback lifetimes follow the document identity. */
test("observation subscriptions retire on document rename and reset their sequence", (t) => {
  // Arrange.
  const { editor, subscriptions, id } = setup(t);
  const first = subscriptions[0];
  // Act.
  first.publish(frame(id, 5, { summary: { count: 5 } }));

  // Renaming ends the previous subscription and clears its feedback.
  editor.model.transact("Rename board", (draft) => draft.renameDocument("renamed"));
  // Assert.
  assert.equal(first.signal.aborted, true);
  assert.equal(first.cleanups, 1);
  assert.deepEqual(editor.feedback.snapshot.panels, {});

  const second = subscriptions[1];
  assert.equal(second.documentId, "renamed");

  // The retired callback cannot publish for either the old or the new ID.
  first.publish(frame(id, 100, { summary: { count: 100 } }));
  first.publish(frame(second.documentId, 100, { summary: { count: 100 } }));
  assert.deepEqual(editor.feedback.snapshot.panels, {});

  // The new provider starts with a fresh sequence.
  second.publish(frame(second.documentId, 0, { summary: { count: 0 } }));
  assert.deepEqual(editor.feedback.snapshot.panels, { summary: { count: 0 } });

  // Disposal is idempotent and stops further publications.
  editor.dispose();
  editor.dispose();
  assert.equal(second.signal.aborted, true);
  assert.equal(second.cleanups, 1);
  second.publish(frame(second.documentId, 1, { summary: { count: 1 } }));
  assert.deepEqual(editor.feedback.snapshot.panels, { summary: { count: 0 } });
});

/** A synchronously delivered initial frame can close its session before subscription setup returns. */
test("disposing during a synchronous initial frame cleans up when the provider returns", (t) => {
  // Arrange.
  const { editor, subscriptions } = setup(t, ({ documentId, publish }) => {
    if (documentId === "renamed") {
      publish(frame(documentId, 0, { summary: { ready: true } }));
    }
  });
  // Act.
  editor.feedback.subscribe(({ panels }) => {
    if (panels.summary?.ready) {
      editor.dispose();
    }
  });

  // The rename publishes the ready frame, and its listener disposes before subscribe returns.
  editor.model.transact("Rename board", (draft) => draft.renameDocument("renamed"));
  // Assert.
  assert.equal(subscriptions[1].signal.aborted, true);
  assert.equal(subscriptions[1].cleanups, 1);
});

/** Only increasing finite sequences for the current document can replace feedback during reentry. */
test("reentrant newer observations prevail over later deliveries with older or invalid sequences", (t) => {
  // Arrange.
  const { editor, subscriptions, id } = setup(t);
  const { publish } = subscriptions[0];
  const publishCount = (sequence, count, documentId = id) => publish(frame(documentId, sequence, { summary: { count } }));
  const counts = [];
  editor.feedback.subscribe(({ panels }) => {
    counts.push(panels.summary.count);
    if (panels.summary.count === 1) {
      publishCount(3, 3);
    }
  });

  // The first frame causes its listener to publish sequence three before returning.
  publishCount(1, 1);

  // Older, duplicate, foreign, and nonfinite sequences must leave the accepted frame intact.
  publishCount(2, 2);
  publishCount(3, 99);
  publishCount(4, 99, "other");
  publishCount(NaN, 99);
  publishCount(Infinity, 99);
  publishCount(4, 4);
  // Act and assert.
  assert.deepEqual(counts, [1, 3, 4]);
  assert.equal(editor.feedback.snapshot.panels.summary.count, 4);
});

/** Malformed observations surface errors without advancing the accepted sequence. */
test("malformed observations report errors and a corrected frame can reuse their sequence", (t) => {
  // Arrange.
  const { editor, subscriptions, id } = setup(t);
  const { publish } = subscriptions[0];
  publish(frame(id, 0, { summary: { count: 1 } }));

  // The invalid JSON frame leaves the previous accepted values visible.
  publish(frame(id, 1, { summary: { callback() {} } }));
  // Act and assert.
  assert.ok(editor.feedback.snapshot.observationError);
  assert.deepEqual(editor.feedback.snapshot.panels, { summary: { count: 1 } });
  publish({ ...frame(id, 1), annotations: null });
  assert.match(editor.feedback.snapshot.observationError, /annotations.*array/);
  assert.deepEqual(editor.feedback.snapshot.panels, { summary: { count: 1 } });

  // A corrected frame reuses the same sequence and clears the error.
  publish(frame(id, 1, { summary: { count: 2 } }));
  assert.equal(editor.feedback.snapshot.observationError, null);
  assert.deepEqual(editor.feedback.snapshot.panels, { summary: { count: 2 } });
});

/** A failed observation subscription reports its host error and rejects late publications. */
test("observation provider failures surface in feedback and abort the failed subscription", (t) => {
  // Arrange.
  const { schema, document } = editingFixture();
  let subscription;
  const editor = createEditor({
    schema,
    document,
    observations: {
      subscribe(id, publish, signal) {
        subscription = { id, publish, signal };
        throw new Error("Disconnected");
      },
    },
  });
  // Act.
  t.after(() => editor.dispose());

  // Assert.
  assert.equal(editor.feedback.snapshot.observationError, "Disconnected");
  assert.equal(subscription.signal.aborted, true);

  // The failed provider still holds the callback but cannot update feedback.
  subscription.publish(frame(subscription.id, 0, { summary: { count: 1 } }));
  assert.deepEqual(editor.feedback.snapshot.panels, {});
});
