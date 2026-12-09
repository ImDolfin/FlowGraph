import assert from "node:assert/strict";
import test from "node:test";
import { matchesCondition, resolveBinding } from "../dist/model/bindings/evaluate.js";
import { InspectorOptions } from "../dist/workbench/inspector/options.js";

const path = (...keys) => ({ source: "target", path: keys });
const literal = value => ({ source: "literal", value });
const compare = (input, operator, value) => ({ kind: "compare", input, operator, ...(value === undefined ? {} : { value }) });
const schema = { operations: [{ id: "assets", effect: "read" }, { id: "mutate", effect: "command" }] };
const context = { documentId: "draft", changeId: "0", selection: { targets: [], primary: undefined } };
delete context.selection.primary;
const source = (extra = {}) => ({ kind: "operation", operation: { operationId: "assets", request: literal({ query: "" }) }, items: ["rows"], value: ["id"], label: ["title"], ...extra });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

test("cached option projections are synchronous, detached and distinguish empty success from pending", async () => {
  const pending = deferred(), options = new InspectorOptions({ load: () => pending.promise });
  assert.equal(options.peek(source(), schema, {}, context), undefined);
  const request = options.load(source(), schema, {}, context);
  assert.equal(options.peek(source(), schema, {}, context), undefined);
  pending.resolve({ rows: [] }); await request;
  assert.deepEqual(options.peek(source(), schema, {}, context), []);
  options.peek(source(), schema, {}, context).push({ value: 1, label: "local" });
  assert.deepEqual(options.peek(source(), schema, {}, context), []);
  options.retire(); assert.equal(options.peek(source(), schema, {}, context), undefined);
  options.dispose();
});

test("cached option lookup suspends malformed authored and response paths without throwing during render", async () => {
  const options = new InspectorOptions({ async load() { return { rows: [] }; } });
  const malformedRequest = source({ operation: { operationId: "assets", request: path("details", "name") } });
  assert.equal(options.peek(malformedRequest, schema, { target: { details: [] } }, context), undefined);
  await options.load(source(), schema, {}, context);
  assert.equal(options.peek(source({ items: ["rows", "name"] }), schema, {}, context), undefined);
  await assert.rejects(options.load(source({ items: ["rows", "name"] }), schema, {}, context), /numeric indices/);
  options.dispose();
});

test("bindings retain exact paths, missing/null distinction and literal prototype keys", () => {
  const target = JSON.parse('{"Asset.Name":"first","asset.name":"second","values":[null,{"__proto__":{"retained":true}}]}');
  const roots = { target };
  assert.deepEqual(resolveBinding(path("Asset.Name"), roots), { found: true, value: "first" });
  assert.deepEqual(resolveBinding(path("ASSET.NAME"), roots), { found: false });
  assert.deepEqual(resolveBinding(path("values", 0), roots), { found: true, value: null });
  assert.deepEqual(resolveBinding(path("values", 1, "__proto__"), roots), { found: true, value: { retained: true } });
  assert.deepEqual(resolveBinding(path("constructor"), roots), { found: false });
  assert.deepEqual(resolveBinding({ source: "panel", path: [] }, roots), { found: false });
  const resolved = resolveBinding(path("values"), roots);
  resolved.value.push("detached");
  assert.equal(target.values.length, 2);
  assert.throws(() => resolveBinding(path("values", "0"), roots), /numeric indices/);
});

test("object and array compositions suspend on missing children without coercing null", () => {
  const properties = JSON.parse('{"__proto__":{"source":"literal","value":{"kept":true}}}');
  const result = resolveBinding({ source: "object", properties: { ...properties, list: { source: "array", items: [literal(null), literal(3)] } } }, {});
  assert.equal(Object.hasOwn(result.value, "__proto__"), true);
  assert.deepEqual(result.value.__proto__, { kept: true });
  assert.deepEqual(result.value.list, [null, 3]);
  assert.equal({}.kept, undefined);
  assert.deepEqual(resolveBinding({ source: "object", properties: { required: path("missing") } }, { target: {} }), { found: false });
  assert.deepEqual(resolveBinding({ source: "array", items: [literal(1), path("missing")] }, { target: {} }), { found: false });
});

test("conditions use structural typed comparisons and finite boolean composition", () => {
  const roots = { target: { number: 1, nil: null, object: { a: [false, "x"] }, array: [], text: "", zero: 0, enabled: false } };
  assert.equal(matchesCondition(undefined, roots), true);
  assert.equal(matchesCondition(compare(path("number"), "equals", "1"), roots), false);
  assert.equal(matchesCondition(compare(path("object"), "equals", { a: [false, "x"] }), roots), true);
  assert.equal(matchesCondition(compare(path("nil"), "exists"), roots), true);
  assert.equal(matchesCondition(compare(path("missing"), "exists"), roots), false);
  assert.equal(matchesCondition(compare(path("missing"), "equals", null), roots), false);
  for (const key of ["nil", "missing", "text", "zero", "enabled"]) assert.equal(matchesCondition(compare(path(key), "truthy"), roots), false);
  assert.equal(matchesCondition(compare(path("array"), "truthy"), roots), true);
  assert.equal(matchesCondition({ kind: "all", conditions: [compare(path("number"), "equals", 1), { kind: "not", condition: compare(path("missing"), "exists") }] }, roots), true);
  assert.equal(matchesCondition({ kind: "any", conditions: [] }, roots), false);
});

test("option fields share raw reads while projecting independent typed values and labels", async () => {
  const calls = [];
  const raw = { rows: [{ id: 1, title: "Numeric", other: "one" }, { id: "1", title: "String", other: "two" }, { id: null, title: "None", other: null }] };
  const options = new InspectorOptions({ async load(call) { calls.push(call); return raw; } });
  const [first, second] = await Promise.all([
    options.load(source(), schema, {}, context),
    options.load(source({ value: ["other"], label: ["id"] }), schema, {}, context)
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(first, [{ value: 1, label: "Numeric" }, { value: "1", label: "String" }, { value: null, label: "None" }]);
  assert.deepEqual(second, [{ value: "one", label: "1" }, { value: "two", label: "1" }, { value: null, label: "null" }]);
  first[0].value = "changed";
  raw.rows[0].title = "provider changed";
  assert.deepEqual((await options.load(source(), schema, {}, context))[0], { value: 1, label: "Numeric" });
  assert.equal(calls.length, 1);
  options.dispose();
});

test("request sharing includes full selection, change ID, document ID and typed request", async () => {
  let calls = 0;
  const options = new InspectorOptions({ async load() { calls++; return { rows: [] }; } });
  await options.load(source(), schema, {}, context);
  await options.load(source(), schema, {}, { selection: { targets: [] }, changeId: "0", documentId: "draft" });
  assert.equal(calls, 1, "object key ordering does not split equal contexts");
  await options.load(source(), schema, {}, { ...context, changeId: "1" });
  await options.load(source(), schema, {}, { ...context, documentId: "other" });
  await options.load(source(), schema, {}, { ...context, selection: { targets: [{ kind: "node", id: "a" }] } });
  await options.load(source({ operation: { operationId: "assets", request: literal(1) } }), schema, {}, context);
  await options.load(source({ operation: { operationId: "assets", request: literal("1") } }), schema, {}, context);
  assert.equal(calls, 6);
  assert.deepEqual(await options.load(source(), schema, {}, context), [], "empty success remains cached");
  assert.equal(calls, 6);
  options.dispose();
});

test("failed option reads remain retryable and command/missing input loads never invoke providers", async () => {
  let calls = 0;
  const options = new InspectorOptions({ async load() { if (++calls === 1) throw Error("Offline"); return { rows: [] }; } });
  await assert.rejects(options.load(source(), schema, {}, context), /Offline/);
  assert.deepEqual(await options.load(source(), schema, {}, context), []);
  await assert.rejects(options.load(source({ operation: { operationId: "mutate", request: literal({}) } }), schema, {}, context), /declared read/);
  await assert.rejects(options.load(source({ operation: { operationId: "assets", request: path("missing") } }), schema, { target: {} }, context), /required input/);
  await assert.rejects(new InspectorOptions(undefined).load(source(), schema, {}, context), /no provider/);
  assert.equal(calls, 2);
  options.dispose();
});

test("refresh aborts previous reads and old failures cannot evict the new cached result", async () => {
  const requests = [];
  const options = new InspectorOptions({ load(call, signal) { const work = deferred(); requests.push({ call, signal, ...work }); return work.promise; } });
  const old = options.load(source(), schema, {}, context);
  const observed = assert.rejects(old, /Old failure/);
  await Promise.resolve();
  options.refresh();
  assert.equal(requests[0].signal.aborted, true);
  const fresh = options.load(source(), schema, {}, context);
  await Promise.resolve();
  requests[1].resolve({ rows: [{ id: "new", title: "New" }] });
  assert.deepEqual(await fresh, [{ value: "new", label: "New" }]);
  requests[0].reject(Error("Old failure"));
  await observed;
  assert.deepEqual(await options.load(source(), schema, {}, context), [{ value: "new", label: "New" }]);
  assert.equal(requests.length, 2);
  options.dispose();
});

test("providers that ignore cancellation cannot publish old completion or mutate captured calls", async () => {
  const pending = deferred();
  const request = { value: { nested: [1] } };
  const roots = { target: request };
  const captured = [];
  const options = new InspectorOptions({ load(call, signal) { captured.push({ call, signal }); call.request.nested.push(2); return pending.promise; } });
  const work = options.load(source({ operation: { operationId: "assets", request: path("value") } }), schema, roots, context);
  const observed = assert.rejects(work, { name: "AbortError" });
  await Promise.resolve();
  assert.deepEqual(request.value.nested, [1]);
  options.dispose();
  pending.resolve({ rows: [{ id: 1, title: "Retired" }] });
  await observed;
  assert.equal(captured[0].signal.aborted, true);
  await assert.rejects(options.load(source(), schema, {}, context), { name: "AbortError" });
});
