import assert from "node:assert/strict";
import test from "node:test";
import { worldPoint, intersects } from "../dist/workbench/graph/geometry.js";
import { dragDelta, zoomAt, fitBounds } from "../dist/workbench/graph/interactions/geometry.js";
import { nodeSelection, selectedNodeIds } from "../dist/workbench/graph/interactions/selection.js";
import { definitionGroups, menuPosition, recentDefinitions, recordRecent, restoreRecents, RECENT_TYPE_LIMIT } from "../dist/workbench/graph/interactions/menus.js";

const node = id => ({ kind: "node", id });

test("canvas coordinates account for pan and zoom without changing the viewport", () => {
  const viewport = { x: 100, y: -40, scale: 2 };
  assert.deepEqual(worldPoint({ x: 160, y: 20 }, viewport), { x: 30, y: 30 });
  assert.deepEqual(viewport, { x: 100, y: -40, scale: 2 });
});

test("cursor zoom preserves the world point under the cursor", () => {
  const viewport = { x: 120, y: 55, scale: 1 };
  const cursor = { x: 480, y: 260 };
  const next = zoomAt(viewport, cursor, -1);
  assert.equal(next.scale, 1.08);
  assert.deepEqual(worldPoint(cursor, next), worldPoint(cursor, viewport));
});

test("zoom clamps to the supported range", () => {
  assert.equal(zoomAt({ x: 0, y: 0, scale: 1.8 }, { x: 0, y: 0 }, -100).scale, 1.8);
  assert.equal(zoomAt({ x: 0, y: 0, scale: .45 }, { x: 0, y: 0 }, 100).scale, .45);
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

test("fit computes a bounded zoom centered on rendered world bounds", () => {
  const bounds = { left: 100, top: 80, width: 600, height: 300 };
  const viewport = fitBounds(bounds, 1000, 700, 20);
  assert.ok(viewport.scale >= .45 && viewport.scale <= 1.8);
  assert.equal((bounds.left + bounds.width / 2) * viewport.scale + viewport.x, 500);
  assert.equal((bounds.top + bounds.height / 2) * viewport.scale + viewport.y, 350);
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
  const recents = restoreRecents(null);
  recordRecent(recents, "nodes", "station"); recordRecent(recents, "nodes", "Station"); recordRecent(recents, "nodes", "station");
  assert.deepEqual(recents.nodes, ["station", "Station"]);
  for (let index = 0; index < 12; index++) recordRecent(recents, "blocks", `block-${index}`);
  assert.equal(recents.blocks.length, RECENT_TYPE_LIMIT);
  assert.equal(recents.blocks[0], "block-11");
});

test("restoring recents accepts only bounded own lists and preserves exact whitespace identities", () => {
  const restored = restoreRecents({ nodes: ["a", "a", null, " A ", ...Array.from({ length: 12 }, (_, i) => `n${i}`)], blocks: "bad" });
  assert.equal(restored.nodes.length, RECENT_TYPE_LIMIT);
  assert.deepEqual(restored.nodes.slice(0, 2), ["a", " A "]);
  assert.deepEqual(restored.blocks, []);
  assert.deepEqual(restoreRecents(Object.create({ nodes: ["inherited"] })), { nodes: [], blocks: [] });
});
