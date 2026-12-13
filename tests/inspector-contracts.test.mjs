import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { createEditor } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const target = { kind: "node", id: "a" };
const gate = { source: "target", path: ["values", "gate"] };
const field = (id, extra = {}) => ({
  id,
  label: id,
  binding: ["values", id],
  control: "json",
  value: { type: "any" },
  ...extra,
});

/** Evaluates inspector conditions against exact JSON types and structurally equal values. */
test("inspector visibility distinguishes missing, null, typed and structurally equal values", (t) => {
  // Arrange.
  const { schema, document } = editingFixture();
  const unknown = [{ name: "FutureMetadata", values: { retained: [null, "value"] } }];
  schema.nodes[0].fields = [
    field("gate", { metadata: unknown }),
    field("null", { visibleWhen: { kind: "compare", input: gate, operator: "equals", value: null } }),
    field("present", { visibleWhen: { kind: "compare", input: gate, operator: "exists" } }),
    field("typed", { visibleWhen: { kind: "compare", input: gate, operator: "equals", value: 1 } }),
    field("structured", { visibleWhen: { kind: "compare", input: gate, operator: "equals", value: { a: 1, b: [2] } } }),
  ];
  const editor = createEditor({ schema, document });
  // Act.
  t.after(() => editor.dispose());
  const inspector = editor.openInspector({ elementTarget: target });
  const visible = (id) => inspector.capture().fields.find(({ field }) => field.id === id).visible;

  // A missing binding fails both conditions. Explicit null satisfies equality and existence.
  // Assert.
  assert.equal(visible("null"), false);
  assert.equal(visible("present"), false);
  inspector.commit("gate", null);
  assert.equal(visible("null"), true);
  assert.equal(visible("present"), true);

  // Equality distinguishes the numeric value from its string representation.
  inspector.commit("gate", "1");
  assert.equal(visible("typed"), false);
  inspector.commit("gate", 1);
  assert.equal(visible("typed"), true);

  // Object key order leaves structural equality intact and unknown metadata is retained.
  inspector.commit("gate", { b: [2], a: 1 });
  assert.equal(visible("structured"), true);
  assert.deepEqual(editor.model.schema.nodes[0].fields[0].metadata, unknown);
});

/** Protects option ownership and stale-result retirement when context changes without changing request data. */
test("inspector options isolate provider mutations and retire ignored-abort results for changed context", async (t) => {
  // Arrange.
  const { schema, document } = editingFixture();
  const payload = { nested: [1] };
  schema.operations = [{ id: "lookup", effect: "read", request: { type: "any" }, response: { type: "any" } }];
  schema.nodes[0].fields = [
    field("choice", {
      control: "select",
      options: {
        kind: "operation",
        operation: { operationId: "lookup", request: { source: "literal", value: payload } },
        items: ["rows"],
        value: ["id"],
        label: ["label"],
      },
    }),
  ];
  const calls = [];
  const editor = createEditor({
    schema,
    document,
    dataOptions: {
      load(call, signal) {
        const pending = Promise.withResolvers();
        calls.push({ call, signal, ...pending });
        call.request.nested.push(2);
        return pending.promise;
      },
    },
  });
  // Act.
  t.after(() => editor.dispose());
  const inspector = editor.openInspector({ elementTarget: target });

  // Change selection and authored state while providers for the earlier contexts are pending.
  // Assert.
  const first = assert.rejects(inspector.loadOptions("choice"), { name: "AbortError" });
  await setImmediate();
  editor.model.select({ targets: [target], primary: target });
  const second = assert.rejects(inspector.loadOptions("choice"), { name: "AbortError" });
  await setImmediate();
  editor.model.transact("Unrelated edit", (draft) => draft.set({ kind: "document" }, ["values", "changed"], true));
  const current = inspector.loadOptions("choice");
  await setImmediate();
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(calls[1].signal.aborted, true);
  assert.deepEqual(payload, { nested: [1] });
  assert.deepEqual(calls[0].call.context.selection.targets, []);
  assert.deepEqual(calls[1].call.context.selection.primary, target);
  assert.notEqual(calls[1].call.context.changeId, calls[2].call.context.changeId);

  // Results and failures from providers that ignored cancellation leave current choices intact.
  calls[2].resolve({ rows: [{ id: "current", label: "Current" }] });
  assert.deepEqual(await current, [{ value: "current", label: "Current" }]);
  calls[0].resolve({ rows: [{ id: "obsolete", label: "Obsolete" }] });
  calls[1].reject(new Error("Late failure"));
  await Promise.all([first, second]);
  assert.deepEqual(inspector.peekOptions("choice"), [{ value: "current", label: "Current" }]);
});
