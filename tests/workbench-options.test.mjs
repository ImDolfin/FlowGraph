import assert from "node:assert/strict";
import test from "node:test";
import {
  createWorkbenchPreferences,
  resolvePreferencePresets,
  restoreWorkbenchPreferences,
} from "../dist/workbench/preferences.js";
import { createKeyboardShortcutHandler, isTextEditingTarget } from "../dist/workbench/keyboard-shortcuts.js";

test("preference defaults are detached and restoration accepts valid values outside the default menus", () => {
  const first = createWorkbenchPreferences();
  const defaults = createWorkbenchPreferences();
  first.reduceMotion = true;
  assert.deepEqual(defaults, {
    snapNodesToGrid: false,
    graphGridSize: 28,
    connectionStyle: "curved",
    reduceMotion: false,
    listVisibleRows: 5,
    executionTimelineRows: 5,
  });
  for (const graphGridSize of [20, 0.5, Number.MAX_VALUE]) {
    assert.deepEqual(restoreWorkbenchPreferences({ graphGridSize, listVisibleRows: 6, snapNodesToGrid: true }), {
      ...defaults,
      graphGridSize,
      listVisibleRows: 6,
      executionTimelineRows: 6,
      snapNodesToGrid: true,
    });
  }
  const largest = Number.MAX_SAFE_INTEGER;
  assert.equal(restoreWorkbenchPreferences({ listVisibleRows: largest }).listVisibleRows, largest);
});

test("preference restoration ignores invalid and inherited values", () => {
  const fallback = restoreWorkbenchPreferences({ graphGridSize: 20, listVisibleRows: 6 });
  for (const input of [
    null,
    [],
    "invalid",
    { snapNodesToGrid: "true", reduceMotion: 1 },
    Object.create({ graphGridSize: 40, listVisibleRows: 8, executionTimelineRows: 12, reduceMotion: true }),
  ]) {
    assert.deepEqual(restoreWorkbenchPreferences(input, fallback), fallback);
  }
  for (const invalid of [0, -1, "8", null, NaN, Infinity, -Infinity]) {
    assert.deepEqual(restoreWorkbenchPreferences({ graphGridSize: invalid, listVisibleRows: invalid }, fallback), fallback);
  }
  for (const invalid of [0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(restoreWorkbenchPreferences({ executionTimelineRows: invalid }, fallback), fallback);
  }
});

test("menu presets preserve order, accept empty lists and own their copies", () => {
  assert.deepEqual(resolvePreferencePresets(undefined), {
    graphGridSizes: [16, 24, 28, 32, 40],
    listVisibleRows: [3, 5, 8, 12],
  });
  const graphGridSizes = [24, 0.5, 24, 20];
  const listVisibleRows = [6, 3, 6, Number.MAX_SAFE_INTEGER];
  const presets = resolvePreferencePresets({ graphGridSizes, listVisibleRows });
  graphGridSizes.reverse();
  listVisibleRows.push(8);
  assert.deepEqual(presets, { graphGridSizes: [24, 0.5, 20], listVisibleRows: [6, 3, Number.MAX_SAFE_INTEGER] });
  assert.ok([presets, presets.graphGridSizes, presets.listVisibleRows].every(Object.isFrozen));
  assert.deepEqual(resolvePreferencePresets({ graphGridSizes: [] }), {
    graphGridSizes: [],
    listVisibleRows: [3, 5, 8, 12],
  });
  assert.deepEqual(resolvePreferencePresets({ listVisibleRows: [] }), {
    graphGridSizes: [16, 24, 28, 32, 40],
    listVisibleRows: [],
  });
});

test("menu presets reject invalid configuration, lists and values", () => {
  for (const presets of [null, [], 3, "invalid", false]) {
    assert.throws(() => resolvePreferencePresets(presets), { name: "RangeError", message: /preferencePresets/ });
  }

  const gridError = { name: "RangeError", message: /graphGridSizes/ };
  const rowsError = { name: "RangeError", message: /listVisibleRows/ };
  for (const value of [0, -1, "8", NaN, Infinity, undefined]) {
    assert.throws(() => resolvePreferencePresets({ graphGridSizes: [value] }), gridError);
    assert.throws(() => resolvePreferencePresets({ listVisibleRows: [value] }), rowsError);
  }
  for (const listVisibleRows of [null, "8", [0.5], [Number.MAX_SAFE_INTEGER + 1]]) {
    assert.throws(() => resolvePreferencePresets({ listVisibleRows }), rowsError);
  }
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
  assert.equal(restoreWorkbenchPreferences({ listVisibleRows: 6, executionTimelineRows: 3 }).listVisibleRows, 6);
  assert.equal(restoreWorkbenchPreferences({ listVisibleRows: 6 }).executionTimelineRows, 6);
  assert.equal(restoreWorkbenchPreferences({ executionTimelineRows: 9 }).listVisibleRows, 9);
  assert.equal(restoreWorkbenchPreferences({ listVisibleRows: 0, executionTimelineRows: 8 }).listVisibleRows, 5);
  const inherited = Object.assign(Object.create({ listVisibleRows: 12 }), { executionTimelineRows: 7 });
  assert.equal(restoreWorkbenchPreferences(inherited).listVisibleRows, 7);
});
