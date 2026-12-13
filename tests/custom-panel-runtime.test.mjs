import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { createEditor } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const literal = (value) => ({ source: "literal", value });
const path = (source, ...path) => ({ source, path });
const operation = (operationId = "lookup", request = literal(null)) => ({ operationId, request });
const field = (id, extra = {}) => ({
  id,
  label: id,
  binding: ["values", id],
  control: "text",
  value: { type: "any" },
  ...extra,
});
const read = (id = "lookup", request = literal(null), refresh = ["open"]) => ({
  id,
  operation: operation("lookup", request),
  refresh,
});
const action = (id = "apply", request = literal(null)) => ({ id, label: id, operation: operation("apply", request) });
const deferred = () => Promise.withResolvers();
const flush = setImmediate;

/** Opens a generated panel in its owning editor session. */
function setup(t, { panel = {}, providers = {}, policy } = {}) {
  const { schema, document } = editingFixture();
  const any = { type: "any" };
  schema.operations = [
    { id: "lookup", effect: "read", request: any, response: any },
    { id: "apply", effect: "command", request: any, response: any },
  ];
  const definition = { id: "custom", kind: "custom", title: "Custom", fields: [], lists: [], reads: [], actions: [], ...panel };
  schema.panels = [definition];
  let publishFrame;
  let sequence = 0;
  const editor = createEditor({
    schema,
    document,
    ...providers,
    documentOptions: policy ? { policy } : undefined,
    observations: {
      subscribe(_id, publish) {
        publishFrame = publish;
        return () => {};
      },
    },
  });
  t.after(() => editor.dispose());
  return {
    editor,
    model: editor.model,
    definition,
    runtime: editor.panel(definition.id),
    publishObservation(value) {
      publishFrame({ documentId: document.id, sequence: sequence++, annotations: [], panels: { [definition.id]: value } });
    },
  };
}

/** Selects a node, optionally leaving the primary target unset. */
function select(model, id = "a", primary = true) {
  const target = { kind: "node", id };
  model.select({ targets: [target], ...(primary ? { primary: target } : {}) });
}

/** Generated fields can edit only leaf bindings under panel values. */
test("read and observation roots stay read-only even when incorrectly declared writable", (t) => {
  // Arrange.
  const { runtime, publishObservation } = setup(t, {
    panel: {
      fields: [
        field("result", { binding: ["results", "search"] }),
        field("observation", { binding: ["observation", "status"] }),
        field("root", { binding: ["values"] }),
      ],
    },
  });

  // Populate the observation before attempting writes to each protected binding.
  // Act.
  runtime.setVisible(true);
  publishObservation({ status: "Ready" });
  // Assert.
  for (const id of ["result", "observation", "root"]) {
    assert.equal(runtime.fieldEditable(id), false);
    assert.equal(runtime.setField(id, "Invalid"), false);
  }
  assert.deepEqual(runtime.snapshot.state, { values: {}, results: {}, selection: {}, observation: { status: "Ready" } });
});

/** Panel conditions keep local values and the primary graph target in separate contexts. */
test("panel metadata field references use panel values while normalized target bindings use primary graph entity", (t) => {
  // Arrange.
  const { runtime, model } = setup(t, {
    panel: {
      initialValues: { enabled: true },
      fields: [
        field("enabled"),
        field("hinted", { metadata: [{ name: "EnableIf", values: { fieldName: "enabled" } }] }),
        field("normalized", { enabledWhen: { kind: "compare", input: path("target", "id"), operator: "equals", value: "a" } }),
      ],
    },
  });
  select(model);
  // Act.
  runtime.setVisible(true);
  // Assert.
  assert.equal(runtime.fieldEditable("hinted"), true);
  assert.equal(runtime.fieldEditable("normalized"), true);

  // Change only the graph target. The local metadata condition stays enabled.
  select(model, "b");
  assert.equal(runtime.fieldEditable("hinted"), true);
  assert.equal(runtime.fieldEditable("normalized"), false);
});

/** A panel edit resets direct dependents atomically and leaves graph history intact. */
test("explicit defaults and direct dependent resets are atomic local changes with cloned containers", (t) => {
  // Arrange.
  let nextSchema;
  const policy = { evaluate: ({ proposed }) => ({ kind: "accept", document: proposed, schema: nextSchema }) };
  const { runtime, definition, model } = setup(t, {
    policy,
    panel: {
      initialValues: { source: "old", child: "old", grandchild: "keep" },
      fields: [
        field("source"),
        field("child", { dependsOn: ["source"], defaultValue: { keys: [null] } }),
        field("grandchild", { dependsOn: ["child"], defaultValue: "reset" }),
      ],
    },
  });
  // Act.
  runtime.setVisible(true);

  // Only the child has a direct dependency on the edited field.
  runtime.setField("source", "new");
  // Assert.
  assert.deepEqual(runtime.snapshot.state.values, { source: "new", child: { keys: [null] }, grandchild: "keep" });

  // Reset removes a value when the field has no explicit default.
  runtime.resetField("source");
  assert.equal(Object.hasOwn(runtime.snapshot.state.values, "source"), false);
  assert.equal(model.canUndo, false);

  // Make the direct dependent read-only to test rejection of the whole edit.
  const changed = {
    ...definition,
    fields: [field("source"), field("child", { dependsOn: ["source"], readOnly: true, defaultValue: "forbidden" })],
  };
  nextSchema = { ...model.schema, panels: [changed] };
  model.transact("Update panel rules", (draft) => draft.set({ kind: "document" }, ["values", "updated"], true));
  runtime.setField("source", "blocked");
  assert.equal(Object.hasOwn(runtime.snapshot.state.values, "source"), false);
  assert.match(runtime.snapshot.error, /writable/);
});

/** A selection-triggered read refreshes once per eligible authored or visibility change. */
test("reads deduplicate combined triggers and refresh on an authored edit", async (t) => {
  // Arrange.
  let calls = 0;
  const { editor, runtime, model } = setup(t, {
    panel: { reads: [read("search", path("target", "id"), ["open", "selection", "input"])] },
    providers: {
      operations: {
        invoke: async () => {
          calls++;
          return ["result"];
        },
      },
    },
  });
  select(model);

  // Opening a selected panel starts one request even when its triggers overlap.
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.equal(calls, 1);
  assert.equal(runtime.snapshot.reads.search.status, "success");

  // Moving a node changes the authored context even with the same target selected.
  editor.graph.moveNodes(new Map([["a", { x: 25, y: 30 }]]));
  await flush();
  assert.equal(calls, 2);

  // Reopening independently activates the open trigger.
  runtime.setVisible(false);
  runtime.setVisible(true);
  await flush();
  assert.equal(calls, 3);
});

/** Required target bindings wait for a primary selection, while literal null reaches the provider. */
test("missing primary inputs suspend reads but explicit null remains a request value", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime, model } = setup(t, {
    panel: { reads: [read("target", path("target", "id"), ["open", "selection"]), read("nil", literal(null))] },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call);
          return [];
        },
      },
    },
  });

  // A target in the selection does not satisfy a primary-target binding.
  select(model, "a", false);
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.equal(runtime.snapshot.reads.target.status, "waiting");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].request, null);

  // Promoting the same node lets the waiting read start.
  select(model);
  await flush();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].request, "a");
});

/** Invalid automatic read declarations remain unavailable before provider dispatch. */
test("automatic command/unknown operation and missing providers fail before transport", async (t) => {
  // Arrange.
  let calls = 0;
  const { runtime } = setup(t, {
    panel: {
      reads: [
        { ...read("command"), operation: operation("apply") },
        { ...read("unknown"), operation: operation("missing") },
      ],
    },
    providers: {
      operations: {
        invoke: async () => {
          calls++;
          return null;
        },
      },
    },
  });

  // The transport is available, but neither invalid declaration can use it.
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.equal(calls, 0);
  assert.equal(runtime.snapshot.reads.command.status, "unavailable");
  assert.equal(runtime.snapshot.reads.unknown.status, "unavailable");

  // A valid read is also unavailable without its provider.
  const absent = setup(t, { panel: { reads: [read()] } });
  absent.runtime.setVisible(true);
  assert.equal(absent.runtime.snapshot.reads.lookup.status, "unavailable");
});

/** Explicit refresh can recover a manual read from a provider error. */
test("manual reads remain idle until requested and can recover from a provider failure", async (t) => {
  // Arrange.
  let calls = 0;
  const { runtime } = setup(t, {
    panel: { reads: [read("manual", literal(null), ["manual"])] },
    providers: {
      operations: {
        invoke: async () => {
          if (++calls === 1) {
            throw new Error("Offline");
          }

          return [];
        },
      },
    },
  });

  // Opening the panel leaves the manual read idle.
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.equal(calls, 0);

  // The first refresh fails. The next explicit refresh accepts an empty response.
  runtime.refreshRead("manual");
  await flush();
  assert.equal(runtime.snapshot.reads.manual.status, "error");
  runtime.refreshRead("manual");
  await flush();
  assert.equal(runtime.snapshot.reads.manual.status, "empty");
  assert.equal(calls, 2);
});

/** Parallel reads retain their responses when one response makes a dependent read eligible. */
test("concurrent independent reads retain both responses and resume initially missing result dependencies", async (t) => {
  // Arrange.
  const work = [];
  const { runtime } = setup(t, {
    panel: { reads: [read("first"), read("second"), read("dependent", path("panel", "results", "first", "id"))] },
    providers: {
      operations: {
        invoke: (call) => {
          const pending = deferred();
          work.push({ ...pending, call });
          return pending.promise;
        },
      },
    },
  });

  // Start the two independent reads. The dependent read waits for a source result.
  // Act.
  runtime.setVisible(true);
  // Assert.
  assert.equal(work.length, 2);

  // Completing the first source starts the dependent request while its sibling is pending.
  work[0].resolve({ id: "A" });
  await flush();
  assert.equal(work.length, 3);
  assert.equal(work[2].call.request, "A");
  work[1].resolve({ id: "B" });
  work[2].resolve({ id: "C" });
  await flush();
  assert.deepEqual(runtime.snapshot.state.results, { first: { id: "A" }, second: { id: "B" }, dependent: { id: "C" } });
});

/** Changing the primary node retires a read even if the old provider finishes later. */
test("selection changes abort stale reads and ignore providers that finish after retirement", async (t) => {
  // Arrange.
  const work = [];
  const { runtime, model } = setup(t, {
    panel: { reads: [read("search", path("target", "id"), ["open", "selection"])] },
    providers: {
      operations: {
        invoke: (call, signal) => {
          const pending = deferred();
          work.push({ ...pending, call, signal });
          return pending.promise;
        },
      },
    },
  });
  select(model);
  // Act.
  runtime.setVisible(true);

  // Switch targets before resolving either request.
  select(model, "b");
  // Assert.
  assert.equal(work[0].signal.aborted, true);
  assert.equal(work[1].call.request, "b");

  // Deliver the newer response first, then let the obsolete response arrive.
  work[1].resolve(["new"]);
  await flush();
  work[0].resolve(["old"]);
  await flush();
  assert.deepEqual(runtime.snapshot.state.results.search, ["new"]);
});

/** A new observation retires only pending reads whose resolved request changes. */
test("unrelated observations do not starve reads, but changed captured observation input retires them", async (t) => {
  // Arrange.
  const work = [];
  const { runtime, publishObservation } = setup(t, {
    panel: { reads: [read("plain"), read("observed", path("panel", "observation", "id"), ["manual"])] },
    providers: {
      operations: {
        invoke: (call, signal) => {
          const pending = deferred();
          work.push({ ...pending, call, signal });
          return pending.promise;
        },
      },
    },
  });
  // Act.
  runtime.setVisible(true);
  publishObservation({ id: "a" });
  runtime.refreshRead("observed");

  // A frame that changes an unbound value leaves both requests active.
  publishObservation({ id: "a", unrelated: 1 });
  // Assert.
  assert.equal(work[0].signal.aborted, false);
  assert.equal(work[1].signal.aborted, false);

  // Changing the bound ID retires the dependent request only.
  publishObservation({ id: "b" });
  assert.equal(work[0].signal.aborted, false);
  assert.equal(work[1].signal.aborted, true);
  work[0].resolve(["kept"]);
  work[1].resolve(["discard"]);
  await flush();
  assert.deepEqual(runtime.snapshot.state.results, { plain: ["kept"] });
});

/** Refreshing rows immediately disables actions that depend on the previous row selection. */
test("starting a refresh removes old row action candidates before transport completes", async (t) => {
  // Arrange.
  const waiting = deferred();
  let calls = 0;
  const { runtime } = setup(t, {
    panel: {
      lists: [{ id: "items", label: "Items", items: path("panel", "results", "search"), rowKey: ["id"], columns: [] }],
      reads: [read("search", literal(null), ["open", "manual"])],
      actions: [action("apply", path("panel", "selection", "items", 0))],
    },
    providers: { operations: { invoke: async () => (++calls === 1 ? [{ id: "a" }] : waiting.promise) } },
  });
  // Act.
  runtime.setVisible(true);
  await flush();
  runtime.selectRows("items", ["a"]);
  // Assert.
  assert.equal(runtime.actionEnabled("apply"), true);

  // Leave the refresh pending while checking that its old row is no longer actionable.
  runtime.refreshRead("search");
  assert.deepEqual(runtime.snapshot.state.selection.items, []);
  assert.equal(runtime.actionEnabled("apply"), false);
  waiting.resolve([]);
  await flush();
});

/** A changed observation clears an accepted result without replaying an open-only read. */
test("accepted observation-bound read results retire when their request inputs change", async (t) => {
  // Arrange.
  let calls = 0;
  const { runtime, publishObservation } = setup(t, {
    panel: { reads: [read("observed", path("panel", "observation", "id"), ["open"])] },
    providers: {
      operations: {
        invoke: async () => {
          calls++;
          return { accepted: true };
        },
      },
    },
  });
  publishObservation({ id: "a" });
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.deepEqual(runtime.snapshot.state.results.observed, { accepted: true });

  // The new ID makes the old result obsolete but supplies no new trigger.
  publishObservation({ id: "b" });
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "observed"), false);
  assert.equal(runtime.snapshot.reads.observed.status, "waiting");
  assert.equal(calls, 1);
});

/** Input-triggered reads compare resolved requests when unrelated local selection changes. */
test("row selection does not replay a search whose input binding is unchanged", async (t) => {
  // Arrange.
  let calls = 0;
  const { runtime } = setup(t, {
    panel: {
      initialValues: { query: "same" },
      fields: [field("query")],
      lists: [{ id: "items", label: "Items", items: path("panel", "results", "search"), rowKey: ["id"], columns: [] }],
      reads: [read("search", path("panel", "values", "query"), ["open", "input"])],
    },
    providers: {
      operations: {
        invoke: async () => {
          calls++;
          return [{ id: "a" }];
        },
      },
    },
  });
  // Act.
  runtime.setVisible(true);
  await flush();

  // Selecting a result changes local state but leaves the query unchanged.
  runtime.selectRows("items", ["a"]);
  await flush();
  // Assert.
  assert.equal(calls, 1);
  assert.deepEqual(runtime.snapshot.state.selection.items, ["a"]);
  assert.deepEqual(runtime.snapshot.state.results.search, [{ id: "a" }]);

  // Editing the bound query triggers one replacement request.
  runtime.setField("query", "new");
  await flush();
  assert.equal(calls, 2);
});

/** Reopening a panel preserves a manual read's result and its selected row. */
test("manual-only accepted results and row selection survive visibility changes without replay", async (t) => {
  // Arrange.
  let calls = 0;
  const { runtime } = setup(t, {
    panel: {
      lists: [{ id: "items", label: "Items", items: path("panel", "results", "manual"), rowKey: ["id"], columns: [] }],
      reads: [read("manual", literal(null), ["manual"])],
    },
    providers: {
      operations: {
        invoke: async () => {
          calls++;
          return [{ id: "a" }];
        },
      },
    },
  });
  // Act.
  runtime.setVisible(true);
  runtime.refreshRead("manual");
  await flush();
  runtime.selectRows("items", ["a"]);

  // Reopen after accepting a manual response and selecting one row.
  runtime.setVisible(false);
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.equal(calls, 1);
  assert.equal(runtime.snapshot.reads.manual.status, "success");
  assert.deepEqual(runtime.snapshot.state.results.manual, [{ id: "a" }]);
  assert.deepEqual(runtime.snapshot.state.selection.items, ["a"]);
});

/** Selection reads retain accepted results while hidden and coalesce deferred target changes. */
test("selection reads retain accepted rows across tabs and refresh the latest hidden selection", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime, model } = setup(t, {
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
  // Act.
  runtime.setVisible(true);
  await flush();

  // Close and reopen without a selection change to check that the accepted row persists.
  runtime.selectRows("items", ["a"]);
  runtime.setVisible(false);
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.deepEqual(calls, ["a"]);
  assert.deepEqual(runtime.snapshot.state.selection.items, ["a"]);
  runtime.setVisible(false);

  // Change targets repeatedly while the panel is hidden.
  for (const id of ["b", "a", "b"]) {
    select(model, id);
  }
  assert.deepEqual(calls, ["a"]);
  runtime.setVisible(true);
  await flush();

  // Reopening reads only the final target and removes the previous row selection.
  assert.deepEqual(calls, ["a", "b"]);
  assert.deepEqual(runtime.snapshot.state.results.search, [{ id: "b" }]);
  assert.deepEqual(runtime.snapshot.state.selection.items, []);
});

/** Hidden authored edits defer selection-triggered reads without activating a manual read. */
test("authored changes while hidden refresh selection reads without activating manual-only reads", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime, model } = setup(t, {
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
  // Act.
  model.transact("Initial count", (draft) => draft.set({ kind: "document" }, ["values", "count"], 0));
  runtime.setVisible(true);
  await flush();
  runtime.setVisible(false);

  // Edit the bound document value while the panel is hidden.
  for (const count of [1, 2]) {
    model.transact("Update count", (draft) => draft.set({ kind: "document" }, ["values", "count"], count));
  }
  // Assert.
  assert.deepEqual(calls, [0]);
  runtime.setVisible(true);
  await flush();

  // Reopening reads the latest authored value once.
  assert.deepEqual(calls, [0, 2]);
  assert.equal(runtime.snapshot.state.results.counter, 2);
  assert.equal(runtime.snapshot.reads.manual.status, "idle");
});

/** Reopening resumes an interrupted read while preserving an accepted sibling's rows. */
test("reopening resumes interrupted selection reads without refreshing accepted sibling results", async (t) => {
  // Arrange.
  const pending = deferred();
  const calls = [];
  let slowCalls = 0;
  let interrupted;
  const { runtime, model } = setup(t, {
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
  // Act.
  runtime.setVisible(true);
  await flush();
  runtime.selectRows("items", ["keep"]);

  // Hide the panel while the slow request is pending.
  runtime.setVisible(false);
  // Assert.
  assert.equal(interrupted.aborted, true);
  runtime.setVisible(true);
  await flush();

  // Deliver the retired response after reopening has produced its replacement.
  pending.resolve(["obsolete"]);
  await flush();
  assert.deepEqual(calls, ["stable", "slow", "slow"]);
  assert.deepEqual(runtime.snapshot.state.results.slow, ["resumed"]);
  assert.deepEqual(runtime.snapshot.state.selection.items, ["keep"]);
});

/** Hiding inside the first loading notification leaves all unstarted selection reads eligible to resume. */
test("hiding from a loading notification preserves every unstarted deferred selection read", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime, model } = setup(t, {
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
  // Act.
  runtime.setVisible(false);

  // Hide the panel from the notification, before the provider starts.
  const stop = runtime.subscribe(() => {
    if (runtime.snapshot.reads.first.status === "loading") {
      runtime.setVisible(false);
    }
  });
  runtime.setVisible(true);
  await flush();

  // Remove the hiding listener before reopening and expect both requests to start.
  stop();
  // Assert.
  assert.deepEqual(calls, []);
  runtime.setVisible(true);
  await flush();
  assert.deepEqual(calls, ["first", "second"]);
  assert.equal(runtime.snapshot.state.results.second, "second");
});

/** Reopening can resume a dependent read without replaying its already accepted source. */
test("hiding from a dependent loading notification does not replay its accepted source read", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime, model } = setup(t, {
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

  // Hide when the source has resolved and the dependent announces loading.
  // Act.
  const stop = runtime.subscribe(() => {
    if (runtime.snapshot.reads.dependent.status === "loading") {
      runtime.setVisible(false);
    }
  });
  runtime.setVisible(true);
  await flush();

  // Reopen without the hiding listener. Only the dependent request is still needed.
  stop();
  // Assert.
  assert.deepEqual(calls, ["source"]);
  assert.equal(runtime.snapshot.reads.source.status, "success");
  runtime.setVisible(true);
  await flush();
  assert.deepEqual(calls, ["source", "child"]);
  assert.deepEqual(runtime.snapshot.state.results.source, { id: "child" });
  assert.equal(runtime.snapshot.state.results.dependent, "child result");
});

/** Accepted action edits and undo both refresh authored read context without dropping action feedback on completion. */
test("action-authored context refreshes declared reads while retaining completed action feedback", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime, model } = setup(t, {
    panel: { reads: [read("counter", path("document", "values", "count"), ["open", "selection"])], actions: [action()] },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call.request);
          return call.request;
        },
      },
      actions: {
        execute: async (request) => {
          request.document.values.count = 1;
          return { value: { saved: true }, document: request.document };
        },
      },
    },
  });
  // Act.
  model.transact("Initial count", (draft) => draft.set({ kind: "document" }, ["values", "count"], 0));
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.deepEqual(calls, [0]);

  // Accept a document candidate and read its updated count.
  await runtime.runAction("apply");
  await flush();
  assert.deepEqual(calls, [0, 1]);
  assert.equal(runtime.snapshot.state.results.counter, 1);
  assert.deepEqual(runtime.snapshot.state.results.apply, { saved: true });
  assert.equal(runtime.snapshot.actions.apply.status, "success");
  assert.equal(model.snapshot.document.values.count, 1);

  // Undo restores the original count and refreshes the same read.
  model.undo();
  await flush();
  assert.equal(model.snapshot.document.values.count, 0);
  assert.deepEqual(calls, [0, 1, 0]);
});

/** A data-only command can supply a waiting read's input without changing authored history. */
test("data-only action results resume already-triggered missing reads without replaying actions", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime, model } = setup(t, {
    panel: { reads: [read("detail", path("panel", "results", "apply", "id"), ["open"])], actions: [action()] },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call.operationId);
          return call.operationId === "apply" ? { id: "new" } : { title: call.request };
        },
      },
    },
  });

  // Open the panel with no command result for its detail read.
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.equal(runtime.snapshot.reads.detail.status, "waiting");
  assert.deepEqual(calls, []);

  // The explicit command provides the missing ID and resumes the waiting read.
  await runtime.runAction("apply");
  await flush();
  assert.deepEqual(calls, ["apply", "lookup"]);
  assert.deepEqual(runtime.snapshot.state.results.detail, { title: "new" });
  assert.deepEqual(runtime.snapshot.state.results.apply, { id: "new" });
  assert.equal(runtime.snapshot.actions.apply.status, "success");
  assert.equal(model.canUndo, false);
});

/** Supplying local input resumes an eligible waiting read but leaves manual-only reads idle. */
test("providing local input resumes an armed missing read while manual-only reads remain unarmed", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime } = setup(t, {
    panel: {
      fields: [field("query")],
      reads: [
        read("opened", path("panel", "values", "query"), ["open"]),
        read("manual", path("panel", "values", "query"), ["manual"]),
      ],
    },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call.request);
          return { query: call.request };
        },
      },
    },
  });
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.equal(runtime.snapshot.reads.opened.status, "waiting");
  assert.deepEqual(calls, []);

  // Supply the input missing when the panel opened.
  runtime.setField("query", "now");
  await flush();
  assert.deepEqual(calls, ["now"]);
  assert.deepEqual(runtime.snapshot.state.results.opened, { query: "now" });
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "manual"), false);

  // After the open-only read succeeds, another edit supplies no new trigger.
  runtime.setField("query", "later");
  await flush();
  assert.deepEqual(calls, ["now"], "accepted open-only reads do not replay after another input edit");
});

/** Invalidating a source retires pending dependents regardless of declaration order. */
test("input invalidation retires reverse-declared pending result dependencies without replaying open-only reads", async (t) => {
  // Arrange.
  const work = [];
  const { runtime } = setup(t, {
    panel: {
      initialValues: { query: "first" },
      fields: [field("query")],
      reads: [read("dependent", path("panel", "results", "source", "id")), read("source", path("panel", "values", "query"))],
    },
    providers: {
      operations: {
        invoke: (call, signal) => {
          const pending = deferred();
          work.push({ ...pending, call, signal });
          return pending.promise;
        },
      },
    },
  });
  // Act.
  runtime.setVisible(true);
  // Assert.
  assert.equal(work.length, 1);
  assert.equal(work[0].call.request, "first");

  // Resolve the source while the dependent, declared first, is waiting.
  work[0].resolve({ id: "source-row" });
  await flush();
  assert.equal(work.length, 2);
  assert.equal(work[1].call.request, "source-row");

  // Invalidate the source while its dependent is in flight.
  runtime.setField("query", "second");
  assert.equal(work[1].signal.aborted, true);
  assert.equal(runtime.snapshot.reads.dependent.status, "waiting");
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "source"), false);
  assert.equal(work.length, 2, "open-only source does not replay for an input edit");

  // The retired response cannot restore the invalidated dependent result.
  work[1].resolve({ detail: "obsolete" });
  await flush();
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "dependent"), false);
  assert.equal(runtime.snapshot.reads.dependent.status, "waiting");
});

/** Invalidating a source clears accepted downstream results regardless of declaration order. */
test("input invalidation clears accepted reverse-declared dependent results until required data returns", async (t) => {
  // Arrange.
  const calls = [];
  const { runtime } = setup(t, {
    panel: {
      initialValues: { query: "first" },
      fields: [field("query")],
      reads: [read("dependent", path("panel", "results", "source", "id")), read("source", path("panel", "values", "query"))],
    },
    providers: {
      operations: {
        invoke: async (call) => {
          calls.push(call.request);
          return call.request === "first" ? { id: "source-row" } : { detail: "accepted" };
        },
      },
    },
  });
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.deepEqual(runtime.snapshot.state.results.dependent, { detail: "accepted" });

  // Both reads already succeeded. Changing the source input clears both results.
  runtime.setField("query", "second");
  await flush();
  assert.deepEqual(runtime.snapshot.state.results, {});
  assert.equal(runtime.snapshot.reads.dependent.status, "waiting");
  assert.deepEqual(calls, ["first", "source-row"]);
});

/** A rejected command candidate leaves history intact and requires explicit retry. */
test("policy rejection preserves graph data and does not replay a command", async (t) => {
  // Arrange.
  let calls = 0;
  const { runtime, model } = setup(t, {
    policy: { evaluate: () => ({ kind: "reject", diagnostics: [{ code: "locked", severity: "error", message: "Locked" }] }) },
    panel: { actions: [action()] },
    providers: {
      actions: {
        execute: async (request) => {
          calls++;
          request.document.values.changed = true;
          return { value: null, document: request.document };
        },
      },
    },
  });
  // Act.
  runtime.setVisible(true);

  // Request an edit that the document policy rejects.
  await runtime.runAction("apply");
  // Assert.
  assert.equal(runtime.snapshot.actions.apply.status, "error");
  assert.match(runtime.snapshot.actions.apply.message, /Locked/);
  assert.equal(model.canUndo, false);
  assert.equal(calls, 1);

  // A later visibility update does not replay the failed command.
  runtime.setVisible(true);
  await flush();
  assert.equal(calls, 1);
});

/** A changed local request input prevents a pending action from publishing an obsolete document candidate. */
test("panel input changes retire pending actions and discard their graph candidates", async (t) => {
  // Arrange.
  const work = [];
  const { runtime, model } = setup(t, {
    panel: {
      initialValues: { query: "a" },
      fields: [field("query")],
      actions: [action("apply", path("panel", "values", "query"))],
    },
    providers: {
      actions: {
        execute: (request, signal) => {
          const pending = deferred();
          work.push({ ...pending, request, signal });
          return pending.promise;
        },
      },
    },
  });
  select(model);
  // Act.
  runtime.setVisible(true);
  const first = runtime.runAction("apply");

  // Change the request input while the original command remains in flight.
  runtime.setField("query", "b");
  // Assert.
  assert.equal(work[0].signal.aborted, true);

  // Let the provider finish despite cancellation and verify its candidate has no effect.
  work[0].request.document.values.old = true;
  work[0].resolve({ value: "old", document: work[0].request.document });
  await first;
  assert.equal(model.canUndo, false);
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "apply"), false);
});

/** Opaque local values survive bindings whose nested path cannot be traversed. */
test("malformed nested inputs suspend bindings without crashing or losing opaque local values", (t) => {
  // Arrange.
  const { runtime } = setup(t, {
    panel: {
      initialValues: { details: [] },
      fields: [field("nested", { binding: ["values", "details", "name"] })],
      actions: [action("apply", path("panel", "values", "details", "name"))],
    },
    providers: { operations: { invoke: async () => null } },
  });

  // An array cannot supply this named child binding.
  // Act.
  runtime.setVisible(true);
  // Assert.
  assert.equal(runtime.fieldEditable("nested"), false);
  assert.equal(runtime.actionEnabled("apply"), false);
  runtime.setField("nested", "invalid");
  assert.deepEqual(runtime.snapshot.state.values, { details: [] });
});

/** Generated panel reads, list selections, and local inputs accept reserved property names as data. */
test("reserved operation/list/input identities remain own data properties", async (t) => {
  // Arrange.
  const initialValues = JSON.parse('{"__proto__":{"keep":true}}');
  const { runtime } = setup(t, {
    panel: {
      initialValues,
      fields: [field("reserved", { binding: ["values", "__proto__", "keep"] })],
      reads: [read("__proto__")],
      lists: [{ id: "__proto__", label: "Reserved", items: path("panel", "results", "__proto__"), rowKey: ["id"], columns: [] }],
    },
    providers: { operations: { invoke: async () => [{ id: "constructor" }] } },
  });

  // Exercise the reserved names through the same public operations as ordinary IDs.
  // Act.
  runtime.setVisible(true);
  await flush();
  // Assert.
  assert.equal(Object.hasOwn(runtime.snapshot.state.results, "__proto__"), true);
  runtime.selectRows("__proto__", ["constructor"]);
  assert.deepEqual(runtime.snapshot.state.selection.__proto__, ["constructor"]);
  runtime.setField("reserved", false);
  assert.equal(runtime.snapshot.state.values.__proto__.keep, false);
  assert.equal({}.keep, undefined);
});

/** Closing a hidden panel prevents late provider results from publishing into a newly opened handle. */
test("hidden and disposed runtimes reject late results even when providers ignore cancellation", async (t) => {
  // Arrange.
  const pending = deferred();
  let signal;
  const { editor, runtime } = setup(t, {
    panel: { reads: [read()] },
    providers: {
      operations: {
        invoke: (_, captured) => {
          signal = captured;
          return pending.promise;
        },
      },
    },
  });
  let publications = 0;
  runtime.subscribe(() => publications++);

  // Start a pending read, then hide the original panel to cancel it.
  // Act.
  runtime.setVisible(true);
  runtime.setVisible(false);
  // Assert.
  assert.equal(signal.aborted, true);

  // Close the runtime before allowing its provider to return a late result.
  editor.closePanel("custom");
  const before = publications;
  pending.resolve(["late"]);
  await flush();
  assert.equal(publications, before);
  assert.deepEqual(editor.panel("custom").snapshot.state.results, {});
});
