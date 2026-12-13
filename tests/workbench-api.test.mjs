import assert from "node:assert/strict";
import test from "node:test";
import { parseGraphViewport } from "@flowgraph/editor/workbench";

/** Protects detached finite viewports without coupling parsing to mounted zoom policy. */
test("viewport parsing accepts finite transforms and rejects malformed or inherited coordinates", () => {
  // Arrange.
  const input = { x: -91.5, y: 280, scale: 0.1 };
  const parsed = parseGraphViewport(input);
  // Act and assert.
  assert.deepEqual(parsed, input);
  input.x = 999;
  assert.equal(parsed.x, -91.5);
  for (const invalid of [
    null,
    { x: 0, y: 0, scale: 0 },
    { x: Infinity, y: 0, scale: 1 },
    { x: 0, y: 0, scale: "1" },
    Object.create({ x: 0, y: 0, scale: 1 }),
  ]) {
    assert.equal(parseGraphViewport(invalid), null);
  }
});
