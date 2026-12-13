import assert from "node:assert/strict";
import test from "node:test";
import { createEditor, createFieldMetadataRegistry, EditorServices, RequestScope } from "@flowgraph/editor";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

const call = () => ({
  operationId: "lookup",
  request: { query: "a" },
  context: { documentId: "draft", changeId: "0", selection: { targets: [] } },
});

/** Provider routing preserves host and editor ownership of requests, results and document candidates. */
test("services prefer focused providers, support operation fallbacks and detach requests and responses", async () => {
  // Arrange.
  const calls = [];
  const result = { values: ["kept"] };
  const services = new EditorServices({
    dataOptions: {
      async load(request) {
        calls.push("options");
        request.request.query = "changed";
        return result;
      },
    },
    operations: {
      async invoke() {
        calls.push("operation");
        return result;
      },
    },
    actions: {
      async execute(request) {
        calls.push("action");
        request.document.values.changed = true;
        return { value: result };
      },
    },
  });
  const request = call();
  const document = { values: {} };
  const { signal } = new AbortController();

  // Mutate data on both sides of the focused options provider boundary.
  const options = await services.loadOptions(request, signal);
  options.values.push("mutated");
  assert.equal(request.request.query, "a");
  assert.deepEqual(result, { values: ["kept"] });

  // Reads use the operation provider, while actions use the document-aware provider.
  await services.read(request, signal);
  // Act.
  await services.runAction(request, document, signal);
  // Assert.
  assert.deepEqual(document.values, {});
  assert.deepEqual(calls, ["options", "operation", "action"]);

  // The generic provider is a fallback when a focused capability is absent.
  const fallback = new EditorServices({ operations: { invoke: async () => ({ fallback: true }) } });
  assert.deepEqual(await fallback.loadOptions(request, signal), { fallback: true });
  assert.deepEqual(await fallback.runAction(request, document, signal), { value: { fallback: true } });
  await assert.rejects(new EditorServices().read(request, signal), /No operation provider/);
});

/** Retired work cannot publish a success or a failure even when its provider ignores cancellation. */
test("request scope retires late results and failures even when cancellation is ignored", async () => {
  // Arrange.
  const scope = new RequestScope();
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const published = [];
  const stale = scope.run(
    "first",
    () => first.promise,
    (value) => published.push(value),
  );

  // Start new work after retirement, then deliver both results.
  scope.retire();
  const fresh = scope.run(
    "second",
    () => second.promise,
    (value) => published.push(value),
  );
  // Act.
  first.resolve("old");
  second.resolve("new");
  // Assert.
  assert.equal(await stale, false);
  assert.equal(await fresh, true);
  assert.deepEqual(published, ["new"]);

  const failing = Promise.withResolvers();
  const retiredFailure = scope.run(
    "error",
    () => failing.promise,
    (value) => published.push(value),
  );

  // Dispose with an in-flight failure and verify later work is also blocked.
  scope.dispose();
  failing.reject(new Error("obsolete failure"));
  assert.equal(await retiredFailure, false);
  assert.equal(
    await scope.run(
      "disposed",
      async () => "unreachable",
      (value) => published.push(value),
    ),
    false,
  );
  assert.deepEqual(published, ["new"]);
});

/** Concurrent requests publish independently and check their context at settlement. */
test("request scope supports concurrency and checks context again before publishing", async () => {
  // Arrange.
  const scope = new RequestScope();
  const pending = Promise.withResolvers();
  let context = "a";

  // Start two requests. Only the pending request depends on the mutable context.
  const first = scope.run(
    context,
    () => pending.promise,
    () => assert.fail("Obsolete context published"),
    (captured) => captured === context,
  );
  const second = scope.run(
    "independent",
    async () => "kept",
    (value) => assert.equal(value, "kept"),
  );
  context = "b";
  // Act.
  pending.resolve("old");
  // Assert.
  assert.equal(await first, false);
  assert.equal(await second, true);

  // A current failure still reaches the caller.
  await assert.rejects(
    scope.run(
      "current",
      async () => {
        throw new Error("current failure");
      },
      () => {},
    ),
    /current failure/,
  );
  scope.dispose();
});

/** Observation services detach frame data and release the provider once after abort. */
test("observation service detaches frames and releases an aborted subscription once", () => {
  // Arrange.
  let publish;
  let cleanups = 0;
  const services = new EditorServices({
    observations: {
      subscribe(_id, callback) {
        publish = callback;
        return () => {
          cleanups++;
        };
      },
    },
  });
  const controller = new AbortController();
  const frames = [];
  const dispose = services.subscribeObservations(
    "draft",
    (frame) => {
      frames.push(frame);
      frame.annotations.push("local");
    },
    controller.signal,
  );
  const frame = { documentId: "draft", sequence: 1, annotations: [] };

  // The consumer may mutate its delivered copy without changing the provider's frame.
  publish(frame);
  // Act and assert.
  assert.deepEqual(frame.annotations, []);

  // Aborting and disposing the same subscription leave no active callback.
  controller.abort();
  dispose();
  publish(frame);
  assert.equal(cleanups, 1);
  assert.equal(frames.length, 1);
});

/** Host metadata remains scoped to its registry and explicit field rules take precedence. */
test("custom metadata affects only its own inspector and yields to explicit field rules", (t) => {
  // Arrange.
  const registry = createFieldMetadataRegistry();
  const hint = { name: "HostAvailable", scopes: ["field"], enabled: (entry) => entry.values.allowed === true };
  const unregister = registry.register(hint);

  const { schema, document } = editingFixture();
  const field = {
    id: "hostField",
    label: "Host field",
    binding: ["values", "hostField"],
    control: "text",
    value: { type: "string" },
    metadata: [{ name: hint.name, values: { allowed: false } }],
  };
  schema.fields = [
    field,
    { ...field, id: "normalized", binding: ["values", "normalized"], enabledWhen: { kind: "all", conditions: [] } },
    { ...field, id: "locked", binding: ["values", "locked"], readOnly: true },
  ];
  const first = createEditor({ schema, document, metadataHints: registry });
  const second = createEditor({ schema, document, metadataHints: createFieldMetadataRegistry() });
  // Act.
  t.after(() => first.dispose());
  t.after(() => second.dispose());

  const custom = first.openInspector({ target: "document" });
  const ordinary = second.openInspector({ target: "document" });
  const enabled = (inspector) => Object.fromEntries(inspector.capture().fields.map((state) => [state.field.id, state.enabled]));

  // Only the inspector using the host registry applies its predicate.
  // Assert.
  assert.deepEqual(enabled(custom), { hostField: false, normalized: true, locked: false });
  assert.deepEqual(enabled(ordinary), { hostField: true, normalized: true, locked: false });

  assert.throws(() => registry.register(hint), /already registered/);

  // Unregistering removes custom behavior from the active inspector.
  unregister();
  unregister();
  assert.equal(enabled(custom).hostField, true);
});
