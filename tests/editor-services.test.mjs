import assert from "node:assert/strict";
import test from "node:test";
import { EditorServices } from "../dist/application/operations/index.js";
import { RequestScope } from "../dist/application/operations/index.js";
import { createMetadataHintRegistry } from "../dist/workbench/fields/metadata-registry.js";
import { isFieldEnabled, isFieldVisible } from "../dist/workbench/fields/metadata.js";
import { buildSchemaFieldLayout } from "../dist/workbench/fields/layout-model.js";

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const call = () => ({ operationId: "lookup", request: { query: "a" }, context: { documentId: "draft", changeId: "0", selection: { targets: [] } } });

test("services resolve focused provider fallbacks and detach input and output data", async () => {
  const calls = [];
  const result = { values: ["kept"] };
  const services = new EditorServices({
    dataOptions: { async load(request) { calls.push("options"); request.request.query = "changed"; return result; } },
    operations: { async invoke() { calls.push("operation"); return result; } },
    actions: { async execute(request) { calls.push("action"); request.document.values.changed = true; return { value: result }; } }
  });
  const request = call(), document = { values: {} }, signal = new AbortController().signal;
  const options = await services.loadOptions(request, signal);
  options.values.push("mutated");
  assert.equal(request.request.query, "a"); assert.deepEqual(result, { values: ["kept"] });
  await services.read(request, signal); await services.runAction(request, document, signal);
  assert.deepEqual(document.values, {}); assert.deepEqual(calls, ["options", "operation", "action"]);
  const fallback = new EditorServices({ operations: { async invoke() { return { fallback: true }; } } });
  assert.deepEqual(await fallback.loadOptions(request, signal), { fallback: true });
  assert.deepEqual(await fallback.runAction(request, document, signal), { value: { fallback: true } });
  await assert.rejects(new EditorServices().read(request, signal), /No operation provider/);
});

test("request scope retires late results and failures even when cancellation is ignored", async () => {
  const scope = new RequestScope(), first = deferred(), second = deferred(), published = [];
  const stale = scope.run("first", () => first.promise, value => published.push(value));
  scope.retire();
  const fresh = scope.run("second", () => second.promise, value => published.push(value));
  first.resolve("old"); second.resolve("new");
  assert.equal(await stale, false); assert.equal(await fresh, true); assert.deepEqual(published, ["new"]);
  const failing = deferred();
  const retiredFailure = scope.run("error", () => failing.promise, value => published.push(value));
  scope.dispose(); failing.reject(new Error("obsolete failure"));
  assert.equal(await retiredFailure, false);
  assert.equal(await scope.run("disposed", async () => "unreachable", value => published.push(value)), false);
  assert.deepEqual(published, ["new"]);
});

test("request scope supports concurrent requests and checks context again before publishing", async () => {
  const scope = new RequestScope(), pending = deferred(); let context = "a";
  const first = scope.run(context, () => pending.promise, () => assert.fail("obsolete context published"), captured => captured === context);
  const second = scope.run("independent", async () => "kept", value => assert.equal(value, "kept"));
  context = "b"; pending.resolve("old");
  assert.equal(await first, false); assert.equal(await second, true);
  await assert.rejects(scope.run("current", async () => { throw new Error("current failure"); }, () => {}), /current failure/);
  scope.dispose(); scope.dispose();
});

test("observation subscriptions detach frames and clean up once on abort or disposal", () => {
  let publish, cleanups = 0;
  const services = new EditorServices({ observations: { subscribe(_id, callback) { publish = callback; return () => cleanups++; } } });
  const controller = new AbortController(), frames = [];
  const dispose = services.subscribeObservations("draft", frame => { frames.push(frame); frame.annotations.push("local"); }, controller.signal);
  const frame = { documentId: "draft", sequence: 1, annotations: [] };
  publish(frame); assert.deepEqual(frame.annotations, []);
  controller.abort(); dispose(); publish(frame);
  assert.equal(cleanups, 1); assert.equal(frames.length, 1);
});

test("metadata registries isolate custom conditions and preserve normalized schema precedence", () => {
  const registry = createMetadataHintRegistry(), other = createMetadataHintRegistry();
  const remove = registry.register({ name: "HostAvailable", scopes: ["field"], enabled: entry => entry.values.allowed === true });
  const field = { id: "name", label: "Name", binding: ["name"], control: "text", value: { type: "string" }, metadata: [{ name: "HostAvailable", values: { allowed: false } }] };
  assert.equal(isFieldEnabled(field, [field], {}, {}, registry), false);
  assert.equal(isFieldEnabled(field, [field], {}, {}, other), true);
  const normalized = { ...field, enabledWhen: { kind: "all", conditions: [] } };
  assert.equal(isFieldEnabled(normalized, [normalized], {}, {}, registry), true);
  assert.equal(isFieldEnabled({ ...normalized, readOnly: true }, [normalized], {}, {}, registry), false);
  assert.equal(isFieldVisible({ ...field, metadata: [{ name: "Unknown", values: {} }] }, [field], {}, {}, registry), true);
  assert.throws(() => registry.register({ name: "HostAvailable", scopes: ["field"] }), /already registered/);
  remove(); remove(); assert.equal(registry.get("HostAvailable"), undefined);
});

test("metadata layout adapters compose host group hints without changing the authored field", () => {
  const registry = createMetadataHintRegistry([{ name: "HostSection", scopes: ["layout"], layout: entry => [{ name: "FoldoutGroup", values: { groupId: entry.values.section, expanded: false } }] }]);
  const field = { id: "name", label: "Name", binding: ["name"], control: "text", value: { type: "string" }, metadata: [{ name: "HostSection", values: { section: "Details" } }] };
  const layout = buildSchemaFieldLayout([field], registry);
  assert.equal(layout[0].kind, "foldout"); assert.equal(layout[0].groupId, "Details"); assert.equal(layout[0].expanded, false);
  assert.deepEqual(field.metadata, [{ name: "HostSection", values: { section: "Details" } }]);
});
