import assert from "node:assert/strict";
import test from "node:test";

import {
  buildReorderedPanelKeys,
  hasPanelDragStarted,
  remapDockSpansToPanelOrder,
  resolveDockThicknessResize,
  resolvePanelDockLayout,
  resolvePanelDockTarget,
  resolvePanelReorderTarget,
  resolveSharedDockResize
} from "../dist/workbench/layout/panel-docking.js";
import {
  getDockSpanDimension,
  getDockThicknessDimension,
  isDockSide,
  isDockSpanResizeEdge,
  isVerticalDock
} from "../dist/workbench/layout/types.js";

test("dock helpers define the shared side and orientation rules", () => {
  assert.equal(isDockSide("left"), true);
  assert.equal(isDockSide("center"), false);
  assert.equal(isVerticalDock("right"), true);
  assert.equal(isVerticalDock("bottom"), false);
  assert.equal(getDockSpanDimension("left"), "height");
  assert.equal(getDockSpanDimension("top"), "width");
  assert.equal(getDockThicknessDimension("right"), "width");
  assert.equal(getDockThicknessDimension("bottom"), "height");
  assert.equal(isDockSpanResizeEdge("left", "bottom"), true);
  assert.equal(isDockSpanResizeEdge("top", "bottom"), false);
});

test("hasPanelDragStarted ignores clicks and accepts deliberate movement", () => {
  assert.equal(hasPanelDragStarted({ x: 100, y: 100 }, { x: 103, y: 102 }), false);
  assert.equal(hasPanelDragStarted({ x: 100, y: 100 }, { x: 104, y: 103 }), true);
});

test("resolvePanelDockTarget selects only the guide under the pointer", () => {
  const targets = [
    { dockTo: "left"         , rect: { left: 20, top: 80, width: 40, height: 40 } },
    { dockTo: "right"         , rect: { left: 140, top: 80, width: 40, height: 40 } }
  ];

  assert.equal(resolvePanelDockTarget({ x: 45, y: 100 }, targets), "left");
  assert.equal(resolvePanelDockTarget({ x: 100, y: 100 }, targets), null);
});

test("resolvePanelReorderTarget uses vertical panel halves for left and right docks", () => {
  const panels = [
    { panelKey: "flow"         , dockTo: "left"         , rect: { left: 0, top: 40, width: 280, height: 300 } },
    { panelKey: "library"         , dockTo: "left"         , rect: { left: 0, top: 340, width: 280, height: 360 } }
  ];

  assert.deepEqual(resolvePanelReorderTarget({ x: 100, y: 400 }, panels, "flow"), {
    kind: "panel",
    panelKey: "library",
    dockTo: "left",
    placement: "before"
  });
  assert.deepEqual(resolvePanelReorderTarget({ x: 100, y: 650 }, panels, "flow"), {
    kind: "panel",
    panelKey: "library",
    dockTo: "left",
    placement: "after"
  });
});

test("resolvePanelReorderTarget uses horizontal panel halves for top and bottom docks", () => {
  const panels = [
    { panelKey: "flow"         , dockTo: "bottom"         , rect: { left: 200, top: 500, width: 400, height: 200 } }
  ];

  assert.equal(resolvePanelReorderTarget({ x: 250, y: 600 }, panels, "flow"), null);
  assert.deepEqual(resolvePanelReorderTarget({ x: 250, y: 600 }, panels, "library"), {
    kind: "panel",
    panelKey: "flow",
    dockTo: "bottom",
    placement: "before"
  });
  assert.deepEqual(resolvePanelReorderTarget({ x: 550, y: 600 }, panels, "library"), {
    kind: "panel",
    panelKey: "flow",
    dockTo: "bottom",
    placement: "after"
  });
});

test("buildReorderedPanelKeys moves panels before and after dock siblings", () => {
  const order = ["flow", "library", "inspector", "dock"]         ;

  assert.deepEqual(
    buildReorderedPanelKeys([...order], "flow", "library", "after"),
    ["library", "flow", "inspector", "dock"]
  );
  assert.deepEqual(
    buildReorderedPanelKeys([...order], "dock", "library", "before"),
    ["flow", "dock", "library", "inspector"]
  );
});

test("remapDockSpansToPanelOrder keeps slot sizes fixed while panels move", () => {
  assert.deepEqual(
    remapDockSpansToPanelOrder(
      ["flow", "library", "inspector", "dock"],
      ["library", "inspector", "flow", "dock"],
      { flow: 180, library: 240, inspector: 280 }
    ),
    { library: 180, inspector: 240, flow: 280 }
  );
});

test("resolvePanelDockLayout fills dock strips and gives the remainder to the graph", () => {
  const layout = resolvePanelDockLayout(
    { width: 1200, height: 720 },
    42,
    [
      { panelKey: "flow", dockTo: "left", preferredSize: { width: 260, height: 220 } },
      { panelKey: "library", dockTo: "left", preferredSize: { width: 300, height: 300 } },
      { panelKey: "inspector", dockTo: "right", preferredSize: { width: 320, height: 500 } },
      { panelKey: "output", dockTo: "bottom", preferredSize: { width: 600, height: 180 } }
    ]
  );

  assert.deepEqual(layout.graphRect, {
    left: 300,
    top: 42,
    width: 580,
    height: 498
  });
  assert.deepEqual(layout.panels, [
    {
      panelKey: "flow",
      dockTo: "left",
      rect: { left: 0, top: 42, width: 300, height: 339 }
    },
    {
      panelKey: "library",
      dockTo: "left",
      rect: { left: 0, top: 381, width: 300, height: 339 }
    },
    {
      panelKey: "inspector",
      dockTo: "right",
      rect: { left: 880, top: 42, width: 320, height: 678 }
    },
    {
      panelKey: "output",
      dockTo: "bottom",
      rect: { left: 300, top: 540, width: 580, height: 180 }
    }
  ]);
});

test("resolvePanelDockLayout shares horizontal dock strips", () => {
  const layout = resolvePanelDockLayout(
    { width: 1000, height: 700 },
    38,
    [
      { panelKey: "first", dockTo: "top", preferredSize: { width: 300, height: 140 } },
      { panelKey: "second", dockTo: "top", preferredSize: { width: 400, height: 120 } }
    ]
  );

  assert.deepEqual(layout.graphRect, {
    left: 0,
    top: 178,
    width: 1000,
    height: 522
  });
  assert.deepEqual(layout.panels.map(panel => panel.rect), [
    { left: 0, top: 38, width: 500, height: 140 },
    { left: 500, top: 38, width: 500, height: 140 }
  ]);
});

test("resolveSharedDockResize moves a vertical boundary while preserving the strip span", () => {
  const resize = resolveSharedDockResize(
    [
      { panelKey: "upper", dockTo: "left", rect: { left: 0, top: 40, width: 300, height: 300 } },
      { panelKey: "lower", dockTo: "left", rect: { left: 0, top: 340, width: 300, height: 400 } }
    ],
    "lower",
    "top",
    0,
    -40,
    () => ({ minimum: 120, maximum: null })
  );

  assert.deepEqual(resize, {
    dimension: "height",
    resizedPanel: { panelKey: "lower", size: 440 },
    adjacentPanel: { panelKey: "upper", size: 260 }
  });
});

test("resolveSharedDockResize enforces both adjacent panel limits", () => {
  const resize = resolveSharedDockResize(
    [
      { panelKey: "upper", dockTo: "right", rect: { left: 900, top: 40, width: 300, height: 300 } },
      { panelKey: "lower", dockTo: "right", rect: { left: 900, top: 340, width: 300, height: 400 } }
    ],
    "lower",
    "top",
    0,
    -300,
    panelKey => panelKey === "upper"
      ? { minimum: 220, maximum: 420 }
      : { minimum: 170, maximum: null }
  );

  assert.deepEqual(resize, {
    dimension: "height",
    resizedPanel: { panelKey: "lower", size: 480 },
    adjacentPanel: { panelKey: "upper", size: 220 }
  });
});

test("resolveSharedDockResize supports horizontal dock-strip boundaries", () => {
  const resize = resolveSharedDockResize(
    [
      { panelKey: "left", dockTo: "bottom", rect: { left: 0, top: 500, width: 450, height: 200 } },
      { panelKey: "right", dockTo: "bottom", rect: { left: 450, top: 500, width: 550, height: 200 } }
    ],
    "left",
    "right",
    60,
    0,
    () => ({ minimum: 200, maximum: null })
  );

  assert.deepEqual(resize, {
    dimension: "width",
    resizedPanel: { panelKey: "left", size: 510 },
    adjacentPanel: { panelKey: "right", size: 490 }
  });
});

test("resolveDockThicknessResize resizes every panel in a bottom row", () => {
  const resize = resolveDockThicknessResize(
    [
      { panelKey: "left", dockTo: "bottom", rect: { left: 0, top: 500, width: 450, height: 200 } },
      { panelKey: "right", dockTo: "bottom", rect: { left: 450, top: 500, width: 550, height: 200 } }
    ],
    "bottom",
    150,
    panelKey => panelKey === "left"
      ? { minimum: 120, maximum: 300 }
      : { minimum: 140, maximum: 280 }
  );

  assert.deepEqual(resize, {
    dimension: "height",
    panelKeys: ["left", "right"],
    size: 150
  });
});

test("resolveDockThicknessResize applies the strictest shared strip limit", () => {
  const resize = resolveDockThicknessResize(
    [
      { panelKey: "upper", dockTo: "left", rect: { left: 0, top: 40, width: 300, height: 300 } },
      { panelKey: "lower", dockTo: "left", rect: { left: 0, top: 340, width: 300, height: 400 } }
    ],
    "left",
    220,
    panelKey => panelKey === "upper"
      ? { minimum: 220, maximum: 420 }
      : { minimum: 280, maximum: null }
  );

  assert.deepEqual(resize, {
    dimension: "width",
    panelKeys: ["upper", "lower"],
    size: 280
  });
});

test("resolvePanelDockLayout preserves stabilized spans for more than two same-side panels", () => {
  const layout = resolvePanelDockLayout(
    { width: 1200, height: 740 },
    40,
    [
      { panelKey: "upper", dockTo: "left", preferredSize: { width: 300, height: 500 }, dockSpan: 240 },
      { panelKey: "middle", dockTo: "left", preferredSize: { width: 300, height: 120 }, dockSpan: 180 },
      { panelKey: "lower", dockTo: "left", preferredSize: { width: 300, height: 360 }, dockSpan: 280 }
    ]
  );

  assert.deepEqual(layout.panels.map(panel => panel.rect.height), [240, 180, 280]);
});

test("resolvePanelDockLayout initializes three same-side panels with equal slots", () => {
  const layout = resolvePanelDockLayout(
    { width: 1200, height: 740 },
    40,
    [
      { panelKey: "upper", dockTo: "right", preferredSize: { width: 300, height: 500 } },
      { panelKey: "middle", dockTo: "right", preferredSize: { width: 300, height: 120 } },
      { panelKey: "lower", dockTo: "right", preferredSize: { width: 300, height: 360 } }
    ]
  );

  assert.deepEqual(layout.panels.map(panel => panel.rect.height), [233, 234, 233]);
});

test("resolvePanelDockLayout keeps three positional slot spans after reordering", () => {
  const layout = resolvePanelDockLayout(
    { width: 1200, height: 740 },
    40,
    [
      { panelKey: "middle", dockTo: "left", preferredSize: { width: 300, height: 120 }, dockSpan: 140 },
      { panelKey: "lower", dockTo: "left", preferredSize: { width: 300, height: 360 }, dockSpan: 220 },
      { panelKey: "upper", dockTo: "left", preferredSize: { width: 300, height: 500 }, dockSpan: 340 }
    ]
  );

  assert.deepEqual(layout.panels.map(panel => ({
    panelKey: panel.panelKey,
    top: panel.rect.top,
    height: panel.rect.height
  })), [
    { panelKey: "middle", top: 40, height: 140 },
    { panelKey: "lower", top: 180, height: 220 },
    { panelKey: "upper", top: 400, height: 340 }
  ]);
});

test("resolvePanelDockLayout preserves a minimum graph viewport", () => {
  const layout = resolvePanelDockLayout(
    { width: 900, height: 600 },
    40,
    [
      { panelKey: "left", dockTo: "left", preferredSize: { width: 500, height: 300 } },
      { panelKey: "right", dockTo: "right", preferredSize: { width: 500, height: 300 } },
      { panelKey: "top", dockTo: "top", preferredSize: { width: 300, height: 300 } },
      { panelKey: "bottom", dockTo: "bottom", preferredSize: { width: 300, height: 300 } }
    ]
  );

  assert.deepEqual(layout.graphRect, {
    left: 330,
    top: 230,
    width: 240,
    height: 180
  });
});

test("arbitrary reserved panel identities remap only their own saved spans", () => {
  const spans = JSON.parse('{"__proto__":180,"constructor":240}');
  const remapped = remapDockSpansToPanelOrder(
    ["__proto__", "constructor"], ["constructor", "__proto__"], spans
  );
  assert.equal(Object.hasOwn(remapped, "__proto__"), true);
  assert.equal(remapped.constructor, 180);
  assert.equal(remapped.__proto__, 240);
  const inherited = Object.create({ missing: 300 });
  inherited.present = 200;
  assert.deepEqual(remapDockSpansToPanelOrder(
    ["missing", "present"], ["present", "missing"], inherited
  ), { present: 200 });
});

test("nonfinite layout measurements reject and unusable saved spans fall back to equal slots", () => {
  assert.throws(() => resolvePanelDockLayout({ width: Infinity, height: 700 }, 40, []), TypeError);
  assert.throws(() => resolvePanelDockLayout({ width: 1000, height: 700 }, NaN, []), TypeError);
  const panels = [
    { panelKey: "first", dockTo: "left", preferredSize: { width: 240, height: 200 }, dockSpan: Infinity },
    { panelKey: "second", dockTo: "left", preferredSize: { width: 240, height: 200 }, dockSpan: 200 }
  ];
  const layout = resolvePanelDockLayout({ width: 1000, height: 700 }, 40, panels);
  assert.deepEqual(layout.panels.map(panel => panel.rect.height), [330, 330]);
  assert.equal(layout.graphRect.width + layout.panels[0].rect.width, 1000);
});

test("large finite saved spans produce contiguous finite slots even when their sum overflows", () => {
  for (const spans of [[1e307, 1e307], [Number.MAX_VALUE, Number.MAX_VALUE]]) {
    const layout = resolvePanelDockLayout({ width: 1100, height: 700 }, 40, spans.map((dockSpan, index) => ({
      panelKey: `panel-${index}`, dockTo: "left", preferredSize: { width: 240, height: 200 }, dockSpan
    })));
    const [first, second] = layout.panels.map(panel => panel.rect);
    for (const rect of [layout.graphRect, first, second]) {
      assert.equal(Object.values(rect).every(Number.isFinite), true);
      assert.equal(rect.width >= 0 && rect.height >= 0, true);
    }
    assert.equal(first.top, 40);
    assert.equal(first.top + first.height, second.top);
    assert.equal(second.top + second.height, 700);
    assert.equal(first.height + second.height, 660);
    assert.deepEqual([first.height, second.height], [330, 330]);
  }
});

test("opposing huge finite saved dimensions preserve proportional strips around the minimum graph area", () => {
  const layout = resolvePanelDockLayout({ width: 1100, height: 700 }, 40, [
    { panelKey: "left", dockTo: "left", preferredSize: { width: 1e308, height: 300 } },
    { panelKey: "right", dockTo: "right", preferredSize: { width: 1e308, height: 300 } },
    { panelKey: "top", dockTo: "top", preferredSize: { width: 300, height: 1e308 } },
    { panelKey: "bottom", dockTo: "bottom", preferredSize: { width: 300, height: 1e308 } }
  ]);
  assert.deepEqual(layout.graphRect, { left: 430, top: 280, width: 240, height: 180 });
  assert.deepEqual(layout.panels.map(panel => [panel.panelKey, panel.rect.width, panel.rect.height]), [
    ["left", 430, 660], ["right", 430, 660], ["top", 240, 240], ["bottom", 240, 240]
  ]);
  for (const rect of [layout.graphRect, ...layout.panels.map(panel => panel.rect)]) {
    assert.equal(Object.values(rect).every(Number.isFinite), true);
    assert.equal(rect.width > 0 && rect.height > 0, true);
  }
  const asymmetric = resolvePanelDockLayout({ width: 1100, height: 700 }, 40, [
    { panelKey: "larger", dockTo: "left", preferredSize: { width: 1.6e308, height: 300 } },
    { panelKey: "smaller", dockTo: "right", preferredSize: { width: 8e307, height: 300 } }
  ]);
  assert.deepEqual(asymmetric.panels.map(panel => panel.rect.width), [573, 287]);
  assert.equal(asymmetric.graphRect.width, 240);
});
