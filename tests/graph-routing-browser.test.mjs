import assert from "node:assert/strict";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";
import { createPreviewServer } from "../scripts/preview.mjs";
import { samples } from "../examples/playground/samples.mjs";

/** Samples actual SVG geometry, permitting only contiguous entry/exit within the thin endpoint rails. */
async function routeProbe(page, connections, pending = false) {
  return page.locator("[data-graph-surface]").evaluate((surface, { connections, pending }) => {
    const cards = [...surface.querySelectorAll("[data-graph-node]")].map(card => ({
      id: card.dataset.nodeId,
      bounds: card.getBoundingClientRect()
    }));
    return connections.map(connection => {
      const group = pending ? surface.querySelector("[data-graph-pending]")
        : surface.querySelector(`[data-graph-connection][data-connection-id="${connection.id}"]`);
      const path = group.querySelector(pending ? "[data-pending-connection]" : "[data-edge-path]");
      const matrix = path.getScreenCTM();
      const length = path.getTotalLength();
      const first = path.getPointAtLength(0).matrixTransform(matrix);
      const last = path.getPointAtLength(length).matrixTransform(matrix);
      const source = surface.querySelector(`[data-node-id="${connection.source.nodeId}"] [data-port-id="${connection.source.portId}"]`).getBoundingClientRect();
      const target = surface.querySelector(`[data-node-id="${connection.target.nodeId}"] [data-port-id="${connection.target.portId}"]`).getBoundingClientRect();
      const ring = pending ? null : group.querySelector(".fg-connection-ring");
      const markerHit = pending ? null : surface.querySelector(`.fg-connection-marker-hit[data-connection-id="${connection.id}"]`);
      const marker = ring ? new DOMPoint(Number(ring.getAttribute("cx")), Number(ring.getAttribute("cy"))).matrixTransform(matrix) : null;
      const decorations = pending ? [] : [ring, group.querySelector("[data-connection-caption]")];
      const decorationOverlaps = decorations.flatMap(element => {
        const bounds = element.getBoundingClientRect();
        if (!bounds.width || !bounds.height) {
          return [];
        }
        return cards.filter(card => bounds.left < card.bounds.right - 0.5 && bounds.right > card.bounds.left + 0.5
          && bounds.top < card.bounds.bottom - 0.5 && bounds.bottom > card.bounds.top + 0.5).map(card => card.id);
      });
      let markerDistance = Infinity;
      const collisions = new Set();
      const steps = Math.max(1, Math.ceil(length));
      const points = Array.from({ length: steps + 1 }, (_, index) => path.getPointAtLength(length * index / steps).matrixTransform(matrix));
      const inside = (point, bounds) => point.x > bounds.left + 0.5 && point.x < bounds.right - 0.5
        && point.y > bounds.top + 0.5 && point.y < bounds.bottom - 0.5;
      const sourceCard = cards.find(card => card.id === connection.source.nodeId);
      const targetCard = cards.find(card => card.id === connection.target.nodeId);
      const firstOutside = points.findIndex(point => !inside(point, sourceCard.bounds));
      const sourceExit = firstOutside < 0 ? points.length : firstOutside;
      const targetEntry = points.findLastIndex(point => !inside(point, targetCard.bounds)) + 1;
      for (let index = 0; index <= steps; index++) {
        const point = points[index];
        if (marker) {
          markerDistance = Math.min(markerDistance, Math.hypot(point.x - marker.x, point.y - marker.y));
        }
        for (const card of cards) {
          const bounds = card.bounds;
          if (!inside(point, bounds)) {
            continue;
          }
          const sourcePortal = card.id === connection.source.nodeId
            && point.x >= first.x - 0.5 && index < sourceExit;
          const targetPortal = card.id === connection.target.nodeId
            && point.x <= last.x + 0.5 && index >= targetEntry;
          if (!sourcePortal && !targetPortal) {
            collisions.add(card.id);
          }
        }
      }
      const hit = pending ? null : surface.querySelector(`.fg-connection-hits [data-connection-id="${connection.id}"] path`);
      return {
        id: connection.id,
        collisions: [...collisions],
        decorationOverlaps,
        attached: Math.hypot(first.x - source.right, first.y - source.top - source.height / 2) < 0.5
          && Math.hypot(last.x - target.left, last.y - target.top - target.height / 2) < 0.5,
        markerOnPath: !marker || markerDistance < 1.1,
        matchingMarkerHit: !ring || markerHit && ["cx", "cy", "r"].every(attribute => markerHit.getAttribute(attribute) === ring.getAttribute(attribute)),
        matchingHitPath: !hit || hit.getAttribute("d") === path.getAttribute("d")
      };
    });
  }, { connections, pending });
}

function assertClearRoutes(routes) {
  for (const route of routes) {
    assert.deepEqual(route.collisions, [], `${route.id} avoids all card bodies outside its endpoint stubs`);
    assert.deepEqual(route.decorationOverlaps, [], `${route.id} keeps its marker and caption clear of cards`);
    assert.equal(route.attached, true, `${route.id} retains exact port attachments`);
    assert.equal(route.markerOnPath, true, `${route.id} keeps its marker on the route`);
    assert.equal(route.matchingMarkerHit, true, `${route.id} keeps its marker hit target aligned`);
    assert.equal(route.matchingHitPath, true, `${route.id} retains a matching physical hit path`);
  }
}

/** Measures sustained parallel overlap, excluding short endpoint stems and isolated crossings. */
async function sharedCorridors(page) {
  return page.locator("[data-graph-surface]").evaluate(surface => {
    const paths = [...surface.querySelectorAll("[data-edge-path]")].map(path => {
      const length = path.getTotalLength();
      const points = [];
      for (let distance = 40; distance < length - 40; distance += 2) {
        const point = path.getPointAtLength(distance);
        const before = path.getPointAtLength(Math.max(0, distance - 1));
        const after = path.getPointAtLength(Math.min(length, distance + 1));
        const magnitude = Math.hypot(after.x - before.x, after.y - before.y) || 1;
        points.push({ x: point.x, y: point.y, dx: (after.x - before.x) / magnitude, dy: (after.y - before.y) / magnitude });
      }
      return { id: path.closest("[data-connection-id]").dataset.connectionId, points };
    });
    let longest = 0, pair = [];
    for (let first = 0; first < paths.length; first++) {
      for (let second = first + 1; second < paths.length; second++) {
        let run = 0;
        for (const point of paths[first].points) {
          const shared = paths[second].points.some(other => Math.hypot(point.x - other.x, point.y - other.y) < 2
            && Math.abs(point.dx * other.dx + point.dy * other.dy) > 0.98);
          run = shared ? run + 2 : 0;
          if (run > longest) {
            longest = run;
            pair = [paths[first].id, paths[second].id];
          }
        }
      }
    }
    return { longest, pair };
  });
}

/** Records screen-space arc samples so corridor flips cannot hide behind unchanged command counts. */
async function routingFrame(page) {
  return page.locator("[data-graph-surface]").evaluate(surface => {
    const scale = new DOMMatrix(getComputedStyle(surface.querySelector(".fg-viewport")).transform).a;
    const cards = Object.fromEntries([...surface.querySelectorAll("[data-graph-node]")].map(card => {
      const bounds = card.getBoundingClientRect();
      return [card.dataset.nodeId, { x: bounds.left, y: bounds.top }];
    }));
    const paths = Object.fromEntries([...surface.querySelectorAll("[data-edge-path]")].map(path => {
      const matrix = path.getScreenCTM(), length = path.getTotalLength();
      const points = Array.from({ length: 21 }, (_, index) => {
        const point = path.getPointAtLength(length * index / 20).matrixTransform(matrix);
        return { x: point.x, y: point.y };
      });
      return [path.closest("[data-connection-id]").dataset.connectionId, points];
    }));
    return { cards, paths, scale };
  });
}

function maximumRouteDisplacement(before, after, delta = { x: 0, y: 0 }) {
  let maximum = 0;
  for (const [id, points] of Object.entries(before.paths)) {
    for (let index = 0; index < points.length; index++) {
      maximum = Math.max(maximum, Math.hypot(points[index].x + delta.x - after.paths[id][index].x,
        points[index].y + delta.y - after.paths[id][index].y));
    }
  }
  return maximum;
}

test("routes avoid unrelated cards through drag rollback, resize, deletion, previews and viewport navigation", async () => {
  await withParityGraph(async (page, errors) => {
    const connections = await page.evaluate(async () => {
      const { DocumentModel } = await import("/dist/model/editing/document-model.js");
      const { GraphController } = await import("/dist/workbench/graph/interaction-controller.js");
      const schema = structuredClone(model.schema);
      const initial = structuredClone(model.document);
      graph.dispose();
      catalog.dispose();
      schema.nodes[0].rules.allowSelfConnections = true;
      schema.instanceRules = { documentId: initial.id, nodes: { c: structuredClone(schema.nodes[0].rules) } };
      initial.nodes[0].position = { x: 70, y: 140 };
      initial.nodes[1].position = { x: 640, y: 140 };
      initial.nodes[2].position = { x: 340, y: 130 };
      const route = (id, sourceId, targetId) => ({
        id, type: "route", source: { nodeId: sourceId, portId: "out" },
        target: { nodeId: targetId, portId: "in" }, values: {}, blocks: {}
      });
      initial.connections = [route("ab", "a", "b"), route("ba", "b", "a"), route("self", "a", "a")];
      window.enlargeBlocker = false;
      window.model = new DocumentModel(schema, initial, {
        policy: {
          evaluate(proposal) {
            const schema = structuredClone(proposal.schema);
            const rules = schema.instanceRules.nodes.c;
            rules.ports = schema.nodes[0].rules.ports;
            if (enlargeBlocker) {
              rules.ports = [...rules.ports, ...Array.from({ length: 8 }, (_, index) => ({
                id: "extra-" + index, label: "Extra output " + index, direction: "output"
              }))];
            }
            return { kind: "accept", document: proposal.proposed, schema };
          }
        }
      });
      window.graph = new GraphController(document.querySelector("#graph"), model, {
        getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28 })
      });
      window.routingInitial = initial;
      graph.resize();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return initial.connections;
    });
    const path = page.locator('[data-graph-connection][data-connection-id="ab"] [data-edge-path]');
    const initialPath = await path.getAttribute("d");
    assertClearRoutes(await routeProbe(page, connections));
    const maskTopology = await page.locator("[data-graph-connections]").evaluate(svg => {
      const masked = [...svg.querySelectorAll("[mask]")];
      const layer = masked[0];
      return {
        applications: masked.length,
        routes: layer?.querySelectorAll("[data-graph-connection]").length,
        pending: layer?.contains(svg.querySelector("[data-graph-pending]"))
      };
    });
    assert.deepEqual(maskTopology, { applications: 1, routes: connections.length, pending: true },
      "all foreground routes and their preview share one filtered label-mask composite");
    assert.equal(await page.evaluate(() => model.canUndo), false);
    const reordered = await page.evaluate(async () => {
      const { DocumentModel } = await import("/dist/model/editing/document-model.js");
      const { GraphController } = await import("/dist/workbench/graph/interaction-controller.js");
      const original = Object.fromEntries([...document.querySelectorAll("#graph [data-edge-path]")].map(path => [
        path.closest("[data-connection-id]").dataset.connectionId, path.getAttribute("d")
      ]));
      const documentValue = structuredClone(routingInitial);
      documentValue.connections.reverse();
      const container = document.createElement("div");
      container.style.width = "1200px";
      container.style.height = "800px";
      document.body.append(container);
      const comparison = new GraphController(container, new DocumentModel(model.schema, documentValue), {
        getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28 })
      });
      comparison.resize();
      try {
        return [...container.querySelectorAll("[data-edge-path]")].every(path => {
          const before = original[path.closest("[data-connection-id]").dataset.connectionId];
          const numbers = value => value.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
          const first = numbers(before), second = numbers(path.getAttribute("d"));
          return before.replace(/[^A-Z]/g, "") === path.getAttribute("d").replace(/[^A-Z]/g, "")
            && first.length === second.length && first.every((value, index) => Math.abs(value - second[index]) < 0.001);
        });
      } finally {
        comparison.dispose();
        container.remove();
      }
    });
    assert.equal(reordered, true, "fresh lane assignment follows stable route IDs rather than document array order");

    const blocker = page.locator('[data-node-id="c"] [data-node-title]');
    const position = await blocker.boundingBox();
    const intrusion = await path.evaluate(path => {
      const bounds = document.querySelector('[data-node-id="c"]').getBoundingClientRect();
      const center = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      let candidate;
      for (let index = 1; index < 100; index++) {
        const point = path.getPointAtLength(path.getTotalLength() * index / 100).matrixTransform(path.getScreenCTM());
        if (!candidate || Math.abs(point.x - center.x) < Math.abs(candidate.x - center.x)) {
          candidate = { x: point.x, y: point.y };
        }
      }
      const surface = document.querySelector("[data-graph-surface]").getBoundingClientRect();
      return { x: candidate.x - center.x, y: candidate.y - center.y, routeY: candidate.y - surface.top, height: bounds.height };
    });
    await page.mouse.move(position.x + position.width / 2, position.y + position.height / 2);
    await page.mouse.down();
    await page.evaluate(() => {
      window.cardReads = 0;
      window.originalRectReader = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () {
        if (this.hasAttribute("data-node-id") || this.hasAttribute("data-port-id")) {
          cardReads++;
        }
        return originalRectReader.call(this);
      };
    });
    try {
      await page.mouse.move(position.x + position.width / 2 + intrusion.x, position.y + position.height / 2 + intrusion.y, { steps: 20 });
      assert.notEqual(await path.getAttribute("d"), initialPath, "moving a nonincident blocker into the corridor updates the route during preview");
      assert.deepEqual(await page.evaluate(() => model.document), await page.evaluate(() => routingInitial));
      assert.equal(await page.evaluate(() => cardReads), 0, "drag uses cached card/port measurements");
    } finally {
      await page.evaluate(() => { Element.prototype.getBoundingClientRect = originalRectReader; });
    }
    assertClearRoutes(await routeProbe(page, connections));
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.equal(await path.getAttribute("d"), initialPath, "cancelling the unrelated drag restores the original detour");
    assertClearRoutes(await routeProbe(page, connections));

    await page.evaluate(({ routeY, height }) => {
      model.transact("Position resize blocker", draft => draft.set({ kind: "node", id: "c" }, ["position", "y"], routeY - height - 32));
    }, intrusion);
    const beforeResize = await path.getAttribute("d");
    await page.evaluate(() => {
      window.enlargeBlocker = true;
      model.transact("Resize unrelated blocker", draft => draft.set({ kind: "document" }, ["values", "layoutRevision"], 1));
    });
    await expect.poll(() => path.getAttribute("d")).not.toBe(beforeResize);
    assertClearRoutes(await routeProbe(page, connections));
    await page.evaluate(() => model.undo());
    assertClearRoutes(await routeProbe(page, connections));
    await page.evaluate(() => model.undo());
    assertClearRoutes(await routeProbe(page, connections));
    await page.evaluate(() => model.transact("Remove unrelated blocker", draft => draft.remove({ kind: "node", id: "c" })));
    assertClearRoutes(await routeProbe(page, connections));
    await page.evaluate(() => model.undo());
    assertClearRoutes(await routeProbe(page, connections));

    const navigationWork = await page.evaluate(() => {
      const originalRect = Element.prototype.getBoundingClientRect;
      const originalAttribute = Element.prototype.setAttribute;
      let reads = 0, pathWrites = 0;
      Element.prototype.getBoundingClientRect = function () {
        if (this.hasAttribute("data-node-id") || this.hasAttribute("data-port-id")) {
          reads++;
        }
        return originalRect.call(this);
      };
      Element.prototype.setAttribute = function (name, value) {
        if (name === "d" && this.hasAttribute("data-edge-path")) {
          pathWrites++;
        }
        return originalAttribute.call(this, name, value);
      };
      try {
        for (let index = 0; index < 30; index++) {
          graph.setViewport({ x: index, y: index, scale: 1 });
        }
        graph.setViewport({ x: 0, y: 0, scale: 1 });
        return { reads, pathWrites };
      } finally {
        Element.prototype.getBoundingClientRect = originalRect;
        Element.prototype.setAttribute = originalAttribute;
      }
    });
    assert.deepEqual(navigationWork, { reads: 0, pathWrites: 0 });
    for (const scale of [0.65, 1.8]) {
      await page.evaluate(scale => graph.setViewport({ x: 80, y: 80, scale }), scale);
      assertClearRoutes(await routeProbe(page, connections));
    }
    await page.evaluate(() => graph.setViewport({ x: 0, y: 0, scale: 1 }));
    const output = await page.locator('[data-node-id="a"] [data-port-id="out"]').boundingBox();
    const input = await page.locator('[data-node-id="b"] [data-port-id="in"]').boundingBox();
    await page.mouse.move(output.x + output.width / 2, output.y + output.height / 2);
    await page.mouse.down();
    await page.mouse.move(input.x + input.width / 2, input.y + input.height / 2, { steps: 10 });
    await expect(page.locator("[data-pending-connection]")).toBeVisible();
    assertClearRoutes(await routeProbe(page, [connections[0]], true));
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => model.document), await page.evaluate(() => routingInitial));
    assert.equal(await page.evaluate(() => model.canUndo), false);

    const hit = await path.evaluate(path => {
      for (let index = 1; index < 100; index++) {
        const point = path.getPointAtLength(path.getTotalLength() * index / 100).matrixTransform(path.getScreenCTM());
        const target = document.elementFromPoint(point.x, point.y);
        if (target?.closest(".fg-connection-hits") && target.closest("[data-connection-id]")?.dataset.connectionId === "ab") {
          return { x: point.x, y: point.y };
        }
      }
      throw new Error("Expected a reachable portion of the forward route outside shared route segments.");
    });
    await page.mouse.click(hit.x, hit.y);
    assert.deepEqual(await page.evaluate(() => model.selection.primary), { kind: "connection", id: "ab" });
    await page.evaluate(() => graph.fit());
    const fitted = await page.locator("[data-graph-surface]").evaluate(surface => {
      const bounds = surface.getBoundingClientRect();
      return [...surface.querySelectorAll("[data-edge-path]")].every(path => {
        const route = path.getBoundingClientRect();
        return route.left >= bounds.left - 1 && route.right <= bounds.right + 1
          && route.top >= bounds.top - 1 && route.bottom <= bounds.bottom + 1;
      });
    });
    assert.equal(fitted, true, "Fit all includes routed detours");
    assert.deepEqual(errors, []);
  });
});

test("all Playground sample connections avoid actual shadow-root card bodies after fitting", async () => {
  const server = createPreviewServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    for (const sample of samples) {
      await page.goto(`http://127.0.0.1:${server.address().port}/?sample=${sample.id}`);
      await expect(page.locator("[data-graph-node]")).toHaveCount(sample.document.nodes.length);
      await page.getByRole("button", { name: "Fit all", exact: true }).click();
      assertClearRoutes(await routeProbe(page, sample.document.connections));
      assert.equal(await page.locator("[data-edge-path]").evaluateAll(paths => paths.every(path => path.getAttribute("d").includes("C"))), true,
        `${sample.title} uses smooth cubic connection curves`);
      const overlap = await sharedCorridors(page);
      assert.ok(overlap.longest <= 32, `${sample.title} separates long shared corridors: ${JSON.stringify(overlap)}`);
      await page.getByRole("button", { name: "View JSON", exact: true }).click();
      assert.deepEqual(JSON.parse(await page.locator("#json-content").textContent()), sample.document, "routing does not author positions or graph data");
      await page.getByRole("button", { name: "Close JSON", exact: true }).click();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test("tiny Playground drags retain curved lanes through rollback, release and group translation", async () => {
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
    const title = page.locator('[data-node-id="review"] [data-node-title]');
    const initial = await routingFrame(page);
    const position = await title.boundingBox();
    const origin = { x: position.x + position.width / 2, y: position.y + position.height / 2 };
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    const offsets = [...Array.from({ length: 21 }, (_, index) => index / 2), ...Array.from({ length: 20 }, (_, index) => (19 - index) / 2)];
    let previous = await routingFrame(page);
    for (const offset of offsets) {
      await page.mouse.move(origin.x + offset, origin.y + offset / 5);
      const frame = await routingFrame(page);
      assert.ok(Math.abs(frame.cards.review.x - initial.cards.review.x - offset) < 0.15, "the dragged card follows pointer movement without backtracking");
      assert.ok(Math.abs(frame.cards.review.y - initial.cards.review.y - offset / 5) < 0.15);
      assert.ok(maximumRouteDisplacement(previous, frame) < 6, "small pointer movement must not switch to a distant route corridor");
      previous = frame;
    }
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.ok(maximumRouteDisplacement(initial, await routingFrame(page)) < 0.15, "cancellation restores every pre-drag route");
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();

    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    for (let offset = 0.5; offset <= 10; offset += 0.5) {
      await page.mouse.move(origin.x + offset, origin.y + offset / 5);
    }
    const lastPreview = await routingFrame(page);
    await page.mouse.up();
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
    const released = await routingFrame(page);
    assert.ok(maximumRouteDisplacement(lastPreview, released) < 0.15, "pointer release retains the last valid preview curve");
    assert.ok(Math.abs(released.cards.review.x - lastPreview.cards.review.x) < 0.15);
    assertClearRoutes(await routeProbe(page, samples[0].document.connections));
    await page.getByRole("button", { name: "Undo", exact: true }).click();

    await title.click();
    await page.keyboard.press("Control+a");
    const beforeGroup = await routingFrame(page);
    const groupPosition = await title.boundingBox();
    await page.mouse.move(groupPosition.x + groupPosition.width / 2, groupPosition.y + groupPosition.height / 2);
    await page.mouse.down();
    await page.mouse.move(groupPosition.x + groupPosition.width / 2 + 8, groupPosition.y + groupPosition.height / 2 + 5, { steps: 10 });
    const group = await routingFrame(page);
    for (const [id, card] of Object.entries(beforeGroup.cards)) {
      assert.ok(Math.abs(group.cards[id].x - card.x - 8) < 0.15 && Math.abs(group.cards[id].y - card.y - 5) < 0.15);
    }
    assert.ok(maximumRouteDisplacement(beforeGroup, group, { x: 8, y: 5 }) < 0.2, "connected group movement translates its routes and lane reservations together");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.ok(maximumRouteDisplacement(beforeGroup, await routingFrame(page)) < 0.15);
    await page.getByRole("button", { name: "View JSON", exact: true }).click();
    assert.deepEqual(JSON.parse(await page.locator("#json-content").textContent()), samples[0].document, "preview and cancellation do not author routing or position changes");
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
