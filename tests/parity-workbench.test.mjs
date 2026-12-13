import assert from "node:assert/strict";
import test from "node:test";
import { createWorkbenchPreferences, restoreWorkbenchPreferences } from "../dist/workbench/preferences.js";
import { initialUi, restoreUi } from "../dist/workbench/storage.js";
import { restoreViewport, saveViewport } from "../dist/workbench/viewport-storage.js";
import {
  verifyParityWorkbenchBrowser,
  verifyViewportPersistenceBrowser,
  verifyConfiguredViewportPersistenceBrowser,
} from "./helpers/parity-workbench-browser.mjs";

test("timeline preferences retain positive integer row counts and reject inherited values", () => {
  assert.equal(createWorkbenchPreferences().executionTimelineRows, 5);
  for (const count of [1, 3, 4, 5, 8, 12, 50]) {
    assert.equal(restoreWorkbenchPreferences({ executionTimelineRows: count }).executionTimelineRows, count);
  }
  for (const value of [0, -1, 4.5, "8", NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(restoreWorkbenchPreferences({ executionTimelineRows: value }).executionTimelineRows, 5);
  }
  assert.equal(restoreWorkbenchPreferences(Object.create({ executionTimelineRows: 8 })).executionTimelineRows, 5);
});

test("legacy initial UI is detached and persisted valid preferences take precedence", () => {
  const panels = [{ id: "document", kind: "builtin", title: "Header", role: "document", tabGroup: { id: "flow", title: "Flow" }, visible: false }];
  const state = initialUi(panels);
  const initial = { panels: { document: { visible: true, layout: { left: 44, width: 325 } } }, preferences: { executionTimelineRows: 8 }, activeTabs: { flow: "document" }, toolbarCollapsed: true };
  restoreUi(state, { initialUi: initial, storageKey: "parity", storage: { getItem: () => JSON.stringify({ preferences: { executionTimelineRows: 12 }, panels: { missing: { visible: true } } }) } });
  assert.equal(state.panels.get("document").visible, true);
  assert.equal(state.panels.get("document").layout.left, 44);
  assert.equal(state.preferences.executionTimelineRows, 12);
  assert.equal(state.activeTabs.flow, "document");
  assert.equal(state.toolbarCollapsed, true);
  assert.equal(state.panels.has("missing"), false);
  initial.panels.document.layout.left = 1000;
  assert.equal(state.panels.get("document").layout.left, 44);
});

test("compact overlay workbench preserves grouped panels, host styling and authored edits", verifyParityWorkbenchBrowser);

test("viewport storage is bounded, detached, instance-scoped and document-scoped", () => {
  const entries = new Map();
  const options = { storageKey: "one", storage: { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) } };
  const viewport = { x: 22, y: -36, scale: 1.25 };
  saveViewport(options, "original", viewport); viewport.x = 900;
  assert.deepEqual(restoreViewport(options, "original"), { x: 22, y: -36, scale: 1.25 });
  assert.equal(restoreViewport(options, "other"), null);
  assert.equal(restoreViewport({ ...options, storageKey: "two" }, "original"), null);
  assert.equal(restoreViewport({ storage: options.storage }, "original"), null);
  saveViewport(options, "other", { x: 10, y: 20, scale: 1 });
  assert.equal(entries.size, 1); assert.equal(restoreViewport(options, "original"), null);
  entries.set("flowgraph.viewport.v1:one", "{broken");
  assert.equal(restoreViewport(options, "other"), null);
  assert.equal(entries.get("flowgraph.viewport.v1:one"), "{broken");
  for (const raw of [null, {}, { documentId: "other", viewport: { x: 0, y: 0, scale: 0 } }]) {
    entries.set("flowgraph.viewport.v1:one", JSON.stringify(raw));
    assert.equal(restoreViewport(options, "other"), null);
  }
  const unavailable = { storageKey: "one", storage: { getItem() { throw Error("disabled"); }, setItem() { throw Error("full"); } } };
  assert.equal(restoreViewport(unavailable, "other"), null);
  assert.doesNotThrow(() => saveViewport(unavailable, "other", { x: 0, y: 0, scale: 1 }));
});

test("viewport storage preserves positive fitted scales for the measured view to constrain", () => {
  const entries = new Map();
  const options = {
    storageKey: "fitted",
    storage: { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) },
  };
  for (const scale of [0.02, 4]) {
    const viewport = { x: 22, y: -36, scale };
    saveViewport(options, "graph", viewport);
    assert.deepEqual(restoreViewport(options, "graph"), viewport);
  }
});

test(
  "configured navigation survives fitted reload and keeps host configuration detached",
  verifyConfiguredViewportPersistenceBrowser,
);

test("navigation survives reload and stays isolated from other documents and authored history", verifyViewportPersistenceBrowser);
