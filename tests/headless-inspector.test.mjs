import assert from "node:assert/strict";
import test from "node:test";
import { createEditor } from "../dist/index.js";
import { inspectorFixture } from "./fixtures/consumer/inspector-data.mjs";

const first = { kind: "node", id: "a" };
const second = { kind: "node", id: "b" };
const literal = (value) => ({ source: "literal", value });
const toggleGroup = { name: "ToggleGroup", values: { groupId: "Options", toggleMember: "enabled" } };
const targetPath = (...path) => ({ source: "target", path });
const deferred = () => Promise.withResolvers();

test("headless field rules apply to exact targets, groups and atomic dependent resets", () => {
  const { schema, document } = inspectorFixture();
  const fields = schema.nodes[0].fields;
  const count = fields.find((field) => field.id === "count");
  count.metadata = [toggleGroup, { name: "Wrap", values: { minimum: 0, maximum: 10 } }];
  const dependent = fields.find((field) => field.id === "object");
  dependent.dependsOn = ["count"];
  const hidden = fields.find((field) => field.id === "conditional");
  hidden.metadata = [{ name: "HideIfGroup", values: { groupId: "Conditional", condition: "enabled" } }];

  const editor = createEditor({ schema, document });
  const inspector = editor.openInspector();
  assert.equal(inspector.capture().resolved.target.kind, "document");
  editor.model.select({ targets: [first], primary: first });
  const initial = inspector.capture();
  assert.equal(initial.fields.find(({ field }) => field.id === "conditional").visible, false);
  assert.equal(inspector.commit("conditional", "ignored", initial), undefined);
  assert.equal(inspector.commit("count", 12, initial).kind, "accepted");
  let values = editor.model.document.nodes[0].values;
  assert.equal(values.count, 2);
  assert.deepEqual(values.object, { nested: [1, null] });
  assert.equal(inspector.commit("count", 8, initial), undefined);
  editor.model.undo();
  assert.deepEqual(editor.model.document.nodes[0].values.object, { nested: [9] });

  inspector.commit("enabled", false);
  assert.equal(inspector.reset("count"), undefined);
  assert.equal(inspector.commit("count", 5, undefined, "Options"), undefined);
  assert.equal(inspector.commit("enabled", true, undefined, "Options").kind, "accepted");
  assert.equal(inspector.reset("count").kind, "accepted");
  values = editor.model.document.nodes[0].values;
  assert.equal(Object.hasOwn(values, "count"), false);
  assert.deepEqual(values.object, { nested: [1, null] });

  inspector.setTarget({ kind: "block", id: "part-a" });
  assert.equal(inspector.capture().fields[0].binding.value, "Node detail");
  inspector.setTarget({ kind: "node", id: "foreign" });
  assert.equal(inspector.capture().resolved.unknown, true);
  assert.equal(inspector.capture().resolved.entity.foreign.retained, true);
  inspector.dispose();
});

test("headless option reads share raw data and retire when the selected target changes", async () => {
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
  const inspector = editor.openInspector({ elementTarget: first });
  const old = inspector.loadOptions("choice-one");
  await Promise.resolve();
  inspector.setTarget(second);
  const one = inspector.loadOptions("choice-one");
  const two = inspector.loadOptions("choice-two");
  await Promise.resolve();
  assert.deepEqual(calls.map(({ call }) => call.request), ["Initial", "Second"]);
  assert.equal(calls[0].signal.aborted, true);
  calls[0].read.resolve({ rows: [{ id: "obsolete", title: "Obsolete" }] });
  calls[1].read.resolve({ rows: [{ id: 2, title: "Current" }] });
  await assert.rejects(old, { name: "AbortError" });
  assert.deepEqual(await one, [{ value: 2, label: "Current" }]);
  assert.deepEqual(await two, [{ value: "Current", label: "2" }]);
  assert.deepEqual(inspector.peekOptions("choice-one"), [{ value: 2, label: "Current" }]);
  inspector.refreshOptions();
  assert.equal(inspector.peekOptions("choice-one"), undefined);
  inspector.dispose();
});

test("headless actions honor field availability, model policy and stale results", async () => {
  const { schema, document } = inspectorFixture();
  schema.nodes[0].actions = [{
    id: "change",
    label: "Change title",
    fieldId: "count",
    operation: { operationId: "mutate", request: literal(null) },
  }];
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
    evaluate: ({ proposed }) => reject
      ? { kind: "reject", diagnostics: [] }
      : { kind: "accept", document: proposed },
  };
  const editor = createEditor({ schema, document, actions, documentOptions: { policy } });
  const inspector = editor.openInspector({ elementTarget: first });
  inspector.commit("enabled", false);
  assert.equal(await inspector.runAction("change"), undefined);
  assert.equal(calls.length, 0);
  inspector.commit("enabled", true);
  const old = inspector.runAction("change");
  assert.equal(inspector.actionAvailability("change"), "pending");
  inspector.setTarget(second);
  calls[0].request.document.nodes[0].values.Title = "Obsolete";
  calls[0].action.resolve({ value: null, document: calls[0].request.document });
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(await old, undefined);
  assert.equal(editor.model.document.nodes[0].values.Title, "Initial");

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

  const disposed = inspector.runAction("change");
  editor.dispose();
  assert.equal(calls[3].signal.aborted, true);
  calls[3].action.resolve({ value: null, document: document });
  assert.equal(await disposed, undefined);
  assert.equal(editor.model.document.nodes[1].values.Title, "Accepted");
});
