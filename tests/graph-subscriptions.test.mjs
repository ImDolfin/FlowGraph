import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";

test("external edits, selection and history automatically update graph views and retire gestures", async () => withParityGraph(async (page, errors) => {
  await page.evaluate(() => model.transact("Rename externally", draft => draft.set({ kind: "node", id: "a" }, ["label"], "External title")));
  await expect(page.locator('[data-node-id="a"] [data-node-title]')).toHaveText("External title");
  await page.evaluate(() => model.select({ targets: [{ kind: "node", id: "b" }], primary: { kind: "node", id: "b" } }));
  await expect.poll(() => page.evaluate(() => graph.snapshot.markedNodeIds)).toEqual(["b"]);
  await page.evaluate(() => model.undo());
  await expect(page.locator('[data-node-id="a"] [data-node-title]')).toHaveText("A");
  await page.evaluate(() => {
    const port = document.querySelector('[data-node-id="a"] [data-port-id="out"]');
    const rect = port.getBoundingClientRect();
    port.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 55, button: 0, bubbles: true, composed: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
  });
  await expect(page.locator('[data-node-id="a"] [data-port-id="out"]')).toHaveClass(/is-pending-source/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".is-pending-source")).toHaveCount(0);
  assert.deepEqual(errors, []);
}));

test("500-node viewport and drag frames reuse snapshots, toolbar options and measured card geometry", async () => withParityGraph(async (page, errors) => {
  await page.evaluate(async () => {
    const { DocumentModel } = await import("/dist/model/editing/document-model.js");
    const { GraphController } = await import("/dist/workbench/graph/interaction-controller.js");
    const schema = model.schema, initial = model.document;
    graph.dispose();
    const nodes = Array.from({ length: 500 }, (_, index) => ({ ...initial.nodes[0], id: "scale-" + index, label: "Node " + index, position: { x: (index % 25) * 280 + 20, y: Math.floor(index / 25) * 220 + 20 } }));
    window.model = new DocumentModel(schema, { ...initial, nodes, connections: [] });
    window.graph = new GraphController(document.querySelector("#graph"), model, { getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28 }) });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const result = await page.evaluate(() => {
    const original = Element.prototype.getBoundingClientRect;
    let cardReads = 0;
    Element.prototype.getBoundingClientRect = function () {
      if (this.hasAttribute("data-node-id") || this.hasAttribute("data-port-id")) cardReads++;
      return original.call(this);
    };
    const snapshot = model.snapshot;
    const option = document.querySelector('[aria-label="Graph node"] option');
    let sameSnapshots = true;
    try {
      for (let index = 0; index < 50; index++) {
        graph.setViewport({ x: index, y: index, scale: 1 });
        sameSnapshots &&= model.snapshot === snapshot;
      }
      graph.setViewport({ x: 0, y: 0, scale: 1 });
      const card = document.querySelector('[data-node-id="scale-0"]');
      const pointer = { pointerId: 101, button: 0, bubbles: true, composed: true, clientX: 100, clientY: 100 };
      card.dispatchEvent(new PointerEvent("pointerdown", pointer));
      for (let index = 0; index < 50; index++) document.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX: 100 + index, clientY: 100 + index }));
      document.dispatchEvent(new PointerEvent("pointercancel", pointer));
      return { cardReads, sameSnapshots, retainedOption: document.querySelector('[aria-label="Graph node"] option') === option, canUndo: model.canUndo };
    } finally { Element.prototype.getBoundingClientRect = original; }
  });
  assert.deepEqual(result, { cardReads: 0, sameSnapshots: true, retainedOption: true, canUndo: false });
  assert.deepEqual(errors, []);
}));
