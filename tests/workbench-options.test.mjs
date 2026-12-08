import assert from "node:assert/strict";
import test from "node:test";
import { createWorkbenchPreferences, restoreWorkbenchPreferences } from "../dist/workbench/preferences.js";
import { createKeyboardShortcutHandler, isTextEditingTarget } from "../dist/workbench/keyboard-shortcuts.js";

test("preference defaults are detached and restoration retains only supported own values", () => {
  const first = createWorkbenchPreferences();
  first.reduceMotion = true;
  assert.deepEqual(createWorkbenchPreferences(), { snapNodesToGrid: false, graphGridSize: 28, connectionStyle: "curved", reduceMotion: false, listVisibleRows: 5, executionTimelineRows: 5 });
  assert.deepEqual(restoreWorkbenchPreferences({ snapNodesToGrid: true, graphGridSize: 40, reduceMotion: true }), {
    snapNodesToGrid: true, graphGridSize: 40, connectionStyle: "curved", reduceMotion: true, listVisibleRows: 5, executionTimelineRows: 5
  });
  for (const input of [null, [], "invalid", { graphGridSize: 17, snapNodesToGrid: "true", reduceMotion: 1 }, Object.create({ reduceMotion: true })]) {
    assert.deepEqual(restoreWorkbenchPreferences(input), createWorkbenchPreferences());
  }
  const fallback = { snapNodesToGrid: true, graphGridSize: 32, connectionStyle: "orthogonal", reduceMotion: true, listVisibleRows: 8, executionTimelineRows: 8 };
  assert.deepEqual(restoreWorkbenchPreferences({ graphGridSize: NaN }, fallback), fallback);
  for (const rows of [3, 5, 8, 12]) assert.equal(restoreWorkbenchPreferences({ executionTimelineRows: rows }).executionTimelineRows, rows);
  for (const rows of [4, 0, "8", NaN]) assert.equal(restoreWorkbenchPreferences({ executionTimelineRows: rows }, fallback).executionTimelineRows, 8);
});

test("connection styles restore independently and reject unsupported or inherited values", () => {
  const orthogonal = restoreWorkbenchPreferences({ connectionStyle: "orthogonal" });
  assert.equal(orthogonal.connectionStyle, "orthogonal");
  assert.equal(restoreWorkbenchPreferences({ connectionStyle: "curved" }, orthogonal).connectionStyle, "curved");
  for (const input of [{ connectionStyle: "diagonal" }, { connectionStyle: null }, Object.create({ connectionStyle: "curved" })]) {
    assert.equal(restoreWorkbenchPreferences(input, orthogonal).connectionStyle, "orthogonal");
  }
  const legacy = { snapNodesToGrid: false, graphGridSize: 28, reduceMotion: false, listVisibleRows: 5, executionTimelineRows: 5 };
  assert.equal(restoreWorkbenchPreferences({}, legacy).connectionStyle, "curved");
});

test("text editing detection works across realms and recognizes contenteditable descendants", () => {
  for (const tagName of ["input", "TEXTAREA", "select"]) assert.equal(isTextEditingTarget({ tagName }), true);
  assert.equal(isTextEditingTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTextEditingTarget({ tagName: "DIV" }), false);
  assert.equal(isTextEditingTarget(null), false);
});

test("shortcuts match exact modifier combinations and suppress text input via composed paths", () => {
  const calls = [];
  const handler = createKeyboardShortcutHandler([{ key: "z", ctrlOrMeta: true, execute: () => calls.push("undo") }]);
  const base = {
    key: "Z", code: "KeyZ", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false,
    target: { tagName: "DIV" }, preventDefault: () => calls.push("prevent")
  };
  assert.equal(handler({ ...base, composedPath: () => [{ tagName: "INPUT" }] }), false);
  assert.equal(handler({ ...base, shiftKey: true }), false);
  assert.equal(handler({ ...base, altKey: true }), false);
  assert.equal(handler(base), true);
  assert.equal(handler({ ...base, ctrlKey: false, metaKey: true }), true);
  assert.deepEqual(calls, ["prevent", "undo", "prevent", "undo"]);
});

test("generic list rows migrate timeline preferences and take precedence over the alias", () => {
  assert.equal(restoreWorkbenchPreferences({ listVisibleRows: 12, executionTimelineRows: 3 }).listVisibleRows, 12);
  assert.equal(restoreWorkbenchPreferences({ listVisibleRows: 12 }).executionTimelineRows, 12);
  assert.equal(restoreWorkbenchPreferences({ executionTimelineRows: 8 }).listVisibleRows, 8);
  assert.equal(restoreWorkbenchPreferences({ listVisibleRows: 9, executionTimelineRows: 8 }).listVisibleRows, 5);
});
