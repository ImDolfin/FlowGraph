import assert from "node:assert/strict";
import test from "node:test";
import { PanelContentRegistry } from "../dist/workbench/panel-content.js";

test("retiring a failing host view still disposes every sibling exactly once", () => {
  const retired = [];
  const registry = new PanelContentRegistry([{ key: "host", matches: () => true, create(_body, definition) {
    return { update() {}, layout() {}, setVisible() {}, dispose() { retired.push(definition.id); if (definition.id === "first") throw new Error("cleanup failed"); } };
  } }]);
  registry.sync(["first", "second"].map(id => ({ body: {}, definition: { id, title: id, kind: "builtin", role: "console" } })), definition => ({ definition }), () => true);
  registry.dispose(); registry.dispose();
  assert.deepEqual(retired, ["first", "second"]);
});
