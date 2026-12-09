import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";

async function routesMeetPorts(page) {
  return page.evaluate(() => {
    const path = document.querySelector('[data-graph-connection][data-connection-id="ab"] [data-edge-path]');
    const matrix = path.getScreenCTM();
    const start = path.getPointAtLength(0).matrixTransform(matrix), end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix);
    const source = document.querySelector('[data-node-id="a"] [data-port-id="out"]').getBoundingClientRect();
    const target = document.querySelector('[data-node-id="b"] [data-port-id="in"]').getBoundingClientRect();
    return Math.hypot(start.x - source.right, start.y - source.y - source.height / 2) < .5
      && Math.hypot(end.x - target.left, end.y - target.y - target.height / 2) < .5;
  });
}

test("side rails retain content space, external port labels disclose without moving hover targets, and routes follow expansion", async () => withParityGraph(async (page, errors) => {
  await page.evaluate(async () => {
    const { DocumentModel } = await import("/dist/model/editing/document-model.js");
    const { GraphController } = await import("/dist/workbench/graph/interaction-controller.js");
    const schema = structuredClone(model.schema), candidate = structuredClone(model.document);
    schema.nodes[0].rules.ports[0].label = "Input with an extraordinarily long connection name";
    schema.nodes[0].rules.ports.push(
      { id: "pending", label: "Test Result", direction: "output" },
      { id: "retry", label: "Retry publishing and preparing a lengthy report", direction: "output" }
    );
    schema.blocks[0].label = "Preparing copy";
    candidate.nodes[0].blocks.notes = [{ id: "copy", type: "note", values: {} }, { id: "publish", type: "note", values: {} }];
    graph.dispose();
    window.model = new DocumentModel(schema, candidate);
    window.graph = new GraphController(document.querySelector("#graph"), model, { getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28 }) });
    window.beforePortUi = model.snapshot;
    window.retainedPort = document.querySelector('[data-node-id="a"] [data-port-id="pending"]');
  });
  const card = page.locator('[data-node-id="a"]');
  const toggle = card.locator('[data-node-port-toggle]');
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  assert.deepEqual(await card.locator('.fg-port-label-short').allTextContents(), ["I..", "N..", "T..", "R.."]);

  for (const scale of [.65, 1, 1.8]) {
    await page.evaluate(scale => graph.setViewport({ x: 180, y: 80, scale }), scale);
    const layout = await card.evaluate(card => {
      const bounds = card.getBoundingClientRect(), main = card.querySelector('.fg-node-main').getBoundingClientRect();
      const ports = [...card.querySelectorAll('[data-port-id]')];
      const labels = [...card.querySelectorAll('.fg-port-label-short')];
      const blocks = [...card.querySelectorAll('.fg-block-label')];
      const slots = card.querySelector('.fg-block-slots').getBoundingClientRect();
      const fits = element => { const rect = element.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(element); return [...range.getClientRects()].every(text => text.left >= rect.left - .5 && text.right <= rect.right + .5 && text.top >= rect.top - .5 && text.bottom <= rect.bottom + .5); };
      return {
        inside: ports.every(port => { const rect = port.getBoundingClientRect(); return rect.left >= bounds.left && rect.right <= bounds.right && rect.top >= bounds.top && rect.bottom <= bounds.bottom; }),
        rails: ports.every(port => port.dataset.portDirection === 'input' ? port.getBoundingClientRect().right <= main.left : port.getBoundingClientRect().left >= main.right),
        outside: labels.every(label => label.closest('.fg-port-row').dataset.portDirection === 'input' ? label.getBoundingClientRect().right <= bounds.left : label.getBoundingClientRect().left >= bounds.right),
        centered: labels.every(label => { const text = label.getBoundingClientRect(), icon = label.closest('.fg-port-row').querySelector('[data-port-id]').getBoundingClientRect(); return Math.abs(text.y + text.height / 2 - icon.y - icon.height / 2) < .5; }),
        readableBlocks: blocks.every(label => fits(label) && label.getBoundingClientRect().bottom <= slots.bottom + .5),
        reachable: ports.every(port => { const rect = port.getBoundingClientRect(); return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === port; })
      };
    });
    assert.deepEqual(layout, { inside: true, rails: true, outside: true, centered: true, readableBlocks: true, reachable: true }, 'port layout at scale ' + scale);
    assert.equal(await routesMeetPorts(page), true);
  }

  await page.evaluate(() => graph.setViewport({ x: 180, y: 80, scale: 1 }));
  const pending = card.locator('[data-port-id="pending"]');
  const beforeHover = await pending.boundingBox();
  const shortBounds = await card.locator('[data-port-label="pending"] .fg-port-label-short').boundingBox();
  await page.mouse.move(shortBounds.x + shortBounds.width / 2, shortBounds.y + shortBounds.height / 2);
  await expect(card.locator('[data-port-label="pending"] .fg-port-label-full')).toHaveText("Test Result");
  await expect(card.locator('[data-port-label="pending"] .fg-port-label-full')).toBeVisible();
  assert.deepEqual(await pending.boundingBox(), beforeHover, "hovering abbreviation must not move connection targets");
  await page.mouse.move(10, 10);
  await pending.focus();
  await expect(card.locator('[data-port-label="pending"] .fg-port-label-full')).toBeVisible();
  assert.deepEqual(await pending.boundingBox(), beforeHover, "keyboard focus must not move connection targets");

  await toggle.focus(); await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("data-ports-expanded", "true");
  for (const label of await card.locator('.fg-port-label-full').all()) await expect(label).toBeVisible();
  assert.equal(await card.locator('.fg-port-label-full').evaluateAll(labels => labels.every(label => {
    const text = label.getBoundingClientRect(), icon = label.closest('.fg-port-row').querySelector('[data-port-id]').getBoundingClientRect();
    return Math.abs(text.y + text.height / 2 - icon.y - icon.height / 2) < .5;
  })), true, "wrapped expanded labels center on their circles");
  await page.evaluate(() => graph.refresh());
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  assert.equal(await page.evaluate(() => model.snapshot === beforePortUi && !model.canUndo && document.querySelector('[data-node-id="a"] [data-port-id="pending"]') === retainedPort), true);
  assert.equal(await routesMeetPorts(page), true);
  for (const selectionOnly of [false, true]) {
    await page.evaluate(selectionOnly => {
      if (selectionOnly) model.select({ targets: [{ kind: "node", id: "a" }], primary: { kind: "node", id: "a" } });
      graph.fit(selectionOnly);
    }, selectionOnly);
    const fitted = await card.locator('.fg-port-label-full').evaluateAll(labels => {
      const bounds = document.querySelector('[data-graph-surface]').getBoundingClientRect();
      return labels.every(label => { const rect = label.getBoundingClientRect(); return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1; });
    });
    assert.equal(fitted, true, selectionOnly ? "Fit selection includes expanded labels" : "Fit all includes expanded labels");
  }
  await toggle.focus(); await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await page.evaluate(() => model.transact("Remove node", draft => draft.remove({ kind: "node", id: "a" })));
  await expect(card).toHaveCount(0);
  await expect(page.locator('.fg-connection-hits .fg-connection-hit')).toHaveCount(0);
  await expect(page.locator('.fg-connection-marker-hit')).toHaveCount(0);
  await page.evaluate(() => model.undo());
  await expect(card).toHaveAttribute("data-ports-expanded", "true");
  assert.equal(await routesMeetPorts(page), true);

  await page.evaluate(() => graph.setViewport({ x: 180, y: 80, scale: 1 }));
  const hit = await page.evaluate(() => {
    const path = document.querySelector('.fg-connection-hits .fg-connection-hit'), matrix = path.getScreenCTM();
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
  await expect(page.locator('[data-graph-connection]')).toHaveCount(0);
  await expect(page.locator('.fg-connection-hits .fg-connection-hit')).toHaveCount(0);
  await expect(page.locator('.fg-connection-marker-hit')).toHaveCount(0);
  await page.evaluate(() => model.undo());
  await expect(page.locator('[data-graph-connection]')).toHaveCount(1);
  await expect(page.locator('.fg-connection-hits .fg-connection-hit')).toHaveCount(1);
  await expect(page.locator('.fg-connection-marker-hit')).toHaveCount(1);
  await page.evaluate(() => graph.dispose());
  await expect(page.locator('.fg-connection-hits')).toHaveCount(0);
  await expect(page.locator('.fg-connection-marker-hit')).toHaveCount(0);
  assert.deepEqual(errors, []);
}));

test("translucent hover and expanded labels soften crossing connectors while keeping port labels interactive", async () => withParityGraph(async (page, errors) => {
  await page.evaluate(async () => {
    const { DocumentModel } = await import("/dist/model/editing/document-model.js");
    const { GraphController } = await import("/dist/workbench/graph/interaction-controller.js");
    const schema = structuredClone(model.schema);
    schema.nodes[0].rules.ports[0].label = "An extraordinarily long incoming connection name";
    graph.dispose(); window.model = new DocumentModel(schema, source);
    window.graph = new GraphController(document.querySelector("#graph"), model, { getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28 }) });
  });
  const card = page.locator('[data-node-id="b"]');
  const short = await card.locator('[data-port-label="in"] .fg-port-label-short').boundingBox();
  await page.mouse.move(short.x + short.width / 2, short.y + short.height / 2);
  await expect(card.locator('[data-port-label="in"] .fg-port-label-full')).toBeVisible();
  const colors = await card.locator('[data-port-label="in"] .fg-port-label-full').evaluate(label => {
    const style = getComputedStyle(label), canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const alpha = color => { context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1); return context.getImageData(0, 0, 1, 1).data[3]; };
    return { background: alpha(style.backgroundColor), text: alpha(style.color), opacity: style.opacity };
  });
  assert.ok(colors.background > 127 && colors.background < 255, "label background is gently translucent");
  assert.equal(colors.text, 255, "label text stays opaque");
  assert.equal(colors.opacity, "1", "transparency belongs to the background rather than the text");
  for (const expanded of [false, true]) {
    if (expanded) await card.locator('[data-node-port-toggle]').click();
    const paint = await page.evaluate(async () => {
      const surface = document.querySelector('[data-graph-surface]').getBoundingClientRect();
      const path = document.querySelector('[data-graph-connection][data-connection-id="ab"] [data-edge-path]');
      const label = document.querySelector('[data-node-id="b"] [data-port-label="in"] .fg-port-label-full').getBoundingClientRect();
      let sample;
      for (let index = 1; index < 100; index++) {
        const point = path.getPointAtLength(path.getTotalLength() * index / 100).matrixTransform(path.getScreenCTM());
        if (point.x > label.left + 3 && point.x < label.right - 3 && point.y > label.top + 3 && point.y < label.bottom - 3) { sample = point; break; }
      }
      if (!sample) throw new Error("Expected the fixture connector to cross the long label.");
      // Rasterize the actual route and its masks separately from HTML text, making occlusion observable.
      const svg = path.ownerSVGElement.cloneNode(true), viewport = graph.snapshot.viewport;
      svg.setAttribute('width', String(surface.width)); svg.setAttribute('height', String(surface.height));
      svg.setAttribute('viewBox', [-viewport.x / viewport.scale, -viewport.y / viewport.scale, surface.width / viewport.scale, surface.height / viewport.scale].join(' '));
      for (const element of svg.querySelectorAll('foreignObject,text,circle')) element.remove();
      for (const element of svg.querySelectorAll('path')) {
        if (!element.hasAttribute('data-edge-path')) { element.remove(); continue; }
        element.setAttribute('fill', 'none'); element.setAttribute('stroke', 'cyan'); element.setAttribute('stroke-width', '6');
      }
      const alpha = async () => {
        const image = new Image(); image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)); await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = surface.width; canvas.height = surface.height;
        const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
        return context.getImageData(Math.floor(sample.x - surface.left), Math.floor(sample.y - surface.top), 1, 1).data[3];
      };
      const masked = await alpha();
      for (const element of svg.querySelectorAll('[mask]')) element.removeAttribute('mask');
      return { masked, unmasked: await alpha() };
    });
    assert.ok(paint.masked > 0 && paint.masked < paint.unmasked * .5, "connector stays faintly visible beneath a readable label");
    assert.ok(paint.unmasked > 0, "the connector would otherwise cross the label");
  }
  await page.evaluate(() => model.transact("Move overlapping label", draft => draft.set({ kind: "node", id: "b" }, ["position"], { x: 180, y: 20 })));
  await expect.poll(() => page.evaluate(() => model.document.nodes[1].position.x)).toBe(180);
  const overlap = await page.evaluate(() => {
    const label = document.querySelector('[data-node-id="b"] [data-port-label="in"] .fg-port-label-full').getBoundingClientRect();
    const ring = document.querySelector('[data-graph-connection][data-connection-id="ab"] .fg-connection-ring').getBoundingClientRect();
    const left = Math.max(label.left, ring.left), right = Math.min(label.right, ring.right);
    const top = Math.max(label.top, ring.top), bottom = Math.min(label.bottom, ring.bottom);
    if (right <= left || bottom <= top) throw new Error("Expected a label above the connector marker.");
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  });
  await page.mouse.click(overlap.x, overlap.y);
  await expect(card.locator('[data-port-id="in"]')).toBeFocused();
  assert.notDeepEqual(await page.evaluate(() => model.selection.primary), { kind: "connection", id: "ab" }, "a visually hidden marker cannot intercept the port label");
  assert.deepEqual(errors, []);
}));
