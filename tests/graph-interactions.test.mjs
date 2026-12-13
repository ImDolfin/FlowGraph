import assert from "node:assert/strict";
import test from "node:test";
import { worldPoint, intersects } from "../dist/workbench/graph/geometry.js";
import {
  canProjectViewport,
  clampViewport,
  dragDelta,
  zoomAt,
  fitBounds,
} from "../dist/workbench/graph/interactions/geometry.js";
import { NavigationHistory } from "../dist/workbench/graph/interactions/navigation-history.js";
import { resolveGraphNavigation } from "../dist/workbench/graph/interactions/navigation-options.js";
import { nodeSelection, selectedNodeIds } from "../dist/workbench/graph/interactions/selection.js";
import {
  definitionGroups,
  menuPosition,
  recentDefinitions,
  recordRecent,
  restoreRecents,
} from "../dist/workbench/graph/interactions/menus.js";

const node = id => ({ kind: "node", id });
const defaults = resolveGraphNavigation();

test("navigation defaults remain stable and overrides are detached and validated", () => {
  assert.deepEqual(defaults, {
    minimumScale: 0.45,
    maximumScale: 1.8,
    fitPadding: 28,
    fitSelectionPadding: 20,
    historyLimit: 30,
    recentDefinitionLimit: 8,
  });
  const overrides = { minimumScale: 2, maximumScale: 2, historyLimit: 0 };
  const resolved = resolveGraphNavigation(overrides);
  assert.ok(Object.isFrozen(resolved));
  overrides.minimumScale = 1;
  assert.equal(resolved.minimumScale, 2);
  assert.equal(resolved.historyLimit, 0);
  for (const options of [
    { minimumScale: 0 },
    { maximumScale: 0.1 },
    { maximumScale: Infinity },
    { fitPadding: -1 },
    { fitSelectionPadding: NaN },
    { fitPadding: null },
    { historyLimit: 0.5 },
    { recentDefinitionLimit: Number.MAX_SAFE_INTEGER + 1 },
    { minimumScale: Number.MIN_VALUE, maximumScale: Number.MIN_VALUE },
    { minimumScale: 1e-306, maximumScale: 1e-306 },
  ]) {
    assert.throws(() => resolveGraphNavigation(options), RangeError);
  }
});

test("canvas coordinates account for pan and zoom without changing the viewport", () => {
  const viewport = { x: 100, y: -40, scale: 2 };
  assert.deepEqual(worldPoint({ x: 160, y: 20 }, viewport), { x: 30, y: 30 });
  assert.deepEqual(viewport, { x: 100, y: -40, scale: 2 });
});

test("cursor zoom preserves the world point under the cursor", () => {
  const viewport = { x: 120, y: 55, scale: 1 };
  const cursor = { x: 480, y: 260 };
  const next = zoomAt(viewport, cursor, -1, defaults);
  assert.equal(next.scale, 1.08);
  assert.deepEqual(worldPoint(cursor, next), worldPoint(cursor, viewport));
});

test("zoom clamps to the supported range", () => {
  assert.equal(zoomAt({ x: 0, y: 0, scale: 1.8 }, { x: 0, y: 0 }, -100, defaults).scale, 1.8);
  assert.equal(zoomAt({ x: 0, y: 0, scale: 0.45 }, { x: 0, y: 0 }, 100, defaults).scale, 0.45);
});

test("wheel-out never increases scale after the fitted floor rises", () => {
  const viewport = { x: 25, y: 30, scale: 0.1 };
  const center = { x: 400, y: 300 };
  const range = { minimumScale: 0.2, maximumScale: 1.8 };
  assert.deepEqual(zoomAt(viewport, center, 1, range), viewport);
  assert.deepEqual(zoomAt(viewport, center, 0, range), viewport);
  assert.equal(zoomAt(viewport, center, -1, range).scale, 0.2);
});

test("clamping a transform preserves the canvas center's world position", () => {
  const viewport = { x: 100, y: -40, scale: 2 };
  const size = { width: 800, height: 600 };
  const center = { x: 400, y: 300 };
  const clamped = clampViewport(viewport, size, { minimumScale: 0.8, maximumScale: 1.2 });
  assert.equal(clamped.scale, 1.2);
  assert.deepEqual(worldPoint(center, clamped), worldPoint(center, viewport));
});

test("viewport projection requires finite inverse canvas coordinates and projected graph bounds", () => {
  const size = { width: 800, height: 600 };
  const bounds = { left: 100, top: 100, width: 144, height: 80 };
  const viewport = { x: 0, y: 0, scale: 1e10 };
  assert.equal(canProjectViewport(viewport, size, bounds), true);
  assert.equal(canProjectViewport({ ...viewport, scale: Number.MAX_VALUE }, size, bounds), false);
  assert.equal(canProjectViewport({ ...viewport, scale: Number.MIN_VALUE }, size, bounds), false);
  assert.equal(canProjectViewport({ ...viewport, x: -Number.MAX_VALUE, scale: 0.5 }, size, bounds), false);
});

test("free movement and snapped drag use one anchor delta for a group", () => {
  const start = { x: 10, y: 20 }, delta = { x: 13, y: 17 };
  assert.deepEqual(dragDelta(start, delta, false, 28), delta);
  assert.deepEqual(dragDelta(start, delta, true, 28), { x: 18, y: 8 });
  assert.deepEqual({ x: 100 + dragDelta(start, delta, true, 28).x, y: 200 + dragDelta(start, delta, true, 28).y }, { x: 118, y: 208 });
});

test("invalid grid settings preserve free dragging", () => {
  for (const size of [0, -1, Infinity, NaN]) assert.deepEqual(dragDelta({ x: 1, y: 2 }, { x: 3, y: 4 }, true, size), { x: 3, y: 4 });
});

test("grid snapping retains free movement on an axis when its arithmetic overflows", () => {
  assert.deepEqual(dragDelta({ x: 2, y: 0 }, { x: 1, y: Number.MIN_VALUE }, true, Number.MIN_VALUE), {
    x: 1,
    y: Number.MIN_VALUE,
  });
  assert.deepEqual(dragDelta({ x: 1.6e308, y: 0 }, { x: 1e306, y: 0 }, true, 9.5e307), {
    x: 1e306,
    y: 0,
  });
});

test("marquee intersection uses actual tall-card bounds", () => {
  const card = { left: 20, top: 20, width: 220, height: 320 };
  assert.equal(intersects(card, { left: 10, top: 300, width: 30, height: 20 }), true);
  assert.equal(intersects(card, { left: 250, top: 300, width: 30, height: 20 }), false);
});

test("a plain click preserves an existing multi-selection drag group", () => {
  const current = { targets: [node("a"), node("b")], primary: node("a") };
  assert.deepEqual(nodeSelection(current, "b", false), { targets: current.targets, primary: node("b") });
});

test("Ctrl or Meta selection adds and toggles exact node identities", () => {
  const first = nodeSelection({ targets: [node("a")] }, "A", true);
  assert.deepEqual(first.targets, [node("a"), node("A")]);
  const removed = nodeSelection(first, "a", true);
  assert.deepEqual(removed, { targets: [node("A")], primary: node("A") });
  assert.deepEqual(nodeSelection(removed, "A", true), { targets: [] });
});

test("clicking a node outside the selection replaces connection or block selection", () => {
  assert.deepEqual(nodeSelection({ targets: [{ kind: "connection", id: "edge" }] }, "a", false), { targets: [node("a")], primary: node("a") });
});

test("navigation resolves node owners of selected blocks and connections without runtime categories", () => {
  const document = {
    nodes: [
      { id: "a", blocks: { notes: [{ id: "note" }] } },
      { id: "b", blocks: {} }
    ],
    connections: [{ id: "edge", source: { nodeId: "a" }, target: { nodeId: "b" }, blocks: { effects: [{ id: "effect" }] } }]
  };
  assert.deepEqual(selectedNodeIds(document, { targets: [{ kind: "block", id: "note" }] }), ["a"]);
  assert.deepEqual(selectedNodeIds(document, { targets: [{ kind: "block", id: "effect" }, node("a")] }), ["a", "b"]);
  assert.deepEqual(selectedNodeIds(document, { targets: [{ kind: "connection", id: "edge" }] }), ["a", "b"]);
});

test("fit centers large world bounds with surface-pixel padding", () => {
  const bounds = { left: -5000, top: -5000, width: 10000, height: 10000 };
  const viewport = fitBounds(bounds, { width: 800, height: 600 }, 20, defaults.maximumScale);
  assert.equal(viewport.scale, 0.056);
  assert.deepEqual({ x: viewport.x, y: viewport.y }, { x: 400, y: 300 });
});

test("fit caps point extents and skips surfaces with no usable area", () => {
  const bounds = { left: 10, top: 30, width: 0, height: 100 };
  const scale = 2.5;
  assert.deepEqual(fitBounds(bounds, { width: 10, height: 400 }, 25, scale), { x: -20, y: 0, scale });
  assert.equal(fitBounds(bounds, { width: 0, height: 400 }, 25, scale), null);
  assert.equal(fitBounds(bounds, { width: 400, height: 50 }, 25, scale), null);
});

test("default navigation history keeps the newest thirty detached snapshots", () => {
  const history = new NavigationHistory(defaults.historyLimit);
  for (let x = 0; x < 35; x++) {
    const viewport = { x, y: 0, scale: 1 };
    history.record({ viewport, selection: { targets: [] }, marks: [] });
    viewport.x = -1;
  }

  assert.equal(history.back.length, 30);
  assert.equal(history.back[0].viewport.x, 5);
  assert.equal(history.back.at(-1).viewport.x, 34);
});

test("full definition menus sort categories and retain definitions in their category", () => {
  const definitions = [{ type: "wait", category: "Timing" }, { type: "log", category: "General" }, { type: "notify", category: "alerts" }];
  const groups = definitionGroups(definitions, item => item.category);
  assert.deepEqual(groups.map(group => group.title), ["alerts", "General", "Timing"]);
  assert.deepEqual(groups[1].definitions.map(item => item.type), ["log"]);
});

test("uncategorized menu entries use a neutral default group", () => {
  assert.deepEqual(definitionGroups([{ type: "node" }], item => item.category), [{ title: "General", definitions: [{ type: "node" }] }]);
});

test("recent menus contain only available exact compatible definitions in usage order", () => {
  const definitions = [{ type: "Wait" }, { type: "Log" }, { type: "Notify" }];
  assert.deepEqual(recentDefinitions(definitions, ["Notify", "wait", "missing", "Wait"], item => item.type), [{ type: "Notify" }, { type: "Wait" }]);
});

test("recent menus preserve an explicit empty state rather than listing the full catalog", () => {
  assert.deepEqual(recentDefinitions([{ type: "a" }], [], item => item.type), []);
});

test("context menu geometry remains inside its own surface", () => {
  assert.deepEqual(menuPosition(490, 390, 500, 400, 180, 120), { left: 312, top: 272 });
  assert.deepEqual(menuPosition(-100, -20, 100, 80, 180, 120), { left: 0, top: 0 });
});

test("recent usage is bounded and does not merge case-sensitive schema keys", () => {
  const limit = defaults.recentDefinitionLimit;
  const recents = restoreRecents(null, limit);
  recordRecent(recents, "nodes", "station", limit);
  recordRecent(recents, "nodes", "Station", limit);
  recordRecent(recents, "nodes", "station", limit);
  assert.deepEqual(recents.nodes, ["station", "Station"]);
  for (let index = 0; index < 12; index++) {
    recordRecent(recents, "blocks", `block-${index}`, limit);
  }

  assert.equal(recents.blocks.length, limit);
  assert.equal(recents.blocks[0], "block-11");
});

test("restoring recents accepts only bounded own lists and preserves exact whitespace identities", () => {
  const restored = restoreRecents({ nodes: ["a", "a", null, " A ", "n1", "n2"], blocks: "bad" }, 2);
  assert.deepEqual(restored.nodes, ["a", " A "]);
  assert.deepEqual(restored.blocks, []);
  assert.deepEqual(restoreRecents(Object.create({ nodes: ["inherited"] }), 2), { nodes: [], blocks: [] });
});
