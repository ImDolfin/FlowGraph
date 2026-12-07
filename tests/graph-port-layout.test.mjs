import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";

test("graph port labels and block descenders fit, with aligned inputs and accessible foreground routes", async () => withParityGraph(async (page, errors) => {
  await page.evaluate(async () => {
    const { DocumentModel } = await import("/dist/editing/document-model.js");
    const { GraphController } = await import("/dist/graph/interaction-controller.js");
    const schema = structuredClone(model.schema), document = structuredClone(model.document);
    schema.nodes[0].rules.ports.push(
      { id: "pending", label: "Approve pending changes", direction: "output" },
      { id: "retry", label: "Retry publishing and preparing a lengthy report", direction: "output" }
    );
    schema.blocks[0].label = "Preparing copy";
    document.nodes[0].blocks.notes = [
      { id: "copy", type: "note", values: {} }, { id: "publish", type: "note", values: {} }
    ];
    graph.dispose();
    window.model = new DocumentModel(schema, document);
    window.graph = new GraphController(window.document.querySelector("#graph"), model, {
      getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28 })
    });
  });

  for (const scale of [.65, 1, 1.8]) {
    await page.evaluate(scale => graph.setViewport({ x: 30, y: 30, scale }), scale);
    const layout = await page.evaluate(() => {
      const card = document.querySelector('[data-node-id="a"]');
      const input = card.querySelector('[data-port-direction="input"]');
      const title = card.querySelector("[data-node-title]").getBoundingClientRect();
      const inputRect = input.getBoundingClientRect();
      const fits = element => {
        const bounds = element.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(element);
        return [...range.getClientRects()].every(rect => rect.left >= bounds.left - .5 && rect.right <= bounds.right + .5
          && rect.top >= bounds.top - .5 && rect.bottom <= bounds.bottom + .5);
      };
      const outputs = [...card.querySelectorAll('[data-port-direction="output"]')];
      const blockLabels = [...card.querySelectorAll(".fg-block-label")];
      const slots = card.querySelector(".fg-block-slots").getBoundingClientRect();
      const visual = document.querySelector('[data-graph-connection][data-connection-id="ab"]');
      const path = visual.querySelector("[data-edge-path]"), matrix = path.getScreenCTM();
      const start = path.getPointAtLength(0).matrixTransform(matrix), end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix);
      const source = card.querySelector('[data-port-id="out"]').getBoundingClientRect();
      const target = document.querySelector('[data-node-id="b"] [data-port-id="in"]').getBoundingClientRect();
      const reachable = element => { const rect = element.getBoundingClientRect(); return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === element; };
      return {
        alignment: Math.abs(inputRect.y + inputRect.height / 2 - title.y - title.height / 2),
        outputsFit: outputs.every(fits), blocksFit: blockLabels.every(fits),
        blocksInSummary: blockLabels.every(label => label.getBoundingClientRect().bottom <= slots.bottom + .5),
        separated: outputs.every((output, index) => !index || output.getBoundingClientRect().top > outputs[index - 1].getBoundingClientRect().bottom + 1),
        sourceError: Math.hypot(start.x - source.right, start.y - source.y - source.height / 2),
        targetError: Math.hypot(end.x - target.left, end.y - target.y - target.height / 2),
        foreground: Boolean(document.querySelector(".fg-nodes").compareDocumentPosition(visual.ownerSVGElement) & Node.DOCUMENT_POSITION_FOLLOWING),
        portsReachable: reachable(input) && outputs.every(reachable)
      };
    });
    assert.ok(layout.alignment < .5, `input and title align at ${scale}`);
    assert.equal(layout.outputsFit, true, `wrapped output labels fit at ${scale}`);
    assert.equal(layout.blocksFit && layout.blocksInSummary, true, `both block descenders fit at ${scale}`);
    assert.equal(layout.separated, true);
    assert.ok(layout.sourceError < .5 && layout.targetError < .5, "routes meet outer port edges");
    assert.equal(layout.foreground && layout.portsReachable, true, "foreground routes leave port centers interactive");
  }

  await page.evaluate(() => graph.setViewport({ x: 30, y: 30, scale: 1 }));
  const hit = await page.evaluate(() => {
    const path = document.querySelector(".fg-connection-hits .fg-connection-hit"), matrix = path.getScreenCTM();
    for (const ratio of [.25, .75, .4, .6]) {
      const point = path.getPointAtLength(path.getTotalLength() * ratio).matrixTransform(matrix);
      if (document.elementFromPoint(point.x, point.y) === path) return { x: point.x, y: point.y };
    }
    throw new Error("Expected a reachable route stroke away from cards.");
  });
  await page.mouse.move(hit.x, hit.y);
  await expect(page.locator('[data-graph-connection][data-connection-id="ab"] [data-connection-caption]')).toBeVisible();
  await page.mouse.click(hit.x, hit.y);
  assert.deepEqual(await page.evaluate(() => model.selection.primary), { kind: "connection", id: "ab" });
  await page.evaluate(() => model.transact("Remove route", draft => draft.remove({ kind: "connection", id: "ab" })));
  await expect(page.locator("[data-graph-connection]")).toHaveCount(0);
  await expect(page.locator(".fg-connection-hits [data-connection-id]")).toHaveCount(0);
  await page.evaluate(() => model.undo());
  await expect(page.locator("[data-graph-connection]")).toHaveCount(1);
  await expect(page.locator(".fg-connection-hits [data-connection-id]")).toHaveCount(1);
  await page.evaluate(() => graph.dispose());
  await expect(page.locator(".fg-connection-hits")).toHaveCount(0);
  assert.deepEqual(errors, []);
}));
