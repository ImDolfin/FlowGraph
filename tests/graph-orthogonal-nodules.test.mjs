import assert from "node:assert/strict";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";
import { createPreviewServer } from "../scripts/preview.mjs";
import { samples } from "../examples/playground/samples.mjs";

/** Uses actual card measurements and an already clear automatic route to place the saved circle. */
async function arrange(page, direction, effects = false) {
  return page.evaluate(async ({ direction, effects }) => {
    const { DocumentModel } = await import("/dist/model/editing/document-model.js");
    const { GraphController } = await import("/dist/workbench/graph/interaction-controller.js");
    const schema = structuredClone(model.schema);
    const candidate = structuredClone(source);
    graph.dispose();
    catalog.dispose();
    schema.blocks[0].allowAsEffect = true;
    schema.connections[0].blockSlots = [{ id: "effects", label: "Effects", allowedTypes: ["note"] }];
    candidate.nodes = candidate.nodes.slice(0, 2);
    const positions = {
      down: [{ x: 200, y: 50 }, { x: 500, y: 430 }],
      up: [{ x: 200, y: 430 }, { x: 500, y: 50 }],
      stacked: [{ x: 100, y: 70 }, { x: 100, y: 470 }],
      left: [{ x: 550, y: 150 }, { x: 50, y: 150 }],
      right: [{ x: 50, y: 150 }, { x: 550, y: 150 }]
    }[direction];
    candidate.nodes.forEach((node, index) => {
      node.position = positions[index];
    });
    candidate.connections[0].blocks = { effects: effects ? [{ id: "effect", type: "note", values: { retained: true } }] : [] };
    window.model = new DocumentModel(schema, candidate);
    window.connectionStyle = "orthogonal";
    window.graph = new GraphController(document.querySelector("#graph"), model, {
      getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28, connectionStyle })
    });
    graph.resize();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const path = document.querySelector("[data-edge-path]");
    const values = path.getAttribute("d").match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi).map(Number);
    const points = Array.from({ length: values.length / 2 }, (_, index) => ({ x: values[index * 2], y: values[index * 2 + 1] }));
    const segments = points.slice(1).map((end, index) => ({ start: points[index], end }));
    const flowDirection = direction === "stacked" ? "down" : direction;
    const candidates = segments.filter(segment => flowDirection === "down" ? segment.end.y > segment.start.y
      : flowDirection === "up" ? segment.end.y < segment.start.y
        : flowDirection === "left" ? segment.end.x < segment.start.x : segment.end.x > segment.start.x);
    candidates.sort((a, b) => Math.hypot(b.end.x - b.start.x, b.end.y - b.start.y) - Math.hypot(a.end.x - a.start.x, a.end.y - a.start.y));
    if (!candidates.length) {
      throw new Error("Expected a clear automatic segment in the requested direction.");
    }
    const segment = candidates[0];
    const position = direction === "stacked" ? { x: 330, y: 300 }
      : { x: (segment.start.x + segment.end.x) / 2, y: (segment.start.y + segment.end.y) / 2 };
    const automatic = path.getAttribute("d");
    model.transact("Place saved circle", draft => draft.set({ kind: "connection", id: "ab" }, ["position"], position));
    graph.refresh();
    window.savedOrthogonal = structuredClone(model.document);
    return { position, automatic };
  }, { direction, effects });
}

/** Measures exact center contact and the line's traversal through the visible nodule. */
async function orthogonalProbe(page, data) {
  return page.locator(`[data-graph-connection][data-connection-id="${data.id ?? "ab"}"]`).evaluate((group, data) => {
    const path = group.querySelector("[data-edge-path]");
    const ring = group.querySelector(".fg-connection-ring");
    const position = { x: Number(ring.getAttribute("cx")), y: Number(ring.getAttribute("cy")) };
    const radius = Number(ring.getAttribute("r"));
    const parse = value => {
      const numbers = value.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi).map(Number);
      return Array.from({ length: numbers.length / 2 }, (_, index) => ({ x: numbers[index * 2], y: numbers[index * 2 + 1] }));
    };
    const metrics = points => {
      const segments = [];
      const directions = [];
      let distance = 0;
      for (let index = 1; index < points.length; index++) {
        const start = points[index - 1];
        const end = points[index];
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.hypot(dx, dy);
        if (length < 0.000001) {
          continue;
        }
        const direction = { x: Math.abs(dx) < 0.000001 ? 0 : Math.sign(dx), y: Math.abs(dy) < 0.000001 ? 0 : Math.sign(dy) };
        if (!directions.length || directions.at(-1).x !== direction.x || directions.at(-1).y !== direction.y) {
          directions.push(direction);
        }
        segments.push({ start, end, dx, dy, length, at: distance, direction });
        distance += length;
      }
      return { segments, bends: Math.max(0, directions.length - 1), length: distance };
    };
    const actual = metrics(parse(path.getAttribute("d")));
    const automatic = metrics(parse(data.automatic));
    const intervals = [];
    let nearest = Infinity;
    for (const segment of actual.segments) {
      const from = { x: segment.start.x - position.x, y: segment.start.y - position.y };
      const a = segment.length ** 2;
      const b = 2 * (from.x * segment.dx + from.y * segment.dy);
      const c = from.x ** 2 + from.y ** 2 - radius ** 2;
      const fraction = Math.max(0, Math.min(1, -(from.x * segment.dx + from.y * segment.dy) / a));
      nearest = Math.min(nearest, Math.hypot(from.x + fraction * segment.dx, from.y + fraction * segment.dy));
      const discriminant = b * b - 4 * a * c;
      if (discriminant < -0.00001) {
        continue;
      }
      const root = Math.sqrt(Math.max(0, discriminant));
      const low = Math.max(0, (-b - root) / (2 * a));
      const high = Math.min(1, (-b + root) / (2 * a));
      if (low <= high + 0.000001) {
        intervals.push({ from: segment.at + low * segment.length, to: segment.at + high * segment.length, direction: segment.direction });
      }
    }
    const first = intervals[0];
    const last = intervals.at(-1);
    const entrySides = { "1,0": "left", "-1,0": "right", "0,1": "top", "0,-1": "bottom" };
    const exitSides = { "1,0": "right", "-1,0": "left", "0,1": "bottom", "0,-1": "top" };
    const enter = first && entrySides[`${first.direction.x},${first.direction.y}`];
    const exit = last && exitSides[`${last.direction.x},${last.direction.y}`];
    const matrix = path.getScreenCTM();
    const start = path.getPointAtLength(0).matrixTransform(matrix);
    const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix);
    const surface = group.closest("[data-graph-surface]");
    const source = surface.querySelector(`[data-node-id="${data.sourceId ?? "a"}"] [data-port-id="${data.sourcePort ?? "out"}"]`).getBoundingClientRect();
    const target = surface.querySelector(`[data-node-id="${data.targetId ?? "b"}"] [data-port-id="${data.targetPort ?? "in"}"]`).getBoundingClientRect();
    const hit = surface.querySelector(`.fg-connection-marker-hit[data-connection-id="${data.id ?? "ab"}"]`);
    return {
      position, radius, nearest, enter, exit,
      bends: actual.bends,
      length: actual.length,
      automaticBends: automatic.bends,
      automaticLength: automatic.length,
      axisAligned: actual.segments.every(segment => Math.abs(segment.dx) < 0.000001 || Math.abs(segment.dy) < 0.000001),
      attached: Math.hypot(start.x - source.right, start.y - source.top - source.height / 2) < 0.5 && Math.hypot(end.x - target.left, end.y - target.top - target.height / 2) < 0.5,
      matchingHit: ["cx", "cy", "r"].every(attribute => hit.getAttribute(attribute) === ring.getAttribute(attribute)),
      path: path.getAttribute("d")
    };
  }, data);
}

test("orthogonal saved circles allow top, bottom, left and right traversal without extra bends", async () => {
  await withParityGraph(async (page, errors) => {
    for (const [direction, enter, exit] of [["down", "top", "bottom"], ["up", "bottom", "top"], ["right", "left", "right"], ["left", "right", "left"]]) {
      const data = await arrange(page, direction, direction === "down");
      const result = await orthogonalProbe(page, data);
      assert.deepEqual(result.position, data.position, "the authored point remains the exact circle center");
      assert.ok(result.nearest < 0.00001, `${direction} passes through the exact saved center`);
      assert.equal(result.enter, enter);
      assert.equal(result.exit, exit);
      assert.ok(result.bends <= Math.min(4, result.automaticBends), `${direction} does not add bends to an already clear route`);
      assert.ok(result.length <= result.automaticLength + 0.0001, `${direction} retains a shortest clear automatic path through this circle`);
      assert.equal(result.axisAligned, true);
      assert.equal(result.attached, true, "real node outputs and inputs retain their right/left anchors");
      assert.equal(result.matchingHit, true);
    }
    assert.deepEqual(errors, []);
  });
});

test("active half-pixel perpendicular movement updates the exact-center route and effect size does not change it", async () => {
  await withParityGraph(async (page, errors) => {
    const data = await arrange(page, "right", true);
    const before = await orthogonalProbe(page, data);
    assert.equal(before.radius, 8.5);
    assert.equal(before.bends, 0);
    assert.ok(before.nearest < 0.00001);
    const circle = page.locator('[data-graph-connection][data-connection-id="ab"] .fg-connection-ring');
    const bounds = await circle.boundingBox();
    const origin = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x + 5, origin.y);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    const active = await orthogonalProbe(page, data);
    await page.mouse.move(origin.x + 5, origin.y + 0.5);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    const shifted = await orthogonalProbe(page, data);
    assert.ok(Math.abs(shifted.position.y - active.position.y - 0.5) < 0.00001);
    assert.ok(shifted.nearest < 0.00001, "the first half-pixel perpendicular step stays on the exact center");
    assert.notEqual(shifted.path, active.path, "routing has no circle-sized movement deadzone");
    assert.deepEqual(await page.evaluate(() => model.document), await page.evaluate(() => savedOrthogonal));
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => model.document.connections[0].position), shifted.position);
    await page.evaluate(() => model.undo());
    assert.deepEqual(await page.evaluate(() => model.document), await page.evaluate(() => savedOrthogonal));
    const beforeEffect = await orthogonalProbe(page, data);
    await page.evaluate(() => model.select({ targets: [{ kind: "connection", id: "ab" }], primary: { kind: "connection", id: "ab" } }));
    await page.getByRole("button", { name: "Reconnect selected connection", exact: true }).click();
    const output = await page.locator('[data-node-id="a"] [data-port-id="out"]').boundingBox();
    const input = await page.locator('[data-node-id="b"] [data-port-id="in"]').boundingBox();
    await page.mouse.move(output.x + output.width / 2, output.y + output.height / 2);
    await page.mouse.down();
    await page.mouse.move(input.x + input.width / 2, input.y + input.height / 2, { steps: 10 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    await expect(page.locator("[data-graph-pending]")).toBeVisible();
    const straightPreview = await page.locator("[data-pending-connection]").evaluate(path => {
      const values = path.getAttribute("d").match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi).map(Number);
      return values.every((value, index) => index % 2 === 0 || Math.abs(value - values[1]) < 0.00001);
    });
    assert.equal(straightPreview, true, "reconnection previews pass through the same exact saved center");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.evaluate(() => model.transact("Remove effect", draft => draft.remove({ kind: "block", id: "effect" })));
    const smaller = await orthogonalProbe(page, data);
    assert.equal(smaller.radius, 8);
    assert.deepEqual(smaller.position, data.position);
    assert.ok(smaller.nearest < 0.00001);
    assert.equal(smaller.path, beforeEffect.path, "changing the visible radius does not move the route");
    await page.evaluate(() => model.undo());
    const restored = await orthogonalProbe(page, data);
    assert.equal(restored.radius, 8.5);
    assert.equal(restored.bends, 0);
    assert.equal(restored.path, beforeEffect.path);
    assert.deepEqual(await page.evaluate(() => model.document), await page.evaluate(() => savedOrthogonal));
    assert.deepEqual(errors, []);
  });
});

test("the stacked-node nodule uses four bends instead of a forced horizontal S at its circle", async () => {
  await withParityGraph(async (page, errors) => {
    const data = await arrange(page, "stacked", true);
    const result = await orthogonalProbe(page, data);
    assert.deepEqual(result.position, { x: 330, y: 300 });
    assert.equal(result.radius, 8.5);
    assert.equal(result.bends, 4, "only the real output/input headings and card avoidance require bends");
    assert.ok(result.nearest < 0.00001);
    assert.equal(result.axisAligned, true);
    assert.equal(result.attached, true);
    assert.equal(result.matchingHit, true);
    assert.deepEqual(errors, []);
  });
});

test("an orthogonal Playground nodule keeps its saved center through physical dragging, undo and draft reload", async () => {
  const server = createPreviewServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/?sample=content-review`);
    await expect(page.locator("[data-graph-node]")).toHaveCount(samples[0].document.nodes.length);
    await page.locator('#workspace summary[aria-label="Workspace Options"]').click();
    await page.getByLabel("Connection style", { exact: true }).selectOption("orthogonal");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Fit all", exact: true }).click();
    const route = page.locator('[data-graph-connection][data-connection-id="review-to-publish"]');
    const circle = route.locator(".fg-connection-ring");
    const bounds = await circle.boundingBox();
    const data = { id: "review-to-publish", sourceId: "review", sourcePort: "approved", targetId: "publish", automatic: await route.locator("[data-edge-path]").getAttribute("d") };
    const destination = await circle.evaluate(circle => {
      const point = new DOMPoint(660, 240).matrixTransform(circle.getScreenCTM());
      return { x: point.x, y: point.y };
    });
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(destination.x, destination.y, { steps: 20 });
    await page.mouse.up();
    const moved = await orthogonalProbe(page, data);
    assert.ok(Math.abs(moved.position.x - 660) < 0.001 && Math.abs(moved.position.y - 240) < 0.001);
    assert.equal(moved.radius, 8.5);
    assert.ok(moved.nearest < 0.00001);
    assert.equal(moved.attached, true);
    assert.equal(moved.matchingHit, true);
    const readJson = async () => {
      await page.getByRole("button", { name: "View JSON", exact: true }).click();
      const value = JSON.parse(await page.locator("#json-content").textContent());
      await page.getByRole("button", { name: "Close JSON", exact: true }).click();
      return value;
    };
    const saved = await readJson();
    const expected = structuredClone(samples[0].document);
    expected.connections.find(connection => connection.id === data.id).position = moved.position;
    assert.deepEqual(saved, expected, "moving the orthogonal circle changes only its authored center");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    assert.deepEqual(await readJson(), samples[0].document);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.locator("#save-state")).toHaveText("Draft saved on this device");
    await page.reload();
    await expect(page.locator("[data-graph-node]")).toHaveCount(samples[0].document.nodes.length);
    await page.getByRole("button", { name: "Fit all", exact: true }).click();
    const restored = await orthogonalProbe(page, data);
    assert.doesNotMatch(restored.path, /[CQ]/);
    assert.deepEqual(restored.position, moved.position);
    assert.ok(restored.nearest < 0.00001);
    assert.deepEqual(await readJson(), saved);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
