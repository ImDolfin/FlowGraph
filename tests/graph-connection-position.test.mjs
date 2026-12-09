import assert from "node:assert/strict";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";
import { createPreviewServer } from "../scripts/preview.mjs";
import { samples } from "../examples/playground/samples.mjs";

/** Mounts ordinary and effect-bearing links against one independently owned preference value. */
async function prepare(page) {
  await page.evaluate(async () => {
    const { DocumentModel } = await import("/dist/model/editing/document-model.js");
    const { GraphController } = await import("/dist/workbench/graph/interaction-controller.js");
    const schema = structuredClone(model.schema), candidate = structuredClone(model.document);
    graph.dispose();
    catalog.dispose();
    schema.blocks[0].allowAsEffect = true;
    schema.connections[0].blockSlots = [{ id: "effects", label: "Effects", allowedTypes: ["note"] }];
    candidate.connections[0].blocks = { effects: [{ id: "effect", type: "note", values: { retained: "effect data" } }] };
    candidate.connections.push({ id: "bc", type: "route", source: { nodeId: "b", portId: "out" }, target: { nodeId: "c", portId: "in" }, values: { retained: true }, blocks: { effects: [] } });
    window.model = new DocumentModel(schema, candidate);
    window.connectionStyle = "curved";
    window.graph = new GraphController(document.querySelector("#graph"), model, {
      getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28, connectionStyle })
    });
    graph.resize();
    window.originalLinks = structuredClone(model.document);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

/** Reads the visible marker and samples the actual painted path rather than route control metadata. */
async function marker(page, id = "ab") {
  return page.locator(`[data-graph-connection][data-connection-id="${id}"]`).evaluate(group => {
    const circle = group.querySelector(".fg-connection-ring"), path = group.querySelector("[data-edge-path]");
    const point = { x: Number(circle.getAttribute("cx")), y: Number(circle.getAttribute("cy")) };
    let distance = Infinity;
    const length = path.getTotalLength();
    for (let step = 0; step <= Math.ceil(length); step++) {
      const sample = path.getPointAtLength(length * step / Math.ceil(length));
      distance = Math.min(distance, Math.hypot(sample.x - point.x, sample.y - point.y));
    }
    const data = path.getAttribute("d");
    if (!/[CQ]/.test(data)) {
      const values = data.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi).map(Number);
      for (let index = 2; index < values.length; index += 2) {
        const start = { x: values[index - 2], y: values[index - 1] }, end = { x: values[index], y: values[index + 1] };
        const dx = end.x - start.x, dy = end.y - start.y;
        const amount = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy || 1)));
        distance = Math.min(distance, Math.hypot(start.x + amount * dx - point.x, start.y + amount * dy - point.y));
      }
    }
    return { point, distance, path: data, radius: Number(circle.getAttribute("r")) };
  });
}

async function center(locator) {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Measures the painted line's flow and curvature around its authored interpolation point. */
async function guideFlow(page, id) {
  return page.locator(`[data-graph-connection][data-connection-id="${id}"]`).evaluate(group => {
    const circle = group.querySelector(".fg-connection-ring"), path = group.querySelector("[data-edge-path]");
    const guide = { x: Number(circle.getAttribute("cx")), y: Number(circle.getAttribute("cy")) };
    const length = path.getTotalLength(), steps = Math.max(1, Math.ceil(length * 2));
    const samples = Array.from({ length: steps + 1 }, (_, index) => {
      const distance = length * index / steps, point = path.getPointAtLength(distance);
      return { distance, x: point.x, y: point.y };
    });
    const nearest = samples.reduce((best, point) => Math.hypot(point.x - guide.x, point.y - guide.y) < best.distance
      ? { distance: Math.hypot(point.x - guide.x, point.y - guide.y), at: point.distance } : best, { distance: Infinity, at: 0 });
    let low = Math.max(0, nearest.at - 1), high = Math.min(length, nearest.at + 1);
    for (let index = 0; index < 24; index++) {
      const first = low + (high - low) / 3, second = high - (high - low) / 3;
      const a = path.getPointAtLength(first), b = path.getPointAtLength(second);
      if (Math.hypot(a.x - guide.x, a.y - guide.y) < Math.hypot(b.x - guide.x, b.y - guide.y)) {
        high = second;
      } else {
        low = first;
      }
    }
    const at = (low + high) / 2;
    const unit = vector => {
      const magnitude = Math.hypot(vector.x, vector.y) || 1;
      return { x: vector.x / magnitude, y: vector.y / magnitude };
    };
    const start = samples[0], end = samples.at(-1);
    const incoming = unit({ x: guide.x - start.x, y: guide.y - start.y });
    const outgoing = unit({ x: end.x - guide.x, y: end.y - guide.y });
    const flow = unit({ x: incoming.x + outgoing.x, y: incoming.y + outgoing.y });
    const before = path.getPointAtLength(at - 1), after = path.getPointAtLength(at + 1);
    const tangent = unit({ x: after.x - before.x, y: after.y - before.y });
    const curvature = distance => {
      const a = path.getPointAtLength(distance - 0.5), b = path.getPointAtLength(distance), c = path.getPointAtLength(distance + 0.5);
      const denominator = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y) * Math.hypot(c.x - a.x, c.y - a.y);
      return denominator ? 2 * ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / denominator : 0;
    };
    let visits = 0, inside = false, maximumY = -Infinity, backtrack = 0;
    for (const point of samples) {
      const next = Math.hypot(point.x - guide.x, point.y - guide.y) < 32;
      if (next && !inside) {
        visits++;
      }
      inside = next;
      backtrack = Math.max(backtrack, maximumY - point.y);
      maximumY = Math.max(maximumY, point.y);
    }
    return {
      guide, path: path.getAttribute("d"), tangent, flowAlignment: tangent.x * flow.x + tangent.y * flow.y,
      curvatureJump: Math.abs(curvature(at - 1) - curvature(at + 1)), visits, backtrack,
      arc: Array.from({ length: 41 }, (_, index) => {
        const point = path.getPointAtLength(length * index / 40).matrixTransform(path.getScreenCTM());
        return { x: point.x, y: point.y };
      })
    };
  });
}

test("effect link markers drag in world coordinates, persist through history and reset to automatic routing", async () => {
  await withParityGraph(async (page, errors) => {
    await prepare(page);
    await page.evaluate(() => graph.setViewport({ x: 70, y: 80, scale: 1.25 }));
    const group = page.locator('[data-graph-connection][data-connection-id="ab"]');
    const circle = group.locator(".fg-connection-ring");
    const clicked = await center(circle);
    await page.mouse.click(clicked.x, clicked.y);
    await expect(group.locator(".fg-edge-blocks")).toBeVisible();
    await expect(group.locator('[data-graph-block][data-block-id="effect"]')).toBeVisible();
    assert.equal(await page.evaluate(() => model.canUndo), false, "clicking opens the effects without authoring placement");
    const before = await marker(page);
    const origin = await center(circle);
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x + 80, origin.y + 60, { steps: 20 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    const preview = await marker(page);
    assert.ok(Math.abs(preview.point.x - before.point.x - 64) < 0.001 && Math.abs(preview.point.y - before.point.y - 48) < 0.001);
    assert.ok(preview.distance < 1, "the marker steers the actual painted curve");
    assert.deepEqual(await page.evaluate(() => model.document), await page.evaluate(() => originalLinks), "held movement remains a detached preview");
    await page.mouse.up();
    assert.equal((await marker(page)).path, preview.path, "release retains the final preview route");
    const saved = await page.evaluate(() => structuredClone(model.document));
    assert.deepEqual(saved.connections[0].position, preview.point);
    assert.deepEqual(saved.nodes, (await page.evaluate(() => originalLinks)).nodes);
    assert.deepEqual(saved.connections[0].blocks.effects[0].values, { retained: "effect data" });
    await page.evaluate(() => model.undo());
    assert.deepEqual(await page.evaluate(() => model.document), await page.evaluate(() => originalLinks));
    assert.equal(await page.evaluate(() => model.canUndo), false, "one undo removes the complete drag");
    await page.evaluate(() => { model.redo(); graph.refresh(); });
    assert.deepEqual((await marker(page)).point, preview.point);
    await page.evaluate(() => model.transact("Future coordinate metadata", draft => draft.set({ kind: "connection", id: "ab" }, ["position", "future"], { retain: [1, null] })));
    await group.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    const nudged = await page.evaluate(() => structuredClone(model.document.connections[0].position));
    assert.deepEqual(nudged, { x: preview.point.x + 8, y: preview.point.y + 32, future: { retain: [1, null] } });
    assert.ok((await marker(page)).distance < 1);
    await page.getByRole("button", { name: "Reset link position", exact: true }).click();
    assert.equal(await page.evaluate(() => Object.hasOwn(model.document.connections[0], "position")), false);
    await page.evaluate(() => model.undo());
    assert.deepEqual(await page.evaluate(() => model.document.connections[0].position), nudged);
    const menuPoint = await center(circle);
    await page.mouse.click(menuPoint.x, menuPoint.y, { button: "right" });
    await page.getByRole("menuitem", { name: "Reset link position", exact: true }).click();
    assert.equal(await page.evaluate(() => Object.hasOwn(model.document.connections[0], "position")), false);
    assert.deepEqual(errors, []);
  });
});

test("plain link marker previews coalesce, cancel exactly and reject a drop over a node", async () => {
  await withParityGraph(async (page, errors) => {
    await prepare(page);
    const circle = page.locator('[data-graph-connection][data-connection-id="bc"] .fg-connection-ring');
    const initial = await marker(page, "bc");
    const stroke = await page.locator('[data-graph-connection][data-connection-id="bc"] [data-edge-path]').evaluate(path => {
      for (let index = 1; index < 100; index++) {
        const point = path.getPointAtLength(path.getTotalLength() * index / 100).matrixTransform(path.getScreenCTM());
        const hit = document.elementFromPoint(point.x, point.y);
        if (hit?.classList.contains("fg-connection-hit") && hit.closest("[data-connection-id]").dataset.connectionId === "bc") {
          return { x: point.x, y: point.y };
        }
      }
      throw new Error("Expected a reachable wire stroke outside the marker.");
    });
    await page.mouse.move(stroke.x, stroke.y);
    await page.mouse.down();
    await page.mouse.move(stroke.x + 40, stroke.y + 20, { steps: 5 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => Object.hasOwn(model.document.connections[1], "position")), false, "dragging the wire stroke only selects the link");
    assert.equal((await marker(page, "bc")).path, initial.path);
    const origin = await center(circle);
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x - 50, origin.y + 35, { steps: 10 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.equal((await marker(page, "bc")).path, initial.path);
    assert.equal(await page.evaluate(() => model.canUndo), false);
    const target = await center(page.locator('[data-node-id="a"]'));
    const again = await center(circle);
    await page.mouse.move(again.x, again.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 15 });
    await page.mouse.up();
    await expect(page.getByRole("status")).toContainText("outside node cards");
    assert.equal(await page.evaluate(() => Object.hasOwn(model.document.connections[1], "position")), false);
    assert.equal(await page.evaluate(() => model.canUndo), false);
    assert.equal((await marker(page, "bc")).path, initial.path);
    const burst = await page.evaluate(async () => {
      const hit = document.querySelector('.fg-connection-marker-hit[data-connection-id="bc"]');
      const bounds = hit.getBoundingClientRect(), x = bounds.left + bounds.width / 2, y = bounds.top + bounds.height / 2;
      const pointer = (type, dx, dy) => new PointerEvent(type, { pointerId: 77, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x + dx, clientY: y + dy, bubbles: true });
      hit.dispatchEvent(pointer("pointerdown", 0, 0));
      let writes = 0;
      const original = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name, value) {
        if (name === "d" && this.hasAttribute("data-edge-path")) writes++;
        return original.call(this, name, value);
      };
      try {
        for (let index = 1; index <= 120; index++) document.dispatchEvent(pointer("pointermove", -index / 4, index / 8));
        const immediate = writes;
        await new Promise(resolve => requestAnimationFrame(resolve));
        const afterFrame = writes;
        document.querySelector(".fg-graph-view").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await new Promise(resolve => requestAnimationFrame(resolve));
        return { immediate, afterFrame, canUndo: model.canUndo };
      } finally {
        Element.prototype.setAttribute = original;
      }
    });
    assert.deepEqual(burst, { immediate: 0, afterFrame: 1, canUndo: false });
    assert.equal((await marker(page, "bc")).path, initial.path);
    assert.deepEqual(errors, []);
  });
});

test("route style switches retain keyed controls and authored marker positions without editing history", async () => {
  await withParityGraph(async (page, errors) => {
    await prepare(page);
    await page.evaluate(() => {
      model.transact("Saved marker", draft => draft.set({ kind: "connection", id: "ab" }, ["position"], { x: 300, y: 280 }));
      graph.refresh();
      window.savedStyleDocument = JSON.stringify(model.document);
      window.retainedRoute = document.querySelector('[data-graph-connection][data-connection-id="ab"]');
      window.retainedRing = retainedRoute.querySelector(".fg-connection-ring");
    });
    for (const style of ["orthogonal", "curved", "orthogonal", "curved"]) {
      const shape = await page.evaluate(style => {
        window.connectionStyle = style;
        graph.refresh();
        const group = document.querySelector('[data-graph-connection][data-connection-id="ab"]');
        return { path: group.querySelector("[data-edge-path]").getAttribute("d"), retained: group === retainedRoute && group.querySelector(".fg-connection-ring") === retainedRing,
          unchanged: JSON.stringify(model.document) === savedStyleDocument };
      }, style);
      assert.equal(shape.retained, true);
      assert.equal(shape.unchanged, true);
      if (style === "orthogonal") {
        assert.doesNotMatch(shape.path, /[CQ]/);
        const numbers = shape.path.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi).map(Number);
        for (let index = 2; index < numbers.length; index += 2) {
          assert.ok(Math.abs(numbers[index] - numbers[index - 2]) < 0.00001 || Math.abs(numbers[index + 1] - numbers[index - 1]) < 0.00001);
        }
      } else {
        assert.match(shape.path, /C/);
        assert.doesNotMatch(shape.path, /[LQ]/, "a non-aligned fully curved link has no straight sections");
      }
      const route = await marker(page);
      assert.deepEqual(route.point, { x: 300, y: 280 });
      assert.ok(style === "orthogonal" ? route.distance <= route.radius + 0.0001 : route.distance < 1,
        "orthogonal routes intersect the nodule footprint while curved routes retain its exact center");
    }
    await page.evaluate(() => {
      model.select({ targets: [{ kind: "connection", id: "ab" }], primary: { kind: "connection", id: "ab" } });
      model.transact("Far saved marker", draft => draft.set({ kind: "connection", id: "ab" }, ["position"], { x: 900, y: 600 }));
      graph.refresh();
      graph.fit(true);
    });
    const fitted = await page.locator('[data-graph-connection][data-connection-id="ab"] .fg-connection-ring').evaluate(ring => {
      const surface = ring.closest("[data-graph-surface]").getBoundingClientRect(), bounds = ring.getBoundingClientRect();
      return bounds.left >= surface.left && bounds.right <= surface.right && bounds.top >= surface.top && bounds.bottom <= surface.bottom;
    });
    assert.equal(fitted, true, "Fit selection includes the authored steering point");
    await page.evaluate(() => { model.undo(); model.undo(); });
    assert.equal(await page.evaluate(() => model.canUndo), false, "style switches add no authored history");
    assert.deepEqual(errors, []);
  });
});

test("a physically moved Playground effect marker survives JSON export and saved-draft reload", async () => {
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
    await page.getByRole("button", { name: "Fit all", exact: true }).click();
    const circle = page.locator('[data-graph-connection][data-connection-id="review-to-publish"] .fg-connection-ring');
    const origin = await center(circle);
    const destination = await circle.evaluate(circle => {
      const point = new DOMPoint(660, 240).matrixTransform(circle.getScreenCTM());
      return { x: point.x, y: point.y };
    });
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(destination.x, destination.y, { steps: 20 });
    await page.mouse.up();
    await expect(page.locator('[data-inspector-target="connection:review-to-publish"]')).toBeVisible();
    await page.getByRole("button", { name: "View JSON", exact: true }).click();
    const saved = JSON.parse(await page.locator("#json-content").textContent());
    await page.getByRole("button", { name: "Close JSON", exact: true }).click();
    const position = saved.connections.find(connection => connection.id === "review-to-publish").position;
    assert.ok(position && Math.abs(position.x - 660) < 0.001 && Math.abs(position.y - 240) < 0.001);
    const expected = structuredClone(samples[0].document);
    expected.connections.find(connection => connection.id === "review-to-publish").position = position;
    assert.deepEqual(saved, expected, "the drag authors only the selected marker position");
    const flow = await guideFlow(page, "review-to-publish");
    assert.ok(flow.flowAlignment > 0.8, "the guide follows the complete downward connection rather than imposing a rightward virtual port");
    assert.ok(flow.curvatureJump < 0.02, "curvature stays continuous through the guide instead of creating two S bends");
    assert.equal(flow.visits, 1, "the route traverses the guide neighborhood once");
    assert.ok(flow.backtrack < 1, "this unobstructed downward route does not turn upward");
    assert.equal(flow.path.match(/M/g).length, 1, "one painted path connects the output and input");
    const smallOrigin = await center(circle);
    await page.mouse.move(smallOrigin.x, smallOrigin.y);
    await page.mouse.down();
    await page.mouse.move(smallOrigin.x + 5, smallOrigin.y + 1);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    let previous = await guideFlow(page, "review-to-publish");
    for (const offset of [...Array.from({ length: 13 }, (_, index) => index / 2), ...Array.from({ length: 12 }, (_, index) => (11 - index) / 2)]) {
      await page.mouse.move(smallOrigin.x + 5 + offset, smallOrigin.y + 1 + offset / 5);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      const current = await guideFlow(page, "review-to-publish");
      const displacement = Math.max(...current.arc.map((point, index) => Math.hypot(point.x - previous.arc[index].x, point.y - previous.arc[index].y)));
      assert.ok(displacement < 6, "small guide movements retain a nearby continuous curve");
      previous = current;
    }
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.equal((await guideFlow(page, "review-to-publish")).path, flow.path, "cancelling restores the complete pre-drag curve");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await page.getByRole("button", { name: "View JSON", exact: true }).click();
    assert.deepEqual(JSON.parse(await page.locator("#json-content").textContent()), samples[0].document, "one undo removes the original guide drag");
    await page.getByRole("button", { name: "Close JSON", exact: true }).click();
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.locator("#save-state")).toHaveText("Draft saved on this device");
    await page.reload();
    await expect(page.locator("[data-graph-node]")).toHaveCount(samples[0].document.nodes.length);
    await expect(page.locator("#notice")).toContainText("restored your saved draft");
    await page.getByRole("button", { name: "Fit all", exact: true }).click();
    const restored = await marker(page, "review-to-publish");
    assert.deepEqual(restored.point, position);
    assert.ok(restored.distance < 1, "the reloaded route still passes through the saved effect marker");
    await page.getByRole("button", { name: "View JSON", exact: true }).click();
    assert.deepEqual(JSON.parse(await page.locator("#json-content").textContent()), saved);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
