import assert from "node:assert/strict";
import test from "node:test";
import { createEditor, createFieldMetadataRegistry } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const any = { type: "any" };

/** Binds an operation to a literal request. */
function operation(operationId, value) {
  return { operationId, request: { source: "literal", value } };
}

/** Creates a generated panel with the specified behavior. */
function panel(id, declaration) {
  return { id, kind: "custom", title: id, fields: [], reads: [], lists: [], actions: [], ...declaration };
}

/** Creates a document and schema with the operations used by both reentry scenarios. */
function fixture(panels) {
  const { schema, document } = editingFixture();
  schema.operations = [
    { id: "search", effect: "read", request: any, response: any },
    { id: "execute", effect: "command", request: any, response: any },
  ];
  schema.panels = panels;
  return { schema, document };
}

/** A schema edit retires removed operations before an abort listener can open another panel. */
test("an abort callback cannot open reads or invoke a removed action from another panel's obsolete schema", async (t) => {
  // Arrange.
  const commands = [];
  const reads = [];
  const pending = Promise.withResolvers();
  let signal;
  let reentered = false;
  let reentrantAction;
  const editor = createEditor({
    ...fixture([
      panel("first", { actions: [{ id: "start", label: "Start", operation: operation("execute", "start") }] }),
      panel("second", {
        reads: [{ id: "obsolete", operation: operation("search", "obsolete"), refresh: ["open"] }],
        actions: [{ id: "removed", label: "Removed", operation: operation("execute", "removed") }],
      }),
    ]),
    documentOptions: {
      policy: {
        evaluate: ({ schema, proposed }) => ({
          kind: "accept",
          document: proposed,
          schema: {
            ...schema,
            panels: schema.panels.map((definition) =>
              definition.id === "second" ? { ...definition, reads: [], actions: [] } : definition,
            ),
          },
        }),
      },
    },
    operations: {
      async invoke(call) {
        reads.push(call.request);
        return null;
      },
    },
    actions: {
      async execute(call, cancellation) {
        commands.push(call.request);
        if (call.request === "start") {
          signal = cancellation;
          return pending.promise;
        }

        return { value: null };
      },
    },
  });
  // Act.
  t.after(() => editor.dispose());

  const first = editor.panel("first");
  const second = editor.panel("second");
  first.setVisible(true);

  // The first command's abort callback immediately tries the old operations on the other panel.
  const action = first.runAction("start");
  signal.addEventListener(
    "abort",
    () => {
      reentered = true;
      second.setVisible(true);
      reentrantAction = second.runAction("removed");
    },
    { once: true },
  );

  editor.model.transact("Remove panel operations", (draft) => draft.set({ kind: "document" }, ["values", "edited"], true));
  pending.resolve({ value: null });
  await action;
  await reentrantAction;

  // Assert.
  assert.equal(signal.aborted, true);
  assert.equal(reentered, true);
  assert.deepEqual(editor.model.schema.panels[1].actions, []);
  assert.deepEqual(commands, ["start"]);
  assert.deepEqual(reads, []);
});

/** Updates the primary selection used by the panel's metadata predicate. */
function selectNode(editor, id) {
  const target = { kind: "node", id };
  editor.model.select({ targets: [target], primary: target });
}

for (const change of ["schema", "selection"]) {
  /** Rechecks the action's context after a host metadata predicate changes it synchronously. */
  test(`a metadata predicate changing ${change} cannot dispatch an obsolete field-bound action`, async (t) => {
    // Arrange.
    let editor;
    let reentered = false;
    const commands = [];
    // Act.
    const metadataHints = createFieldMetadataRegistry([
      {
        name: "EditWhileEvaluating",
        scopes: ["field"],
        enabled(_entry, { context }) {
          if (reentered) {
            return context.selection.primary?.id === "a";
          }

          reentered = true;
          if (change === "schema") {
            editor.model.transact("Remove action", (draft) => draft.set({ kind: "document" }, ["values", "edited"], true));
          } else {
            selectNode(editor, "b");
          }

          return true;
        },
      },
    ]);
    editor = createEditor({
      ...fixture([
        panel("main", {
          fields: [
            {
              id: "input",
              label: "Input",
              binding: ["values", "input"],
              control: "text",
              value: any,
              metadata: [{ name: "EditWhileEvaluating", values: {} }],
            },
          ],
          actions: [{ id: "submit", label: "Submit", fieldId: "input", operation: operation("execute", "submit") }],
        }),
      ]),
      metadataHints,
      documentOptions: {
        policy: {
          evaluate: ({ schema, proposed }) => ({
            kind: "accept",
            document: proposed,
            schema: { ...schema, panels: [{ ...schema.panels[0], actions: [] }] },
          }),
        },
      },
      actions: {
        async execute(call) {
          commands.push(call.request);
          return { value: null };
        },
      },
    });
    t.after(() => editor.dispose());

    selectNode(editor, "a");
    const runtime = editor.panel("main");
    runtime.setVisible(true);

    // The predicate changes the context during the dispatch attempt.
    await runtime.runAction("submit");

    // Assert.
    assert.equal(reentered, true);
    assert.equal(runtime.actionEnabled("submit"), false);
    assert.deepEqual(commands, []);
  });
}
