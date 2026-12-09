import assert from "node:assert/strict";
import test from "node:test";
import { createEditor } from "../dist/index.js";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

function panel(id) {
  return { id, kind: "custom", title: id, fields: [], reads: [], lists: [], actions: [] };
}

test("reentrant diagnostics preserve the whole observation frame across open panels", () => {
  const { schema, document } = editingFixture();
  schema.panels = [panel("one"), panel("two")];
  let send;
  const editor = createEditor({
    schema, document,
    observations: {
      subscribe(_id, publish) {
        send = publish;
        return () => undefined;
      },
    },
  });
  try {
    const first = editor.panel("one");
    const second = editor.panel("two");
    first.subscribe(() => editor.feedback.setDiagnostics([{ severity: "info", code: "ok", message: "Ready" }]));
    send({ documentId: document.id, sequence: 1, annotations: [], panels: { one: { n: 1 }, two: { n: 2 } } });
    assert.deepEqual(first.snapshot.state.observation, { n: 1 });
    assert.deepEqual(second.snapshot.state.observation, { n: 2 });
    assert.equal(editor.feedback.snapshot.diagnostics[0].code, "ok");
    send({ documentId: document.id, sequence: 2, annotations: [], panels: { one: { n: 3 } } });
    assert.deepEqual(second.snapshot.state.observation, {});
    assert.equal(editor.model.canUndo, false);
  } finally {
    editor.dispose();
  }
});

test("session disposal retires panel handles, inspector captures and the observation subscription", () => {
  const { schema, document } = editingFixture();
  schema.panels = [panel("details")];
  let cleaned = 0;
  let send;
  let signal;
  const editor = createEditor({
    schema, document,
    observations: {
      subscribe(_id, publish, cancellation) {
        send = publish;
        signal = cancellation;
        return () => { cleaned++; };
      },
    },
  });
  const inspector = editor.openInspector();
  const capture = inspector.capture();
  const first = editor.panel("details");
  editor.closePanel("details");
  assert.equal(first.isDisposed, true);
  const second = editor.panel("details");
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
