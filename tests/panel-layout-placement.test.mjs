import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPanelResizeChanges,
  resolveShownPanelPlacement
} from "../dist/workbench/layout/panel-layout-placement.js";

test("buildPanelResizeChanges keeps a right-docked resize anchored on the right edge", () => {
  const changes = buildPanelResizeChanges(
    { dockTo: "right" },
    "left",
    40,
    0,
    {
      startLeft: 980,
      startTop: 48,
      startWidth: 320,
      startHeight: 500
    }
  );

  assert.deepEqual(changes, {
    width: 280
  });
});

test("buildPanelResizeChanges updates floating left-edge resizes with width and left changes", () => {
  const changes = buildPanelResizeChanges(
    { dockTo: null },
    "left",
    36,
    0,
    {
      startLeft: 220,
      startTop: 120,
      startWidth: 300,
      startHeight: 240
    }
  );

  assert.deepEqual(changes, {
    width: 264,
    left: 256
  });
});

test("resolveShownPanelPlacement finds a non-overlapping left dock offset", () => {
  const placement = resolveShownPanelPlacement(
    "left",
    { width: 280, height: 180 },
    { width: 1400, height: 900 },
    [
      { left: 16, top: 16, width: 280, height: 220 }
    ]
  );

  assert.deepEqual(placement, {
    left: 16,
    top: 244
  });
});

test("resolveShownPanelPlacement falls back to floating when the preferred dock band is full", () => {
  const placement = resolveShownPanelPlacement(
    "right",
    { width: 320, height: 220 },
    { width: 1200, height: 520 },
    [
      { left: 864, top: 16, width: 320, height: 220 },
      { left: 864, top: 244, width: 320, height: 220 }
    ]
  );

  assert.equal(placement.dockTo, null);
  assert.equal(placement.left < 864, true);
});

test("placement rejects nonfinite geometry before searching candidates", () => {
  assert.throws(() => resolveShownPanelPlacement(
    null, { width: 240, height: 180 }, { width: Infinity, height: 700 }, []
  ), TypeError);
  assert.throws(() => resolveShownPanelPlacement(
    "left", { width: 240, height: 180 }, { width: 1000, height: 700 },
    [{ left: 16, top: NaN, width: 240, height: 180 }]
  ), TypeError);
});
