import assert from "node:assert/strict";
import { WIRE_FORMAT_VERSION, isSupportedWireVersion, parseContract, serializeContract } from "@flowgraph/editor";
import { schema, document } from "./workspace.mjs";

assert.ok(import.meta.resolve("@flowgraph/editor").includes("/node_modules/@flowgraph/editor/"));
assert.equal(WIRE_FORMAT_VERSION, "1.0");
assert.equal(isSupportedWireVersion("1.0"), true);
assert.deepEqual(parseContract(serializeContract(schema)), schema);
assert.deepEqual(parseContract(serializeContract(document)), document);
assert.equal(document.connections[0].id, "edge-1");
