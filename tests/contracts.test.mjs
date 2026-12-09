import assert from "node:assert/strict";
import test from "node:test";
import { BINDING_SOURCE, CONTRACT_KIND, DOCUMENT_ID_PATH, ELEMENT_KIND, PANEL_ROLE } from "@flowgraph/editor/contracts";
import { DocumentModel, WIRE_FORMAT_VERSION, isSupportedWireVersion, parseContract, serializeContract } from "../dist/index.js";
import { resolveBinding } from "../dist/model/bindings/evaluate.js";
import { schema, document } from "./fixtures/consumer/workspace.mjs";

test("document constants work in envelopes, selection targets, bindings, and panel roles", () => {
  const decoded = parseContract(serializeContract({ ...document, kind: CONTRACT_KIND.document }));
  const model = new DocumentModel(schema, decoded);
  const primary = { kind: ELEMENT_KIND.document };
  model.select({ targets: [primary], primary });

  const identity = resolveBinding({ source: BINDING_SOURCE.document, path: DOCUMENT_ID_PATH }, { document: model.document });
  assert.deepEqual(decoded, document);
  assert.deepEqual(model.selection.primary, { kind: "document" });
  assert.deepEqual(identity, { found: true, value: document.id });
  assert.equal(PANEL_ROLE.document, "document");
});

test("neutral schema/document fixtures round-trip without applying definitions or defaults", () => {
  const roundTripSchema = parseContract(serializeContract(schema));
  const roundTripDocument = parseContract(serializeContract(document));
  assert.deepEqual(roundTripSchema, schema);
  assert.deepEqual(roundTripDocument, document);
  assert.equal(roundTripSchema.nodes[0].fields[0].binding[1], "Asset.Name");
  assert.equal(Object.hasOwn(roundTripSchema.nodes[0].fields[1], "defaultValue"), false);
  assert.equal(roundTripSchema.blocks[0].fields[0].defaultValue, null);
  assert.deepEqual(roundTripDocument.nodes[0].blocks.checks.map(block => block.id), ["note-2", "note-1"]);
  assert.equal(roundTripDocument.connections[0].id, "edge-1");
  assert.equal(roundTripDocument.nodes[0].blocks.checks[1].type, "unavailable-note");
});

test("wire version support is independent of application revisions", () => {
  assert.equal(isSupportedWireVersion(WIRE_FORMAT_VERSION), true);
  for (const version of [undefined, null, 1, "1", "1.1", "2.0", "0.1.0-contracts.0"]) {
    assert.equal(isSupportedWireVersion(version), false);
  }
  assert.equal(parseContract(serializeContract(document)).revision, "storage-23");
});

test("unknown envelope members, reserved keys and metadata remain raw JSON data", () => {
  const text = '{"kind":"document","formatVersion":"1.0","id":"opaque","future":{"__proto__":{"polluted":true},"constructor":"kept"},"nodes":[{"type":"future","brokenSource":null}]}';
  const input = JSON.parse(text);
  const roundTrip = parseContract(serializeContract(input));
  assert.deepEqual(roundTrip, input);
  assert.equal(Object.hasOwn(roundTrip.future, "__proto__"), true);
  assert.equal({}.polluted, undefined);
  assert.equal(roundTrip.nodes[0].brokenSource, null);
  // The codec checks the envelope, not graph structure or unknown definitions.
  assert.equal(roundTrip.nodes[0].id, undefined);
});

test("serialization does not mutate the caller or change stable edge IDs after endpoint edits", () => {
  const edited = JSON.parse(JSON.stringify(document));
  edited.connections[0].source.portId = "retry";
  Object.freeze(edited);
  const encoded = serializeContract(edited);
  assert.equal(parseContract(encoded).connections[0].id, "edge-1");
  assert.equal(edited.connections[0].source.portId, "retry");
  assert.equal(document.connections[0].source.portId, "ok");
});

test("shared JSON references are allowed without treating them as cycles", () => {
  const shared = { value: [1, null] };
  const data = { kind: "schema", formatVersion: "1.0", id: "shared", first: shared, second: shared };
  const roundTrip = parseContract(serializeContract(data));
  assert.deepEqual(roundTrip.first, roundTrip.second);
});

for (const invalid of [
  null, [], "schema",
  { kind: "other", formatVersion: "1.0", id: "x" },
  { kind: "schema", formatVersion: "2.0", id: "x" },
  { kind: "document", formatVersion: "1.1", id: "x" },
  { kind: "schema", formatVersion: "1.0", id: "" }
]) {
  test("unsupported envelope is reported without normalization: " + JSON.stringify(invalid), () => {
    const original = JSON.stringify(invalid);
    assert.throws(() => serializeContract(invalid), TypeError);
    assert.throws(() => parseContract(original), TypeError);
    assert.equal(JSON.stringify(invalid), original);
  });
}

const cyclic = {};
cyclic.self = cyclic;
const sparse = new Array(2);
const namedArray = [1];
namedArray.extra = "lost-by-JSON";
const getter = Object.defineProperty({}, "secret", { enumerable: true, get() { throw new Error("Must not read accessor."); } });
const hidden = Object.defineProperty({}, "hidden", { value: "lost-by-JSON" });
const symbolKey = { [Symbol("data")]: "lost-by-JSON" };
class DerivedArray extends Array {}
const invalidValues = {
  nan: NaN, infinity: Infinity, negativeInfinity: -Infinity, undefined,
  function: () => 1, symbol: Symbol("x"), bigint: 1n, date: new Date(0),
  map: new Map(), cycle: cyclic, sparseArray: sparse, namedArray,
  getter, hidden, symbolKey, derivedArray: new DerivedArray(1, 2)
};
for (const [name, value] of Object.entries(invalidValues)) {
  test("serialization rejects lossy/non-JSON data: " + name, () => {
    assert.throws(() => serializeContract({
      kind: "document", formatVersion: "1.0", id: "invalid", value
    }), TypeError);
  });
}

test("parse rejects nonfinite JSON numbers and malformed syntax", () => {
  assert.throws(() => parseContract('{"kind":"document","formatVersion":"1.0","id":"x","value":1e999}'), TypeError);
  assert.throws(() => parseContract("{"), SyntaxError);
});
