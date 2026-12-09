import assert from "node:assert/strict";
import test from "node:test";
import { reduceGesture } from "../dist/workbench/graph/interactions/gesture-machine.js";
import { NavigationHistory } from "../dist/workbench/graph/interactions/navigation-history.js";
import { SelectionController } from "../dist/application/graph/selection.js";
import { feedbackFor, indexFeedback } from "../dist/workbench/graph/presentation.js";

const node = id => ({ kind: "node", id });

test("gesture reducer ignores foreign pointers, latches movement and cancels stale document previews", () => {
  const idle = null;
  const initial = { kind: "pan", pointerId: 7, start: { x: 10, y: 20 }, current: { x: 10, y: 20 }, moved: false, changeId: "4" };
  assert.equal(reduceGesture(idle, { type: "cancel" }), null);
  assert.equal(reduceGesture(initial, { type: "move", pointerId: 8, point: { x: 100, y: 100 }, changeId: "4" }), initial);
  const tiny = reduceGesture(initial, { type: "move", pointerId: 7, point: { x: 14, y: 24 }, changeId: "4" });
  assert.equal(tiny.moved, false);
  const moved = reduceGesture(tiny, { type: "move", pointerId: 7, point: { x: 15, y: 20 }, changeId: "4" });
  assert.equal(moved.moved, true);
  assert.equal(reduceGesture(moved, { type: "move", pointerId: 7, point: initial.start, changeId: "4" }).moved, true);
  assert.equal(reduceGesture(moved, { type: "move", pointerId: 7, point: initial.start, changeId: "5" }), null);
  assert.equal(reduceGesture(moved, { type: "cancel", pointerId: 7 }), null);
  assert.deepEqual(initial.current, { x: 10, y: 20 });
});

test("selection controller retains deliberate independent marks until an external selection changes", () => {
  const controller = new SelectionController();
  const document = { nodes: [{ id: "a" }, { id: "b" }] };
  const first = { targets: [node("a"), node("b")], primary: node("b") };
  controller.synchronize(first, document);
  controller.marks.delete("b"); controller.acceptLocal(first);
  controller.synchronize(structuredClone(first), document);
  assert.deepEqual([...controller.marks], ["a"]);
  const external = { targets: [node("b")], primary: node("b") };
  controller.synchronize(external, document);
  assert.deepEqual([...controller.marks], ["b"]);
  controller.synchronize(external, { nodes: [] });
  assert.deepEqual([...controller.marks], []);
});

test("selection transitions retain drag groups and keep marks independent of the primary", () => {
  const controller = new SelectionController();
  let selection = controller.click({ targets: [] }, "a", false);
  selection = controller.click(selection, "b", true);
  assert.deepEqual([...controller.marks], ["a", "b"]);
  selection = controller.click(selection, "a", false, true);
  assert.deepEqual([...controller.marks], ["a", "b"]);
  selection = controller.toggle(selection);
  assert.deepEqual([...controller.marks], ["b"]);
  assert.deepEqual(selection.primary, node("a"));
  const cleared = controller.clear(selection);
  assert.deepEqual(cleared, { targets: [node("a")], primary: node("a") });
  assert.deepEqual([...controller.marks], []);
  controller.acceptLocal(cleared);
  controller.synchronize({ targets: [node("b")], primary: node("b") }, { nodes: [{ id: "a" }, { id: "b" }] });
  assert.deepEqual([...controller.marks], ["b"]);
});

test("navigation history bounds entries, detaches viewport/marks, and retires a forward branch", () => {
  const history = new NavigationHistory(2);
  const value = x => ({ viewport: { x, y: 0, scale: 1 }, selection: { targets: [] }, marks: ["a"] });
  const first = value(1); history.record(first); first.viewport.x = 99; first.marks.push("b");
  assert.equal(history.back[0].viewport.x, 1);
  assert.deepEqual(history.back[0].marks, ["a"]);
  history.record(value(2)); history.record(value(3));
  assert.deepEqual(history.back.map(item => item.viewport.x), [2, 3]);
  assert.equal(history.navigate(history.back, history.forward, value(4)).viewport.x, 3);
  assert.equal(history.forward.length, 1);
  history.record(value(5)); assert.equal(history.forward.length, 0);
});

test("feedback index agrees with per-target projection and separates exact opaque IDs", () => {
  const annotations = [{ target: node("a:b"), label: "Running", tone: "info" }, { target: { kind: "block", id: "a:b" }, label: "Done", tone: "success" }];
  const diagnostics = [{ target: node("a:b"), severity: "warning", code: "check", message: "Check" }, { severity: "error", code: "global", message: "Global" }, { target: node("a:b"), severity: "info", code: "empty", message: "" }];
  const index = indexFeedback(annotations, diagnostics);
  for (const target of [node("a:b"), node("missing"), { kind: "block", id: "a:b" }, { kind: "document" }]) {
    assert.deepEqual(feedbackFor(target, annotations, diagnostics, index), feedbackFor(target, annotations, diagnostics));
  }
});
