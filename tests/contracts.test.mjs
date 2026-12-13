import assert from "node:assert/strict";
import test from "node:test";
import { WIRE_FORMAT_VERSION, isSupportedWireVersion, parseContract, serializeContract } from "@flowgraph/editor";
import { schema, document } from "./fixtures/consumer/workspace.mjs";

/** The wire codec round-trips schema and document data without applying authoring rules. */
test("neutral schema/document fixtures round-trip without applying definitions or defaults", () => {
  // Act: Encode and decode the neutral contract fixtures.
  const roundTripSchema = parseContract(serializeContract(schema));
  const roundTripDocument = parseContract(serializeContract(document));
  // Assert: Preserve field paths, defaults, authored block order and unknown types.
  assert.deepEqual(roundTripSchema, schema);
  assert.deepEqual(roundTripDocument, document);
  assert.equal(roundTripSchema.nodes[0].fields[0].binding[1], "Asset.Name");
  assert.equal(Object.hasOwn(roundTripSchema.nodes[0].fields[1], "defaultValue"), false);
  assert.equal(roundTripSchema.blocks[0].fields[0].defaultValue, null);
  assert.deepEqual(
    roundTripDocument.nodes[0].blocks.checks.map((block) => block.id),
    ["note-2", "note-1"],
  );
  assert.equal(roundTripDocument.connections[0].id, "edge-1");
  assert.equal(roundTripDocument.nodes[0].blocks.checks[1].type, "unavailable-note");
});

/** Wire format support stays independent from consumer storage revisions. */
test("wire version support is independent of application revisions", () => {
  // Act and assert: Check supported and unsupported wire versions independently of document metadata.
  assert.equal(isSupportedWireVersion(WIRE_FORMAT_VERSION), true);
  for (const version of [undefined, null, 1, "1", "1.1", "2.0", "0.1.0-contracts.0"]) {
    assert.equal(isSupportedWireVersion(version), false);
  }
  // Assert: The application's storage revision survives the codec.
  assert.equal(parseContract(serializeContract(document)).revision, "storage-23");
});

/** The codec preserves opaque and reserved JSON members as own data. */
test("unknown envelope members, reserved keys and metadata remain raw JSON data", () => {
  // Arrange: Include a reserved key and an unsupported graph element.
  const text =
    '{"kind":"document","formatVersion":"1.0","id":"opaque",' +
    '"future":{"__proto__":{"polluted":true},"constructor":"kept"},"nodes":[{"type":"future","brokenSource":null}]}';
  const input = JSON.parse(text);
  // Act: Round-trip the decoded JSON through the wire codec.
  const roundTrip = parseContract(serializeContract(input));
  // Assert: Preserve the raw members and keep the object prototype untouched.
  assert.deepEqual(roundTrip, input);
  assert.equal(Object.hasOwn(roundTrip.future, "__proto__"), true);
  assert.equal({}.polluted, undefined);
  assert.equal(roundTrip.nodes[0].brokenSource, null);
  // The codec checks the envelope, not graph structure or unknown definitions.
  assert.equal(roundTrip.nodes[0].id, undefined);
});

/** Encoding a reconnect preserves the edge identity and caller-owned data. */
test("serialization does not mutate the caller or change stable edge IDs after endpoint edits", () => {
  // Arrange: Edit an endpoint on a detached fixture.
  const edited = JSON.parse(JSON.stringify(document));
  edited.connections[0].source.portId = "retry";
  Object.freeze(edited);
  // Act: Encode the edited document.
  const encoded = serializeContract(edited);
  // Assert: The payload retains the edge ID and both input documents keep their own values.
  assert.equal(parseContract(encoded).connections[0].id, "edge-1");
  assert.equal(edited.connections[0].source.portId, "retry");
  assert.equal(document.connections[0].source.portId, "ok");
});

/** Shared references encode as repeated values when there is no cycle. */
test("shared JSON references are allowed without treating them as cycles", () => {
  // Arrange: Reuse one JSON value in two envelope members.
  const shared = { value: [1, null] };
  const data = { kind: "schema", formatVersion: "1.0", id: "shared", first: shared, second: shared };
  // Act: Round-trip the envelope.
  const roundTrip = parseContract(serializeContract(data));
  // Assert: Both members preserve the same JSON content.
  assert.deepEqual(roundTrip.first, roundTrip.second);
});

for (const invalid of [
  null,
  [],
  "schema",
  { kind: "other", formatVersion: "1.0", id: "x" },
  { kind: "schema", formatVersion: "2.0", id: "x" },
  { kind: "document", formatVersion: "1.1", id: "x" },
  { kind: "schema", formatVersion: "1.0", id: "" },
]) {
  /** Unsupported envelopes are rejected without normalizing the input. */
  test("unsupported envelope is reported without normalization: " + JSON.stringify(invalid), () => {
    // Arrange: Capture the original shape before either codec call.
    const original = JSON.stringify(invalid);
    // Act and assert: Reject the unsupported payload in both directions.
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
const getter = Object.defineProperty({}, "secret", {
  enumerable: true,
  get() {
    throw new Error("Must not read accessor.");
  },
});
const hidden = Object.defineProperty({}, "hidden", { value: "lost-by-JSON" });
const symbolKey = { [Symbol("data")]: "lost-by-JSON" };
class DerivedArray extends Array {}
const invalidValues = {
  nan: NaN,
  infinity: Infinity,
  negativeInfinity: -Infinity,
  undefined,
  function: () => 1,
  symbol: Symbol("x"),
  bigint: 1n,
  date: new Date(0),
  map: new Map(),
  cycle: cyclic,
  sparseArray: sparse,
  namedArray,
  getter,
  hidden,
  symbolKey,
  derivedArray: new DerivedArray(1, 2),
};
for (const [name, value] of Object.entries(invalidValues)) {
  /** Serialization rejects values that cannot be preserved losslessly as JSON. */
  test("serialization rejects lossy/non-JSON data: " + name, () => {
    // Act and assert: Reject the representative value inside an otherwise valid document envelope.
    assert.throws(
      () =>
        serializeContract({
          kind: "document",
          formatVersion: "1.0",
          id: "invalid",
          value,
        }),
      TypeError,
    );
  });
}

/** The parser rejects nonfinite numbers and malformed JSON syntax. */
test("parse rejects nonfinite JSON numbers and malformed syntax", () => {
  // Act and assert: Distinguish a decoded nonfinite number from JSON that cannot be parsed.
  assert.throws(() => parseContract('{"kind":"document","formatVersion":"1.0","id":"x","value":1e999}'), TypeError);
  assert.throws(() => parseContract("{"), SyntaxError);
});
