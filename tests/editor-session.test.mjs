import assert from "node:assert/strict";
import test from "node:test";
import { createEditor } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

/** Declares a generated panel that can receive observed values. */
function panel(id) {
  return { id, kind: "custom", title: id, fields: [], reads: [], lists: [], actions: [] };
}

/** A diagnostics update during frame delivery leaves the remaining panel observations eligible for publication. */
test("reentrant diagnostics preserve the whole observation frame across open panels", (t) => {
  // Arrange.
  const { schema, document } = editingFixture();
  schema.panels = [panel("one"), panel("two")];
  let send;
  const editor = createEditor({
    schema,
    document,
    observations: {
      subscribe(_id, publish) {
        send = publish;
        return () => undefined;
      },
    },
  });
  // Act.
  t.after(() => editor.dispose());
  const first = editor.panel("one");
  const second = editor.panel("two");
  first.subscribe(() => editor.feedback.setDiagnostics([{ severity: "info", code: "ok", message: "Ready" }]));

  // The first panel publishes diagnostics synchronously during delivery of the observation frame.
  send({ documentId: document.id, sequence: 1, annotations: [], panels: { one: { n: 1 }, two: { n: 2 } } });

  // Assert.
  assert.deepEqual(first.snapshot.state.observation, { n: 1 });
  assert.deepEqual(second.snapshot.state.observation, { n: 2 });
  assert.equal(editor.feedback.snapshot.diagnostics[0].code, "ok");

  // A later frame can still clear an omitted panel without affecting history.
  send({ documentId: document.id, sequence: 2, annotations: [], panels: { one: { n: 3 } } });
  assert.deepEqual(second.snapshot.state.observation, {});
  assert.equal(editor.model.canUndo, false);
});

/** The session owns panel handles, inspector captures and observation callbacks through disposal. */
test("session disposal retires panel handles, inspector captures and the observation subscription", (t) => {
  // Arrange.
  const { schema, document } = editingFixture();
  schema.panels = [panel("details")];
  let cleaned = 0;
  let send;
  let signal;
  const editor = createEditor({
    schema,
    document,
    observations: {
      subscribe(_id, publish, cancellation) {
        send = publish;
        signal = cancellation;
        return () => {
          cleaned++;
        };
      },
    },
  });
  // Act.
  t.after(() => editor.dispose());
  const inspector = editor.openInspector();
  const capture = inspector.capture();
  const first = editor.panel("details");
  const same = editor.panel("details");

  // Closing a panel retires its handle. Reopening creates a new handle in the same session.
  editor.closePanel("details");
  const second = editor.panel("details");

  // Assert.
  assert.equal(same, first);
  assert.equal(first.isDisposed, true);
  assert.notEqual(second, first);

  // A disposed session ignores a late frame and releases each owned resource once.
  editor.dispose();
  editor.dispose();
  send({ documentId: document.id, sequence: 1, annotations: [], panels: { details: { late: true } } });

  assert.deepEqual(editor.feedback.snapshot.panels, {});
  assert.equal(signal.aborted, true);
  assert.equal(cleaned, 1);
  assert.equal(second.isDisposed, true);
  assert.equal(inspector.isCurrent(capture), false);
  assert.throws(() => editor.openInspector(), /disposed/);
});
