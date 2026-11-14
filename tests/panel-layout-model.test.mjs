import assert from "node:assert/strict";
import test from "node:test";

import {
  getDockedPanelNormalizeOptions,
  normalizeDockedPanelPosition
} from "../dist/workbench/layout/panel-layout-model.js";


test("getDockedPanelNormalizeOptions returns anchors only for the active docked resize", () => {
  const resize                   = {
    isResizing: true,
    pointerId: 1,
    panelKey: "dock",
    edge: "bottom",
    startPointerX: 0,
    startPointerY: 0,
    startLeft: 120,
    startTop: 420,
    startWidth: 640,
    startHeight: 220
  };

  assert.deepEqual(getDockedPanelNormalizeOptions(resize, "dock", "bottom"), {
    anchorTop: 420,
    anchorBottom: 640,
    anchorLeft: 120,
    anchorRight: 760
  });
  assert.equal(getDockedPanelNormalizeOptions(resize, "library", "left"), null);
  assert.equal(getDockedPanelNormalizeOptions({ ...resize, isResizing: false }, "dock", "bottom"), null);
  assert.equal(getDockedPanelNormalizeOptions(resize, "dock", null), null);
});

test("normalizeDockedPanelPosition keeps bottom-docked panels anchored while height changes", () => {
  const position = normalizeDockedPanelPosition(
    { dockTo: "bottom", left: 120, top: 420 },
    { width: 640, height: 260 },
    { width: 1280, height: 720 },
    { anchorBottom: 640 }
  );

  assert.deepEqual(position, {
    left: 120,
    top: 380
  });
  assert.equal(position.top + 260, 640);
});

test("normalizeDockedPanelPosition keeps right-docked panels anchored while width changes", () => {
  const position = normalizeDockedPanelPosition(
    { dockTo: "right", left: 980, top: 48 },
    { width: 320, height: 500 },
    { width: 1440, height: 900 },
    { anchorRight: 1260 }
  );

  assert.deepEqual(position, {
    left: 940,
    top: 48
  });
  assert.equal(position.left + 320, 1260);
});

test("normalizeDockedPanelPosition clamps oversized docked layouts inside the viewport", () => {
  const position = normalizeDockedPanelPosition(
    { dockTo: "bottom", left: -80, top: 0 },
    { width: 900, height: 700 },
    { width: 800, height: 600 },
    { anchorBottom: 580 }
  );

  assert.deepEqual(position, {
    left: 16,
    top: 16
  });
});

test("normalizeDockedPanelPosition ignores floating layouts", () => {
  assert.equal(
    normalizeDockedPanelPosition(
      { dockTo: null, left: 12, top: 18 },
      { width: 240, height: 180 },
      { width: 800, height: 600 }
    ),
    null
  );
});
