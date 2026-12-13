import assert from "node:assert/strict";
import test from "node:test";
import { createEditor } from "@flowgraph/editor";
import { inspectorFixture } from "./fixtures/consumer/inspector-data.mjs";

const first = { kind: "node", id: "a" };
const second = { kind: "node", id: "b" };
const literal = (value) => ({ source: "literal", value });
const toggleGroup = { name: "ToggleGroup", values: { groupId: "Options", toggleMember: "enabled" } };
const targetPath = (...path) => ({ source: "target", path });
const deferred = () => Promise.withResolvers();

/** Wraps an edited field and resets its dependent in one undoable change. */
test("headless field edits apply bounds and dependent resets atomically", (t) => {
  // Arrange.
  const { schema, document } = inspectorFixture();
  const fields = schema.nodes[0].fields;
  const count = fields.find((field) => field.id === "count");
  count.metadata = [{ name: "Wrap", values: { minimum: 0, maximum: 10 } }];
  const dependent = fields.find((field) => field.id === "object");
  dependent.dependsOn = ["count"];
  const editor = createEditor({ schema, document });
  // Act.
  t.after(() => editor.dispose());
  const inspector = editor.openInspector({ elementTarget: first });
  const initial = inspector.capture();

  const edit = inspector.commit("count", 12, initial);

  const { values } = editor.model.document.nodes[0];
  // Assert.
  assert.equal(edit.kind, "accepted");
  assert.equal(values.count, 2);
  assert.deepEqual(values.object, { nested: [1, null] });
  assert.equal(inspector.commit("count", 8, initial), undefined);

  // Undo restores both values from the same history entry.
  editor.model.undo();
  const restored = editor.model.document.nodes[0].values;
  assert.equal(restored.count, document.nodes[0].values.count);
  assert.deepEqual(restored.object, { nested: [9] });
});

/** Applies inspector visibility and group editability to both edits and resets. */
test("headless field groups block hidden or disabled edits until controls become available", (t) => {
  // Arrange.
  const { schema, document } = inspectorFixture();
  const fields = schema.nodes[0].fields;
  fields.find((field) => field.id === "count").metadata = [toggleGroup];
  fields.find((field) => field.id === "object").dependsOn = ["count"];
  fields.find((field) => field.id === "conditional").metadata = [
    { name: "HideIfGroup", values: { groupId: "Conditional", condition: "enabled" } },
  ];
  const editor = createEditor({ schema, document });
  // Act.
  t.after(() => editor.dispose());
  const inspector = editor.openInspector({ elementTarget: first });
  const initial = inspector.capture();

  const hiddenEdit = inspector.commit("conditional", "ignored", initial);
  inspector.commit("enabled", false);
  const disabledReset = inspector.reset("count");
  const disabledEdit = inspector.commit("count", 5, undefined, "Options");

  // Assert.
  assert.equal(initial.fields.find(({ field }) => field.id === "conditional").visible, false);
  assert.equal(hiddenEdit, undefined);
  assert.equal(disabledReset, undefined);
  assert.equal(disabledEdit, undefined);

  // The group toggle can enable its fields. Reset now removes the count and applies the dependent default.
  const toggle = inspector.commit("enabled", true, undefined, "Options");
  const reset = inspector.reset("count");

  const { values } = editor.model.document.nodes[0];
  assert.equal(toggle.kind, "accepted");
  assert.equal(reset.kind, "accepted");
  assert.equal(Object.hasOwn(values, "count"), false);
  assert.deepEqual(values.object, { nested: [1, null] });
});

/** Resolves the selected or explicit inspector target while preserving unsupported authored data. */
test("headless inspector targets resolve documents, nested blocks and unknown nodes", (t) => {
  // Arrange.
  const { schema, document } = inspectorFixture();
  const editor = createEditor({ schema, document });
  // Act.
  t.after(() => editor.dispose());
  const inspector = editor.openInspector();
  const before = inspector.capture();

  editor.model.select({ targets: [first], primary: first });
  const selected = inspector.capture();
  inspector.setTarget({ kind: "block", id: "part-a" });
  const block = inspector.capture();
  inspector.setTarget({ kind: "node", id: "foreign" });
  const unknown = inspector.capture();

  // Assert.
  assert.equal(before.resolved.target.kind, "document");
  assert.deepEqual(selected.resolved.target, first);
  assert.equal(block.fields[0].binding.value, "Node detail");
  assert.equal(unknown.resolved.unknown, true);
  assert.equal(unknown.resolved.entity.foreign.retained, true);
});

/** Shares option data across fields and discards results from the previous inspector target. */
test("headless option reads share raw data and retire when the selected target changes", async (t) => {
  // Arrange.
  const { schema, document, field } = inspectorFixture();
  const options = {
    kind: "operation",
    operation: { operationId: "choices", request: targetPath("values", "Title") },
    items: ["rows"],
    value: ["id"],
    label: ["title"],
  };
  schema.nodes[0].fields.push(
    field("choice-one", "select", { value: { type: "any" }, options }),
    field("choice-two", "select", { value: { type: "any" }, options: { ...options, value: ["title"], label: ["id"] } }),
  );
  const calls = [];
  const dataOptions = {
    load(call, signal) {
      const read = deferred();
      calls.push({ call, signal, read });
      return read.promise;
    },
  };
  const editor = createEditor({ schema, document, dataOptions });
  // Act.
  t.after(() => editor.dispose());
  const inspector = editor.openInspector({ elementTarget: first });

  // Change targets while the first provider call is pending. Both fields share the replacement call.
  const old = inspector.loadOptions("choice-one");
  await Promise.resolve();
  inspector.setTarget(second);
  const one = inspector.loadOptions("choice-one");
  const two = inspector.loadOptions("choice-two");
  await Promise.resolve();
  // Assert.
  assert.deepEqual(
    calls.map(({ call }) => call.request),
    ["Initial", "Second"],
  );
  assert.equal(calls[0].signal.aborted, true);
  calls[0].read.resolve({ rows: [{ id: "obsolete", title: "Obsolete" }] });
  calls[1].read.resolve({ rows: [{ id: 2, title: "Current" }] });
  await assert.rejects(old, { name: "AbortError" });
  assert.deepEqual(await one, [{ value: 2, label: "Current" }]);
  assert.deepEqual(await two, [{ value: "Current", label: "2" }]);
  assert.deepEqual(inspector.peekOptions("choice-one"), [{ value: 2, label: "Current" }]);

  // An explicit refresh discards the cached choices for the current target.
  inspector.refreshOptions();
  assert.equal(inspector.peekOptions("choice-one"), undefined);
});

/** Only an available, current and policy-approved action can edit the inspected document. */
test("headless actions honor field availability, model policy and stale results", async (t) => {
  // Arrange.
  const { schema, document } = inspectorFixture();
  schema.nodes[0].actions = [
    {
      id: "change",
      label: "Change title",
      fieldId: "count",
      operation: { operationId: "mutate", request: literal(null) },
    },
  ];
  schema.nodes[0].fields.find((field) => field.id === "count").metadata = [toggleGroup];
  const calls = [];
  const actions = {
    execute(request, signal) {
      const action = deferred();
      calls.push({ request, signal, action });
      return action.promise;
    },
  };
  let reject = false;
  const policy = {
    evaluate: ({ proposed }) => (reject ? { kind: "reject", diagnostics: [] } : { kind: "accept", document: proposed }),
  };
  const editor = createEditor({ schema, document, actions, documentOptions: { policy } });
  // Act.
  t.after(() => editor.dispose());
  const inspector = editor.openInspector({ elementTarget: first });

  // A disabled field prevents its action from reaching the provider.
  inspector.commit("enabled", false);
  // Assert.
  assert.equal(await inspector.runAction("change"), undefined);
  assert.equal(calls.length, 0);

  // A target change retires an in-flight candidate, even if the provider returns it.
  inspector.commit("enabled", true);
  const old = inspector.runAction("change");
  assert.equal(inspector.actionAvailability("change"), "pending");
  inspector.setTarget(second);
  calls[0].request.document.nodes[0].values.Title = "Obsolete";
  calls[0].action.resolve({ value: null, document: calls[0].request.document });
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(await old, undefined);
  assert.equal(editor.model.document.nodes[0].values.Title, "Initial");

  // Policy rejection preserves the current document. Accepting a new candidate commits it.
  reject = true;
  const pending = inspector.runAction("change");
  calls[1].request.document.nodes[1].values.Title = "Rejected";
  calls[1].action.resolve({ value: null, document: calls[1].request.document });
  assert.equal((await pending).edit.kind, "rejected");
  assert.equal(editor.model.document.nodes[1].values.Title, "Second");

  reject = false;
  const accepted = inspector.runAction("change");
  calls[2].request.document.nodes[1].values.Title = "Accepted";
  calls[2].action.resolve({ value: null, document: calls[2].request.document });
  assert.equal((await accepted).edit.kind, "accepted");
  assert.equal(editor.model.document.nodes[1].values.Title, "Accepted");

  // Disposal cancels an outstanding request and retains the last accepted edit.
  const disposed = inspector.runAction("change");
  editor.dispose();
  assert.equal(calls[3].signal.aborted, true);
  calls[3].action.resolve({ value: null, document: document });
  assert.equal(await disposed, undefined);
  assert.equal(editor.model.document.nodes[1].values.Title, "Accepted");
});
