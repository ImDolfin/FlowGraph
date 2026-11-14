import assert from "node:assert/strict";
import * as editor from "@flowgraph/editor";

assert.equal(typeof editor, "object");
assert.ok(import.meta.resolve("@flowgraph/editor").includes("/node_modules/@flowgraph/editor/"));
