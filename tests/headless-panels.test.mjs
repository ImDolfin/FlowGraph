import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { createEditor } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const query = { source: "panel", path: ["values", "query"] };
const literal = { source: "literal", value: null };
const any = { type: "any" };

/** Declares a field bound to local panel values. */
function field(id, extensions = {}) {
  return { id, label: id, binding: ["values", id], control: "text", value: any, ...extensions };
}

/** Creates a session with one generated panel and optional host providers. */
function setup(t, declaration, providers = {}) {
  const { schema, document } = editingFixture();
  schema.operations = [
    { id: "search", effect: "read", request: any, response: any },
    { id: "assign", effect: "command", request: any, response: any },
  ];
  schema.panels = [
    { id: "lookup", kind: "custom", title: "Lookup", fields: [], reads: [], lists: [], actions: [], ...declaration },
  ];
  const editor = createEditor({ schema, document, ...providers });
  t.after(() => editor.dispose());
  return { editor, panel: editor.panel("lookup") };
}

/** Generated option controls share provider data while projecting choices for each field. */
test("headless panel options share requests and project field-specific choices", async (t) => {
  // Arrange.
  const calls = [];
  const options = (label) => ({
    kind: "operation",
    operation: { operationId: "search", request: query },
    items: ["items"],
    value: ["id"],
    label: [label],
  });
  const { panel } = setup(
    t,
    {
      initialValues: { query: "old", first: "unknown" },
      fields: [
        field("query"),
        field("first", { control: "select", options: options("short") }),
        field("second", { control: "select", options: options("long") }),
      ],
    },
    {
      dataOptions: {
        load: (call, signal) => new Promise((resolve) => calls.push({ call, signal, resolve })),
      },
    },
  );

  // A hidden panel rejects option requests before they reach the provider.
  assert.equal(panel.optionsAvailability("first"), "paused");
  await assert.rejects(panel.loadOptions("first"), { name: "AbortError" });
  assert.equal(calls.length, 0);

  // Changing the query while the first call is pending retires that request.
  // Act.
  panel.setVisible(true);
  // Assert.
  const old = assert.rejects(panel.loadOptions("first"), { name: "AbortError" });
  await setImmediate();
  assert.equal(calls[0].call.request, "old");
  panel.setField("query", "new");
  assert.equal(calls[0].signal.aborted, true);

  // Both controls request the same new query and use their own label mapping.
  const first = panel.loadOptions("first");
  const second = panel.loadOptions("second");
  await setImmediate();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].call.request, "new");
  calls[1].resolve({
    items: [
      { id: 1, short: "A", long: "Alpha" },
      { id: "1", short: "B", long: "Beta" },
    ],
  });
  assert.deepEqual(await first, [
    { value: 1, label: "A" },
    { value: "1", label: "B" },
  ]);
  assert.deepEqual(await second, [
    { value: 1, label: "Alpha" },
    { value: "1", label: "Beta" },
  ]);

  // A late response cannot overwrite the current choices or change an authored field value.
  calls[0].resolve({ items: [{ id: 0, short: "Stale" }] });
  await old;
  assert.deepEqual(panel.peekOptions("first"), [
    { value: 1, label: "A" },
    { value: "1", label: "B" },
  ]);
  assert.equal(panel.snapshot.state.values.first, "unknown");
});

/** Toggle groups govern local edits and subscriptions observe only changes during their lifetime. */
test("headless panel field edits follow toggle groups and stop notifying retired subscribers", (t) => {
  // Arrange.
  const metadata = [{ name: "ToggleGroup", values: { groupId: "Settings", toggleMember: "enabled" } }];
  const { editor, panel } = setup(t, {
    initialValues: { enabled: false, child: "initial" },
    fields: [field("enabled", { control: "boolean", metadata }), field("child", { metadata })],
  });
  const lifetime = new AbortController();
  let updates = 0;
  panel.subscribe(() => updates++, lifetime.signal);
  // Act.
  panel.setVisible(true);

  // A disabled group protects its child field but leaves its toggle available.
  // Assert.
  assert.equal(panel.setField("child", "blocked"), false);
  assert.equal(panel.fieldEditable("child"), false);
  assert.equal(panel.snapshot.state.values.child, "initial");
  assert.equal(panel.fieldEditable("enabled"), true);

  // The correct group toggle unlocks edits, and writing the same value sends no extra update.
  assert.equal(panel.setField("enabled", true, "Unknown"), false);
  assert.equal(panel.snapshot.state.values.enabled, false);
  assert.equal(panel.setField("enabled", true, "Settings"), true);
  assert.equal(panel.setField("child", "updated"), true);
  assert.equal(panel.setField("child", "updated"), true);
  assert.equal(panel.snapshot.state.values.child, "updated");
  assert.equal(editor.model.canUndo, false);
  assert.equal(updates, 3);

  // Reset still changes local data after the subscriber retires.
  lifetime.abort();
  panel.resetField("child");
  assert.equal(Object.hasOwn(panel.snapshot.state.values, "child"), false);
  assert.equal(updates, 3);
});

/** Numeric controls constrain finite local values without creating authored history. */
test("headless panel numeric inputs apply normalized editor bounds", (t) => {
  // Arrange.
  const { editor, panel } = setup(t, {
    fields: [field("count", { control: "number", value: { type: "number", integer: true, minimum: 1, maximum: 10 } })],
  });

  // Reject nonfinite input, clamp the upper bound, and round fractional values.
  // Act and assert.
  assert.throws(() => panel.setField("count", Infinity), RangeError);
  panel.setField("count", 15);
  assert.equal(panel.snapshot.state.values.count, 10);
  panel.setField("count", 4.7);
  assert.equal(panel.snapshot.state.values.count, 5);
  assert.equal(editor.model.canUndo, false);
});

/** A new graph selection synchronously removes old row inputs before abort listeners can reuse them. */
test("selection changes immediately retire row-bound actions and remove their previous inputs", async (t) => {
  // Arrange.
  const calls = [];
  const { editor, panel } = setup(
    t,
    {
      reads: [
        {
          id: "rows",
          operation: { operationId: "search", request: { source: "target", path: ["id"] } },
          refresh: ["open", "selection"],
        },
      ],
      lists: [
        {
          id: "rows",
          label: "Rows",
          items: { source: "panel", path: ["results", "rows"] },
          rowKey: ["id"],
          columns: [],
        },
      ],
      actions: [
        {
          id: "commit",
          label: "Commit",
          operation: { operationId: "assign", request: { source: "panel", path: ["selection", "rows", 0] } },
        },
      ],
    },
    {
      operations: { invoke: async ({ request }) => [{ id: `${request}-row` }] },
      actions: {
        execute: (request, signal) => new Promise((resolve) => calls.push({ request, signal, resolve })),
      },
    },
  );
  const select = (id) => {
    const target = { kind: "node", id };
    editor.model.select({ targets: [target], primary: target });
  };

  // Start a command with a row belonging to the original graph target.
  select("a");
  // Act.
  panel.setVisible(true);
  await setImmediate();
  panel.selectRows("rows", ["a-row"]);
  const first = panel.runAction("commit");
  // Assert.
  assert.equal(calls[0].request.request, "a-row");

  // Attempt the same action from its abort listener when selection changes.
  let reentrant;
  calls[0].signal.addEventListener(
    "abort",
    () => {
      reentrant = panel.runAction("commit");
    },
    { once: true },
  );
  select("b");
  assert.equal(calls[0].signal.aborted, true);
  assert.deepEqual(panel.listRows("rows"), []);
  assert.deepEqual(panel.snapshot.state.selection.rows, []);
  assert.equal(panel.actionEnabled("commit"), false);
  await panel.runAction("commit");
  await reentrant;
  assert.equal(calls.length, 1);

  // Allow the retired provider to return a candidate after cancellation.
  calls[0].request.document.values.stale = true;
  calls[0].resolve({ document: calls[0].request.document, value: "stale" });
  await first;
  assert.equal(editor.model.canUndo, false);
  assert.equal(Object.hasOwn(panel.snapshot.state.results, "commit"), false);
  assert.deepEqual(panel.listRows("rows"), [{ key: "b-row", values: [] }]);
});

/** Observation-driven reads resume when eligible, while document edits require an explicit action. */
test("headless panel observations resume eligible reads and commands propose undoable edits once", async (t) => {
  // Arrange.
  let publish;
  let readCount = 0;
  let actionCount = 0;
  let cleanups = 0;
  const { editor, panel } = setup(
    t,
    {
      reads: [
        {
          id: "summary",
          operation: { operationId: "search", request: { source: "panel", path: ["observation", "summary"] } },
          refresh: ["open"],
        },
      ],
      actions: [{ id: "commit", label: "Commit", operation: { operationId: "assign", request: literal } }],
    },
    {
      observations: {
        subscribe(_id, callback) {
          publish = callback;
          return () => cleanups++;
        },
      },
      operations: {
        async invoke(call) {
          readCount++;
          return call.request;
        },
      },
      actions: {
        async execute({ document }) {
          actionCount++;
          document.values.accepted = true;
          return { document, value: true };
        },
      },
    },
  );

  // The summary read waits for a frame. Accepting the frame may start reads only.
  // Act.
  panel.setVisible(true);
  // Assert.
  assert.equal(panel.snapshot.reads.summary.status, "waiting");
  publish({ documentId: "board", sequence: 1, annotations: [], panels: { lookup: { summary: "ready" } } });
  await setImmediate();
  assert.equal(panel.snapshot.state.results.summary, "ready");
  assert.equal(readCount, 1);
  assert.equal(actionCount, 0);

  // The explicit command proposes an undoable edit. Reopening does not replay it.
  await panel.runAction("commit");
  assert.equal(panel.snapshot.state.results.commit, true);
  assert.equal(editor.model.document.values.accepted, true);
  assert.equal(editor.model.canUndo, true);
  editor.model.undo();
  panel.setVisible(false);
  panel.setVisible(true);
  await setImmediate();
  assert.equal(actionCount, 1);
  assert.deepEqual(editor.model.document.values, {});

  // Ending the editor session releases the observation provider.
  editor.dispose();
  assert.equal(cleanups, 1);
});
