import assert from "node:assert/strict";
import test from "node:test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";

/** Exercises raw input bursts within one browser turn, before a presentation frame can run. */
test("pointer bursts paint once per frame and release commits its exact final coordinates", async () => {
  await withParityGraph(async (page, errors) => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const result = await page.evaluate(async () => {
      const title = document.querySelector('[data-node-id="a"] [data-node-title]');
      const bounds = title.getBoundingClientRect();
      const origin = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      const event = (type, x, y) => new PointerEvent(type, { pointerId: 51, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, bubbles: true });
      title.dispatchEvent(event("pointerdown", origin.x, origin.y));
      const initial = structuredClone(model.document);
      const originalAttribute = Element.prototype.setAttribute;
      const originalRect = Element.prototype.getBoundingClientRect;
      let paths = 0, maskWrites = 0, measurements = 0;
      Element.prototype.setAttribute = function (name, value) {
        if (name === "d" && this.hasAttribute("data-edge-path")) {
          paths++;
        }
        if (["x", "y", "width", "height"].includes(name) && (this.tagName === "mask" || this.parentElement?.tagName === "mask")) {
          maskWrites++;
        }
        return originalAttribute.call(this, name, value);
      };
      Element.prototype.getBoundingClientRect = function () {
        if (this.hasAttribute("data-node-id") || this.hasAttribute("data-port-id")) {
          measurements++;
        }
        return originalRect.call(this);
      };
      try {
        for (let index = 1; index <= 120; index++) {
          document.dispatchEvent(event("pointermove", origin.x + index / 2, origin.y + index / 4));
        }
        const beforeFrame = { paths, documentUnchanged: JSON.stringify(model.document) === JSON.stringify(initial) };
        await new Promise(resolve => requestAnimationFrame(resolve));
        const afterFrame = { paths, maskWrites, measurements, transform: title.closest("[data-node-id]").style.transform };
        document.dispatchEvent(event("pointermove", origin.x + 95, origin.y + 75));
        document.dispatchEvent(event("pointerup", origin.x + 80.25, origin.y + 40.75));
        const committed = structuredClone(model.document.nodes.find(node => node.id === "a").position);
        const afterRelease = paths;
        await new Promise(resolve => requestAnimationFrame(resolve));
        const lateWrites = paths - afterRelease;
        model.undo();
        return { beforeFrame, afterFrame, committed, lateWrites, restored: JSON.stringify(model.document) === JSON.stringify(initial), canUndo: model.canUndo };
      } finally {
        Element.prototype.setAttribute = originalAttribute;
        Element.prototype.getBoundingClientRect = originalRect;
      }
    });
    assert.deepEqual(result.beforeFrame, { paths: 0, documentUnchanged: true });
    assert.deepEqual(result.afterFrame, { paths: 1, maskWrites: 0, measurements: 0, transform: "translate(77px, 49px)" });
    assert.deepEqual(result.committed, { x: 97.25, y: 59.75 }, "release coordinates replace the queued move without waiting for a frame");
    assert.equal(result.lateWrites, 0, "release retires the scheduled projection");
    assert.equal(result.restored, true);
    assert.equal(result.canUndo, false, "one undo removes the complete drag transaction");
    assert.deepEqual(errors, []);
  });
});

test("cancel, refresh and disposal retire queued input while connection release probes its actual target", async () => {
  await withParityGraph(async (page, errors) => {
    const result = await page.evaluate(async () => {
      const initial = structuredClone(model.document);
      const title = document.querySelector('[data-node-id="a"] [data-node-title]');
      const bounds = title.getBoundingClientRect();
      const origin = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      const pointer = (type, x, y, id = 52) => new PointerEvent(type, { pointerId: id, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, bubbles: true });
      const start = () => {
        title.dispatchEvent(pointer("pointerdown", origin.x, origin.y));
        document.dispatchEvent(pointer("pointermove", origin.x + 120, origin.y + 60));
      };
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      start();
      document.querySelector(".fg-graph-view").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await frame();
      const escaped = title.closest("[data-node-id]").style.transform;
      start();
      graph.refresh();
      await frame();
      const refreshed = title.closest("[data-node-id]").style.transform;
      const other = document.querySelector('[data-node-id="b"] [data-node-title]');
      other.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 52, button: 0, ctrlKey: true, clientX: origin.x, clientY: origin.y, bubbles: true }));
      title.dispatchEvent(pointer("pointerdown", origin.x, origin.y));
      document.dispatchEvent(pointer("pointermove", origin.x + 120, origin.y + 60));
      document.dispatchEvent(pointer("pointermove", origin.x, origin.y));
      document.dispatchEvent(pointer("pointerup", origin.x, origin.y));
      const returnedMarks = graph.snapshot.markedNodeIds;
      const surface = document.querySelector("[data-graph-surface]");
      surface.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 54, button: 1, buttons: 4, clientX: 20, clientY: 20, bubbles: true }));
      document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 54, buttons: 4, clientX: 140, clientY: 80, bubbles: true }));
      graph.setViewport({ x: 100, y: 100, scale: 1.2 });
      await frame();
      const explicitViewport = graph.snapshot.viewport;
      graph.setViewport({ x: 0, y: 0, scale: 1 });
      const output = document.querySelector('[data-node-id="a"] [data-port-id="out"]');
      const source = output.getBoundingClientRect();
      const target = document.querySelector('[data-node-id="c"] [data-port-id="in"]').getBoundingClientRect();
      output.dispatchEvent(pointer("pointerdown", source.left + source.width / 2, source.top + source.height / 2, 53));
      document.dispatchEvent(pointer("pointermove", source.right + 50, source.bottom + 50, 53));
      document.dispatchEvent(pointer("pointerup", target.left + target.width / 2, target.top + target.height / 2, 53));
      const created = model.document.connections.find(connection => connection.id !== "ab");
      const endpoints = created && { source: created.source, target: created.target };
      model.undo();
      start();
      graph.dispose();
      await frame();
      return { escaped, refreshed, returnedMarks, explicitViewport, endpoints, unchanged: JSON.stringify(model.document) === JSON.stringify(initial), canUndo: model.canUndo, remaining: document.querySelectorAll("[data-graph-surface]").length };
    });
    assert.equal(result.escaped, "translate(17px, 19px)");
    assert.equal(result.refreshed, "translate(17px, 19px)");
    assert.deepEqual(result.returnedMarks, ["a", "b"], "out-and-back motion before one frame still counts as a group drag");
    assert.deepEqual(result.explicitViewport, { x: 100, y: 100, scale: 1.2 }, "an explicit viewport retires an older queued pan");
    assert.deepEqual(result.endpoints, { source: { nodeId: "a", portId: "out" }, target: { nodeId: "c", portId: "in" } });
    assert.equal(result.unchanged, true);
    assert.equal(result.canUndo, false);
    assert.equal(result.remaining, 0);
    assert.deepEqual(errors, []);
  });
});

test("wheel bursts prevent native scroll immediately and project the composed viewport once", async () => {
  await withParityGraph(async (page, errors) => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const result = await page.evaluate(async () => {
      const surface = document.querySelector("[data-graph-surface]");
      const viewport = surface.querySelector("[data-graph-viewport]");
      const initial = structuredClone(model.document);
      let styles = 0, paths = 0;
      const observer = new MutationObserver(records => {
        styles += records.filter(record => record.target === viewport && record.attributeName === "style").length;
        paths += records.filter(record => record.attributeName === "d" && record.target.hasAttribute("data-edge-path")).length;
      });
      observer.observe(surface, { subtree: true, attributes: true });
      try {
        surface.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 61, button: 1, buttons: 4, clientX: 20, clientY: 20, bubbles: true }));
        document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 61, buttons: 4, clientX: 140, clientY: 80, bubbles: true }));
        const prevented = [];
        const bounds = surface.getBoundingClientRect();
        for (let index = 0; index < 60; index++) {
          const event = new WheelEvent("wheel", { deltaY: -1, clientX: bounds.left + 300, clientY: bounds.top + 200, bubbles: true, cancelable: true });
          surface.dispatchEvent(event);
          prevented.push(event.defaultPrevented);
        }
        const before = getComputedStyle(viewport).transform;
        const desired = graph.snapshot.viewport;
        await new Promise(resolve => requestAnimationFrame(resolve));
        await Promise.resolve();
        return { prevented, before, desired, matrix: [...new DOMMatrix(getComputedStyle(viewport).transform).toFloat64Array()], styles, paths, unchanged: JSON.stringify(initial) === JSON.stringify(model.document), canUndo: model.canUndo };
      } finally {
        observer.disconnect();
      }
    });
    assert.equal(result.prevented.every(Boolean), true);
    assert.equal(result.before, "matrix(1, 0, 0, 1, 0, 0)");
    assert.equal(result.styles, 1, "a wheel burst produces one viewport mutation");
    assert.equal(result.paths, 0, "zooming reuses existing route geometry");
    assert.ok(Math.abs(result.matrix[0] - result.desired.scale) < 0.00001);
    assert.ok(Math.abs(result.matrix[12] - result.desired.x) < 0.0001 && Math.abs(result.matrix[13] - result.desired.y) < 0.0001);
    assert.equal(result.unchanged, true);
    assert.equal(result.canUndo, false);
    assert.deepEqual(errors, []);
  });
});

test("the shared label mask follows surface changes caused by status and toolbar chrome", async () => {
  await withParityGraph(async (page, errors) => {
    const sizes = await page.evaluate(async () => {
      const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const size = () => {
        const surface = document.querySelector("[data-graph-surface]");
        return { surface: surface.clientHeight, mask: Number(surface.querySelector("mask").getAttribute("height")) };
      };
      await settle();
      const initial = size();
      graph.copySelection();
      await settle();
      const status = size();
      graph.createNode("task", { x: 900, y: 200 });
      await settle();
      const cleared = size();
      graph.setToolbar();
      await settle();
      const toolbar = size();
      graph.setToolbar(document.querySelector("#navigation"));
      await settle();
      return { initial, status, cleared, toolbar, restored: size() };
    });
    for (const [phase, size] of Object.entries(sizes)) {
      assert.equal(size.mask, size.surface, `the mask covers the complete surface after ${phase}`);
    }
    assert.ok(sizes.status.surface < sizes.initial.surface, "a visible status row reduces canvas height");
    assert.equal(sizes.cleared.surface, sizes.initial.surface);
    assert.ok(sizes.toolbar.surface < sizes.initial.surface, "moving controls into the graph reduces canvas height");
    assert.equal(sizes.restored.surface, sizes.initial.surface);
    assert.deepEqual(errors, []);
  });
});
