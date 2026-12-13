import assert from "node:assert/strict";
import test from "node:test";
import { DocumentModel } from "../dist/index.js";
import { CustomPanelRuntime } from "../dist/application/panels/index.js";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const literal = value => ({ source: "literal", value });
const path = (source, ...path) => ({ source, path });
const operation = (operationId = "lookup", request = literal(null)) => ({ operationId, request });
const field = (id, extra = {}) => ({ id, label: id, binding: ["values", id], control: "text", value: { type: "any" }, ...extra });
const read = (id = "lookup", request = literal(null), refresh = ["open"]) => ({ id, operation: operation("lookup", request), refresh });
const action = (id = "apply", request = literal(null)) => ({ id, label: id, operation: operation("apply", request) });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const flush = async () => { for (let index = 0; index < 8; index++) await Promise.resolve(); };
function setup({ panel = {}, providers = {}, policy, onDocumentChange } = {}) {
  const { schema, document } = editingFixture();
  schema.operations = [{ id: "lookup", effect: "read", request: { type: "any" }, response: { type: "any" } }, { id: "apply", effect: "command", request: { type: "any" }, response: { type: "any" } }];
  const definition = { id: "custom", kind: "custom", title: "Custom", fields: [], lists: [], reads: [], actions: [], ...panel };
  schema.panels = [definition];
  const model = new DocumentModel(schema, document, policy ? { policy } : {});
  let publications = 0, graphChanges = 0;
  const runtime = new CustomPanelRuntime(model, definition, providers, { onChange: () => publications++, onDocumentChange: () => { graphChanges++; onDocumentChange?.(runtime, model); } });
  return { model, definition, runtime, publications: () => publications, graphChanges: () => graphChanges };
}
const select = (model, id = "a", primary = true) => { const target = { kind: "node", id }; model.select({ targets: [target], ...(primary ? { primary: target } : {}) }); };

test("local values and snapshots clone initial data and never enter graph history", () => {
  const initialValues = { query: { nested: [1] } };
  const { runtime, model } = setup({ panel: { initialValues, fields: [field("query")] } });
  runtime.setVisible(true);
  initialValues.query.nested.push(2);
  const detached = runtime.snapshot; detached.state.values.query.nested.push(3);
  assert.deepEqual(runtime.snapshot.state.values, { query: { nested: [1] } });
  runtime.setField("query", { nested: [4] });
  assert.deepEqual(runtime.snapshot.state.values, { query: { nested: [4] } });
  assert.equal(model.canUndo, false);
  assert.deepEqual(model.snapshot.document.values, {});
});

test("read and observation roots stay read-only even when incorrectly declared writable", () => {
  const { runtime } = setup({ panel: { fields: [field("result", { binding: ["results", "search"] }), field("observation", { binding: ["observation", "status"] }), field("root", { binding: ["values"] })] } });
  runtime.setVisible(true); runtime.setObservation({ status: "Ready" });
  for (const id of ["result", "observation", "root"]) { assert.equal(runtime.fieldEditable(id), false); runtime.setField(id, "Invalid"); }
  assert.deepEqual(runtime.snapshot.state, { values: {}, results: {}, selection: {}, observation: { status: "Ready" } });
});

test("panel metadata field references use panel values while normalized target bindings use primary graph entity", () => {
  const { runtime, model } = setup({ panel: { initialValues: { enabled: true }, fields: [field("enabled"), field("hinted", { metadata: [{ name: "EnableIf", values: { fieldName: "enabled" } }] }), field("normalized", { enabledWhen: { kind: "compare", input: path("target", "id"), operator: "equals", value: "a" } })] } });
  select(model); runtime.setVisible(true);
  assert.equal(runtime.fieldEditable("hinted"), true); assert.equal(runtime.fieldEditable("normalized"), true);
  select(model, "b"); runtime.setVisible(true);
  assert.equal(runtime.fieldEditable("hinted"), true); assert.equal(runtime.fieldEditable("normalized"), false);
});

test("explicit defaults and direct dependent resets are atomic local changes with cloned containers", () => {
  let nextSchema;
  const policy = { evaluate: ({ proposed }) => ({ kind: "accept", document: proposed, schema: nextSchema }) };
  const { runtime, definition, model } = setup({ policy, panel: { initialValues: { source: "old", child: "old", grandchild: "keep" }, fields: [field("source"), field("child", { dependsOn: ["source"], defaultValue: { keys: [null] } }), field("grandchild", { dependsOn: ["child"], defaultValue: "reset" })] } });
  runtime.setVisible(true); runtime.setField("source", "new");
  assert.deepEqual(runtime.snapshot.state.values, { source: "new", child: { keys: [null] }, grandchild: "keep" });
  runtime.resetField("source"); assert.equal(Object.hasOwn(runtime.snapshot.state.values, "source"), false);
  assert.equal(model.canUndo, false);
  const changed = { ...definition, fields: [field("source"), field("child", { dependsOn: ["source"], readOnly: true, defaultValue: "forbidden" })] };
  nextSchema = { ...model.schema, panels: [changed] };
  model.transact("Update panel rules", draft => draft.set({ kind: "document" }, ["values", "updated"], true));
  runtime.setVisible(true);
  runtime.setField("source", "blocked");
  assert.equal(Object.hasOwn(runtime.snapshot.state.values, "source"), false);
  assert.match(runtime.snapshot.error, /writable/);
});

test("automatic read triggers deduplicate combined open/selection and ignore geometry-only sync", async () => {
  let calls = 0;
  const { runtime, model } = setup({ panel: { reads: [read("search", path("target", "id"), ["open", "selection", "input"])] }, providers: { operations: { invoke: async () => { calls++; return ["result"]; } } } });
  select(model); runtime.setVisible(true); await flush();
  assert.equal(calls, 1); assert.equal(runtime.snapshot.reads.search.status, "success");
  for (let index = 0; index < 10; index++) runtime.setVisible(true);
  await flush(); assert.equal(calls, 1);
  runtime.setVisible(false); runtime.setVisible(true); await flush(); assert.equal(calls, 2);
});

test("missing primary inputs suspend reads but explicit null remains a request value", async () => {
  const calls = [];
  const { runtime, model } = setup({ panel: { reads: [read("target", path("target", "id"), ["open", "selection"]), read("nil", literal(null))] }, providers: { operations: { invoke: async call => { calls.push(call); return []; } } } });
  select(model, "a", false); runtime.setVisible(true); await flush();
  assert.equal(runtime.snapshot.reads.target.status, "waiting"); assert.equal(calls.length, 1); assert.equal(calls[0].request, null);
  select(model); runtime.setVisible(true); await flush(); assert.equal(calls.length, 2); assert.equal(calls[1].request, "a");
});

test("automatic command/unknown operation and missing providers fail before transport", async () => {
  let calls = 0;
  const { runtime } = setup({ panel: { reads: [{ ...read("command"), operation: operation("apply") }, { ...read("unknown"), operation: operation("missing") }] }, providers: { operations: { invoke: async () => { calls++; return null; } } } });
  runtime.setVisible(true); await flush();
  assert.equal(calls, 0); assert.equal(runtime.snapshot.reads.command.status, "unavailable"); assert.equal(runtime.snapshot.reads.unknown.status, "unavailable");
  const absent = setup({ panel: { reads: [read()] } }); absent.runtime.setVisible(true);
  assert.equal(absent.runtime.snapshot.reads.lookup.status, "unavailable");
});

test("manual refresh and failure retry never automatically replay a command", async () => {
  let calls = 0;
  const { runtime } = setup({ panel: { reads: [read("manual", literal(null), ["manual"])] }, providers: { operations: { invoke: async () => { if (++calls === 1) throw Error("Offline"); return []; } } } });
  runtime.setVisible(true); await flush(); assert.equal(calls, 0);
  runtime.refreshRead("manual"); await flush(); assert.equal(runtime.snapshot.reads.manual.status, "error");
  runtime.refreshRead("manual"); await flush(); assert.equal(runtime.snapshot.reads.manual.status, "empty"); assert.equal(calls, 2);
});

test("concurrent independent reads retain both responses and resume initially missing result dependencies", async () => {
  const work = [];
  const { runtime } = setup({ panel: { reads: [read("first"), read("second"), read("dependent", path("panel", "results", "first", "id"))] }, providers: { operations: { invoke: call => { const pending = deferred(); work.push({ ...pending, call }); return pending.promise; } } } });
  runtime.setVisible(true); assert.equal(work.length, 2);
  work[0].resolve({ id: "A" }); await flush(); assert.equal(work.length, 3); assert.equal(work[2].call.request, "A");
  work[1].resolve({ id: "B" }); work[2].resolve({ id: "C" }); await flush();
  assert.deepEqual(runtime.snapshot.state.results, { first: { id: "A" }, second: { id: "B" }, dependent: { id: "C" } });
});

test("selection changes abort stale reads and ignore providers that finish after retirement", async () => {
  const work = [];
  const { runtime, model } = setup({ panel: { reads: [read("search", path("target", "id"), ["open", "selection"])] }, providers: { operations: { invoke: (call, signal) => { const pending = deferred(); work.push({ ...pending, call, signal }); return pending.promise; } } } });
  select(model); runtime.setVisible(true); select(model, "b"); runtime.setVisible(true);
  assert.equal(work[0].signal.aborted, true); assert.equal(work[1].call.request, "b");
  work[1].resolve(["new"]); await flush(); work[0].resolve(["old"]); await flush();
  assert.deepEqual(runtime.snapshot.state.results.search, ["new"]);
});

test("unrelated observations do not starve reads, but changed captured observation input retires them", async () => {
  const work = [];
  const { runtime } = setup({ panel: { reads: [read("plain"), read("observed", path("panel", "observation", "id"), ["manual"])] }, providers: { operations: { invoke: (call, signal) => { const pending = deferred(); work.push({ ...pending, call, signal }); return pending.promise; } } } });
  runtime.setVisible(true); runtime.setObservation({ id: "a" }); runtime.refreshRead("observed");
  runtime.setObservation({ id: "a", unrelated: 1 }); assert.equal(work[0].signal.aborted, false); assert.equal(work[1].signal.aborted, false);
  runtime.setObservation({ id: "b" }); assert.equal(work[0].signal.aborted, false); assert.equal(work[1].signal.aborted, true);
  work[0].resolve(["kept"]); work[1].resolve(["discard"]); await flush();
  assert.deepEqual(runtime.snapshot.state.results, { plain: ["kept"] });
});

test("typed row keys project independently, reject ambiguous keys and keep selection outside history", async () => {
  const list = { id: "items", label: "Items", items: path("panel", "results", "search"), rowKey: ["id"], columns: [{ id: "name", label: "Name", value: ["name"] }] };
  const { runtime, model } = setup({ panel: { lists: [list], reads: [read("search")], actions: [action("apply", path("panel", "selection", "items", 0))] }, providers: { operations: { invoke: async () => [{ id: 1, name: "Numeric" }, { id: "1", name: "Text" }, { id: 1, name: "Duplicate" }, { id: false }] } } });
  runtime.setVisible(true); await flush();
  assert.deepEqual(runtime.listRows("items"), [{ key: 1, values: ["Numeric"] }, { key: "1", values: ["Text"] }]);
  assert.match(runtime.snapshot.error, /unique string or number/);
  runtime.selectRows("items", [1, "1", 1, "absent"]);
  assert.deepEqual(runtime.snapshot.state.selection.items, [1, "1"]); assert.equal(runtime.actionEnabled("apply"), true); assert.equal(model.canUndo, false);
});

test("row selection prunes when refreshed result removes a selected identity", async () => {
  let rows = [{ id: "a" }, { id: "b" }];
  const { runtime } = setup({ panel: { lists: [{ id: "items", label: "Items", items: path("panel", "results", "search"), rowKey: ["id"], columns: [] }], reads: [read("search", literal(null), ["open", "manual"])] }, providers: { operations: { invoke: async () => rows } } });
  runtime.setVisible(true); await flush(); runtime.selectRows("items", ["a"]);
  rows = [{ id: "b" }]; runtime.refreshRead("search"); await flush(); assert.deepEqual(runtime.snapshot.state.selection.items, []);
});

test("starting a refresh removes old row action candidates before transport completes", async () => {
  const waiting = deferred(); let calls = 0;
  const { runtime } = setup({ panel: { lists: [{ id: "items", label: "Items", items: path("panel", "results", "search"), rowKey: ["id"], columns: [] }], reads: [read("search", literal(null), ["open", "manual"])], actions: [action("apply", path("panel", "selection", "items", 0))] }, providers: { operations: { invoke: async () => ++calls === 1 ? [{ id: "a" }] : waiting.promise } } });
  runtime.setVisible(true); await flush(); runtime.selectRows("items", ["a"]); assert.equal(runtime.actionEnabled("apply"), true);
  runtime.refreshRead("search"); assert.deepEqual(runtime.snapshot.state.selection.items, []); assert.equal(runtime.actionEnabled("apply"), false);
  waiting.resolve([]); await flush();
});

test("accepted observation-bound read results retire when their request inputs change", async () => {
  let calls = 0;
  const { runtime } = setup({ panel: { reads: [read("observed", path("panel", "observation", "id"), ["open"])] }, providers: { operations: { invoke: async () => { calls++; return { accepted: true }; } } } });
  runtime.setObservation({ id: "a" }); runtime.setVisible(true); await flush(); assert.deepEqual(runtime.snapshot.state.results.observed, { accepted: true });
  runtime.setObservation({ id: "b" }); assert.equal(Object.hasOwn(runtime.snapshot.state.results, "observed"), false); assert.equal(runtime.snapshot.reads.observed.status, "waiting"); assert.equal(calls, 1);
});

test("row selection does not replay a search whose input binding is unchanged", async () => {
  let calls = 0;
  const { runtime } = setup({ panel: { initialValues: { query: "same" }, fields: [field("query")], lists: [{ id: "items", label: "Items", items: path("panel", "results", "search"), rowKey: ["id"], columns: [] }], reads: [read("search", path("panel", "values", "query"), ["open", "input"])] }, providers: { operations: { invoke: async () => { calls++; return [{ id: "a" }]; } } } });
  runtime.setVisible(true); await flush(); runtime.selectRows("items", ["a"]); await flush();
  assert.equal(calls, 1); assert.deepEqual(runtime.snapshot.state.selection.items, ["a"]); assert.deepEqual(runtime.snapshot.state.results.search, [{ id: "a" }]);
  runtime.setField("query", "new"); await flush(); assert.equal(calls, 2);
});

test("manual-only accepted results and row selection survive visibility changes without replay", async () => {
  let calls = 0;
  const { runtime } = setup({ panel: { lists: [{ id: "items", label: "Items", items: path("panel", "results", "manual"), rowKey: ["id"], columns: [] }], reads: [read("manual", literal(null), ["manual"])] }, providers: { operations: { invoke: async () => { calls++; return [{ id: "a" }]; } } } });
  runtime.setVisible(true); runtime.refreshRead("manual"); await flush(); runtime.selectRows("items", ["a"]);
  runtime.setVisible(false); runtime.setVisible(true); await flush();
  assert.equal(calls, 1); assert.equal(runtime.snapshot.reads.manual.status, "success");
  assert.deepEqual(runtime.snapshot.state.results.manual, [{ id: "a" }]); assert.deepEqual(runtime.snapshot.state.selection.items, ["a"]);
});

test("selection reads retain accepted rows across tabs and refresh the latest hidden selection", async () => {
  const calls = [];
  const { runtime, model } = setup({
    panel: {
      lists: [{ id: "items", label: "Items", items: path("panel", "results", "search"), rowKey: ["id"], columns: [] }],
      reads: [read("search", path("target", "id"), ["selection"])],
    },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call.request);
          return [{ id: call.request }];
        },
      },
    },
  });
  select(model, "a");
  runtime.setVisible(true);
  await flush();
  runtime.selectRows("items", ["a"]);
  runtime.setVisible(false);
  runtime.setVisible(true);
  await flush();
  assert.deepEqual(calls, ["a"]);
  assert.deepEqual(runtime.snapshot.state.selection.items, ["a"]);
  runtime.setVisible(false);
  for (const id of ["b", "a", "b"]) {
    select(model, id);
    runtime.setVisible(false);
  }
  assert.deepEqual(calls, ["a"]);
  runtime.setVisible(true);
  await flush();
  assert.deepEqual(calls, ["a", "b"]);
  assert.deepEqual(runtime.snapshot.state.results.search, [{ id: "b" }]);
  assert.deepEqual(runtime.snapshot.state.selection.items, []);
});

test("authored changes while hidden refresh selection reads without activating manual-only reads", async () => {
  const calls = [];
  const { runtime, model } = setup({
    panel: {
      reads: [
        read("counter", path("document", "values", "count"), ["selection"]),
        read("manual", literal("manual"), ["manual"]),
      ],
    },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call.request);
          return call.request;
        },
      },
    },
  });
  model.transact("Initial count", (draft) => draft.set({ kind: "document" }, ["values", "count"], 0));
  runtime.setVisible(true);
  await flush();
  runtime.setVisible(false);
  for (const count of [1, 2]) {
    model.transact("Update count", (draft) => draft.set({ kind: "document" }, ["values", "count"], count));
    runtime.setVisible(false);
  }
  assert.deepEqual(calls, [0]);
  runtime.setVisible(true);
  await flush();
  assert.deepEqual(calls, [0, 2]);
  assert.equal(runtime.snapshot.state.results.counter, 2);
  assert.equal(runtime.snapshot.reads.manual.status, "idle");
});

test("reopening resumes interrupted selection reads without refreshing accepted sibling results", async () => {
  const pending = deferred();
  const calls = [];
  let slowCalls = 0;
  let interrupted;
  const { runtime, model } = setup({
    panel: {
      lists: [{ id: "items", label: "Items", items: path("panel", "results", "stable"), rowKey: ["id"], columns: [] }],
      reads: [read("stable", literal("stable"), ["selection"]), read("slow", literal("slow"), ["selection"])],
    },
    providers: {
      operations: {
        invoke: async (call, signal) => {
          calls.push(call.request);
          if (call.request === "stable") {
            return [{ id: "keep" }];
          }
          if (++slowCalls === 1) {
            interrupted = signal;
            return pending.promise;
          }
          return ["resumed"];
        },
      },
    },
  });
  select(model);
  runtime.setVisible(true);
  await flush();
  runtime.selectRows("items", ["keep"]);
  runtime.setVisible(false);
  assert.equal(interrupted.aborted, true);
  runtime.setVisible(true);
  await flush();
  pending.resolve(["obsolete"]);
  await flush();
  assert.deepEqual(calls, ["stable", "slow", "slow"]);
  assert.deepEqual(runtime.snapshot.state.results.slow, ["resumed"]);
  assert.deepEqual(runtime.snapshot.state.selection.items, ["keep"]);
});

test("hiding from a loading notification preserves every unstarted deferred selection read", async () => {
  const calls = [];
  const { runtime, model } = setup({
    panel: { reads: [read("first", literal("first"), ["selection"]), read("second", literal("second"), ["selection"])] },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call.request);
          return call.request;
        },
      },
    },
  });
  select(model);
  runtime.setVisible(false);
  const stop = runtime.subscribe(() => {
    if (runtime.snapshot.reads.first.status === "loading") {
      runtime.setVisible(false);
    }
  });
  runtime.setVisible(true);
  await flush();
  stop();
  assert.deepEqual(calls, []);
  runtime.setVisible(true);
  await flush();
  assert.deepEqual(calls, ["first", "second"]);
  assert.equal(runtime.snapshot.state.results.second, "second");
});

test("hiding from a dependent loading notification does not replay its accepted source read", async () => {
  const calls = [];
  const { runtime, model } = setup({
    panel: {
      reads: [
        read("source", literal("source"), ["selection"]),
        read("dependent", path("panel", "results", "source", "id"), ["open"]),
      ],
    },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call.request);
          return call.request === "source" ? { id: "child" } : "child result";
        },
      },
    },
  });
  select(model);
  const stop = runtime.subscribe(() => {
    if (runtime.snapshot.reads.dependent.status === "loading") {
      runtime.setVisible(false);
    }
  });
  runtime.setVisible(true);
  await flush();
  stop();
  assert.deepEqual(calls, ["source"]);
  assert.equal(runtime.snapshot.reads.source.status, "success");
  runtime.setVisible(true);
  await flush();
  assert.deepEqual(calls, ["source", "child"]);
  assert.deepEqual(runtime.snapshot.state.results.source, { id: "child" });
  assert.equal(runtime.snapshot.state.results.dependent, "child result");
});

test("explicit actions prefer editor-aware capability and apply candidates through policy/history", async () => {
  let operations = 0, actions = 0;
  const { runtime, model, graphChanges } = setup({ panel: { actions: [action()] }, providers: { operations: { invoke: async () => { operations++; return null; } }, actions: { execute: async request => { actions++; request.document.values.changed = true; return { value: { done: true }, document: request.document }; } } } });
  runtime.setVisible(true); await flush(); assert.equal(actions, 0);
  await runtime.runAction("apply"); assert.equal(actions, 1); assert.equal(operations, 0); assert.equal(graphChanges(), 1);
  assert.equal(model.snapshot.document.values.changed, true); assert.equal(model.canUndo, true); assert.equal(model.undo(), true); assert.equal(Object.hasOwn(model.snapshot.document.values, "changed"), false);
  assert.deepEqual(runtime.snapshot.state.results.apply, { done: true });
});

test("action-authored context refreshes declared reads while retaining completed action feedback", async () => {
  const calls = [];
  const { runtime, model } = setup({
    panel: { reads: [read("counter", path("document", "values", "count"), ["open", "selection"])], actions: [action()] },
    providers: {
      operations: { invoke: async call => { calls.push(call.request); return call.request; } },
      actions: { execute: async request => { request.document.values.count = 1; return { value: { saved: true }, document: request.document }; } }
    },
    onDocumentChange: (runtime) => runtime.setVisible(true)
  });
  model.transact("Initial count", draft => draft.set({ kind: "document" }, ["values", "count"], 0));
  runtime.setVisible(true); await flush(); assert.deepEqual(calls, [0]);
  await runtime.runAction("apply"); await flush();
  assert.deepEqual(calls, [0, 1]); assert.equal(runtime.snapshot.state.results.counter, 1);
  assert.deepEqual(runtime.snapshot.state.results.apply, { saved: true }); assert.equal(runtime.snapshot.actions.apply.status, "success");
  assert.equal(model.snapshot.document.values.count, 1); model.undo(); runtime.setVisible(true); await flush();
  assert.equal(model.snapshot.document.values.count, 0); assert.deepEqual(calls, [0, 1, 0]);
});

test("data-only action results resume already-triggered missing reads without replaying actions", async () => {
  const calls = [];
  const { runtime, model } = setup({
    panel: { reads: [read("detail", path("panel", "results", "apply", "id"), ["open"])], actions: [action()] },
    providers: { operations: { invoke: async call => { calls.push(call.operationId); return call.operationId === "apply" ? { id: "new" } : { title: call.request }; } } }
  });
  runtime.setVisible(true); await flush(); assert.equal(runtime.snapshot.reads.detail.status, "waiting"); assert.deepEqual(calls, []);
  await runtime.runAction("apply"); await flush();
  assert.deepEqual(calls, ["apply", "lookup"]); assert.deepEqual(runtime.snapshot.state.results.detail, { title: "new" });
  assert.deepEqual(runtime.snapshot.state.results.apply, { id: "new" }); assert.equal(runtime.snapshot.actions.apply.status, "success");
  assert.equal(model.canUndo, false);
});

test("providing local input resumes an armed missing read while manual-only reads remain unarmed", async () => {
  const calls = [];
  const { runtime } = setup({
    panel: { fields: [field("query")], reads: [read("opened", path("panel", "values", "query"), ["open"]), read("manual", path("panel", "values", "query"), ["manual"])] },
    providers: { operations: { invoke: async call => { calls.push(call.request); return { query: call.request }; } } }
  });
  runtime.setVisible(true); await flush(); assert.equal(runtime.snapshot.reads.opened.status, "waiting"); assert.deepEqual(calls, []);
  runtime.setField("query", "now"); await flush(); assert.deepEqual(calls, ["now"]); assert.deepEqual(runtime.snapshot.state.results.opened, { query: "now" });
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "manual"), false);
  runtime.setField("query", "later"); await flush(); assert.deepEqual(calls, ["now"], "accepted open-only reads do not replay after another input edit");
});

test("input invalidation retires reverse-declared pending result dependencies without replaying open-only reads", async () => {
  const work = [];
  const { runtime } = setup({
    panel: { initialValues: { query: "first" }, fields: [field("query")], reads: [read("dependent", path("panel", "results", "source", "id")), read("source", path("panel", "values", "query"))] },
    providers: { operations: { invoke: (call, signal) => { const pending = deferred(); work.push({ ...pending, call, signal }); return pending.promise; } } }
  });
  runtime.setVisible(true); assert.equal(work.length, 1); assert.equal(work[0].call.request, "first");
  work[0].resolve({ id: "source-row" }); await flush(); assert.equal(work.length, 2); assert.equal(work[1].call.request, "source-row");
  runtime.setField("query", "second");
  assert.equal(work[1].signal.aborted, true); assert.equal(runtime.snapshot.reads.dependent.status, "waiting");
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "source"), false); assert.equal(work.length, 2, "open-only source does not replay for an input edit");
  work[1].resolve({ detail: "obsolete" }); await flush();
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "dependent"), false); assert.equal(runtime.snapshot.reads.dependent.status, "waiting");
});

test("input invalidation clears accepted reverse-declared dependent results until required data returns", async () => {
  const calls = [];
  const { runtime } = setup({
    panel: { initialValues: { query: "first" }, fields: [field("query")], reads: [read("dependent", path("panel", "results", "source", "id")), read("source", path("panel", "values", "query"))] },
    providers: { operations: { invoke: async call => { calls.push(call.request); return call.request === "first" ? { id: "source-row" } : { detail: "accepted" }; } } }
  });
  runtime.setVisible(true); await flush();
  assert.deepEqual(runtime.snapshot.state.results.dependent, { detail: "accepted" });
  runtime.setField("query", "second"); await flush();
  assert.deepEqual(runtime.snapshot.state.results, {}); assert.equal(runtime.snapshot.reads.dependent.status, "waiting");
  assert.deepEqual(calls, ["first", "source-row"]);
});

test("policy rejection and command failure preserve graph data and do not replay automatically", async () => {
  let calls = 0;
  const { runtime, model } = setup({ policy: { evaluate: () => ({ kind: "reject", diagnostics: [{ code: "locked", severity: "error", message: "Locked" }] }) }, panel: { actions: [action()] }, providers: { actions: { execute: async request => { calls++; request.document.values.changed = true; return { value: null, document: request.document }; } } } });
  runtime.setVisible(true); await runtime.runAction("apply");
  assert.equal(runtime.snapshot.actions.apply.status, "error"); assert.match(runtime.snapshot.actions.apply.message, /Locked/); assert.equal(model.canUndo, false); assert.equal(calls, 1);
  runtime.setVisible(true); await flush(); assert.equal(calls, 1);
});

test("panel input changes retire pending actions and selection changes retire action graph candidates", async () => {
  const work = [];
  const { runtime, model } = setup({ panel: { initialValues: { query: "a" }, fields: [field("query")], actions: [action("apply", path("panel", "values", "query"))] }, providers: { actions: { execute: (request, signal) => { const pending = deferred(); work.push({ ...pending, request, signal }); return pending.promise; } } } });
  select(model); runtime.setVisible(true);
  const first = runtime.runAction("apply"); runtime.setField("query", "b"); assert.equal(work[0].signal.aborted, true);
  work[0].request.document.values.old = true; work[0].resolve({ value: "old", document: work[0].request.document }); await first;
  assert.equal(model.canUndo, false); assert.equal(Object.hasOwn(runtime.snapshot.state.results, "apply"), false);
  const second = runtime.runAction("apply"); select(model, "b"); runtime.setVisible(true); assert.equal(work[1].signal.aborted, true);
  work[1].request.document.values.old = true; work[1].resolve({ value: null, document: work[1].request.document }); await second; assert.equal(model.canUndo, false);
});

test("malformed nested inputs suspend bindings without crashing or losing opaque local values", () => {
  const { runtime } = setup({ panel: { initialValues: { details: [] }, fields: [field("nested", { binding: ["values", "details", "name"] })], actions: [action("apply", path("panel", "values", "details", "name"))] }, providers: { operations: { invoke: async () => null } } });
  runtime.setVisible(true); assert.equal(runtime.fieldEditable("nested"), false); assert.equal(runtime.actionEnabled("apply"), false);
  runtime.setField("nested", "invalid"); assert.deepEqual(runtime.snapshot.state.values, { details: [] });
});

test("reserved operation/list/input identities remain own data properties", async () => {
  const initialValues = JSON.parse('{"__proto__":{"keep":true}}');
  const { runtime } = setup({ panel: { initialValues, fields: [field("reserved", { binding: ["values", "__proto__", "keep"] })], reads: [read("__proto__")], lists: [{ id: "__proto__", label: "Reserved", items: path("panel", "results", "__proto__"), rowKey: ["id"], columns: [] }] }, providers: { operations: { invoke: async () => [{ id: "constructor" }] } } });
  runtime.setVisible(true); await flush(); assert.equal(Object.hasOwn(runtime.snapshot.state.results, "__proto__"), true);
  runtime.selectRows("__proto__", ["constructor"]); assert.deepEqual(runtime.snapshot.state.selection.__proto__, ["constructor"]);
  runtime.setField("reserved", false); assert.equal(runtime.snapshot.state.values.__proto__.keep, false); assert.equal({}.keep, undefined);
});

test("hidden and disposed runtimes reject late results even when providers ignore cancellation", async () => {
  const pending = deferred(); let signal;
  const { runtime, publications } = setup({ panel: { reads: [read()] }, providers: { operations: { invoke: (_, captured) => { signal = captured; return pending.promise; } } } });
  runtime.setVisible(true); runtime.setVisible(false); assert.equal(signal.aborted, true);
  runtime.dispose(); const before = publications(); pending.resolve(["late"]); await flush(); assert.equal(publications(), before); assert.deepEqual(runtime.snapshot.state.results, {});
});
