import assert from "node:assert/strict";
import test from "node:test";
import { nodePosition, worldPoint, connectionCaptionPlacement, connectionCurve, connectionMidpoint, connectionPreviewEnd, intersects } from "../dist/workbench/graph/geometry.js";
import { blockSummary, connectionCaption, feedbackFor, fitGraphText, nodePresentation, presentationValue, selected } from "../dist/workbench/graph/presentation.js";
import { schema, document } from "./fixtures/consumer/workspace.mjs";

test("graph presentation uses normalized exact paths and schema-supplied color", () => {
  const definition = structuredClone(schema.nodes[0]);
  definition.appearance = { title: ["values", "Heading"], subtitle: ["values", "Text"], color: "#d0a13a" };
  const node = { ...document.nodes[0], label: "", values: { Heading: " Guided\n  step ", Text: " Hello\n graph " } };
  assert.deepEqual(nodePresentation(node, definition), { title: "Guided step", subtitle: "Hello graph", color: "#d0a13a", badges: [] });
  assert.equal(presentationValue(node, ["values", "heading"]), undefined);
  assert.equal(presentationValue({ values: { "a.b": 1, a: { b: 2 } } }, ["values", "a.b"]), 1);
});

test("explicit node labels win and absent or nontext titles fall back without casing guesses", () => {
  const definition = structuredClone(schema.nodes[0]);
  definition.appearance = { title: ["values", "Heading"] };
  const node = { ...document.nodes[0], label: "Explicit", values: { Heading: "Bound" } };
  assert.equal(nodePresentation(node, definition).title, "Explicit");
  node.label = "";
  assert.equal(nodePresentation(node, definition).title, "Bound");
  for (const value of [" ", 42, null, { label: "Not text" }]) {
    node.values.Heading = value;
    assert.equal(nodePresentation(node, definition).title, "Station");
  }
  assert.equal(nodePresentation({ ...node, type: "unavailable" }, undefined).title, "unavailable");
});

test("block summaries preserve authored array order, schema labels and unknown types with compact overflow", () => {
  const blocks = [
    { id: "second", type: "note", values: { applicationOrder: 100 } },
    { id: "first", type: "unavailable", values: { applicationOrder: 0 } },
    { id: "third", type: "note", values: {} }
  ];
  assert.deepEqual(blockSummary(blocks, schema), {
    entries: [{ id: "second", label: "Note" }, { id: "first", label: "unavailable" }],
    overflowCount: 1, fullText: "Note, unavailable, Note"
  });
});

test("badges resolve exact field bindings and raw static option values without coercion", () => {
  const definition = structuredClone(schema.nodes[0]);
  definition.appearance = { badges: [["values", "Outcome"], ["values", "Flags"]] };
  definition.fields = [{
    id: "outcome", label: "End state", binding: ["values", "Outcome"], control: "select", value: { type: "any" },
    options: { kind: "static", items: [{ value: "7", label: "String seven" }, { value: 7, label: "Number seven" }] }
  }];
  const node = { ...document.nodes[0], values: { Outcome: 7, outcome: "different", Flags: [false, true, "kept"] } };
  assert.deepEqual(nodePresentation(node, definition).badges, [
    { path: ["values", "Outcome"], label: "Number seven", description: "End state: Number seven" },
    { path: ["values", "Flags"], label: "False, True, kept", description: "values.Flags: False, True, kept" }
  ]);
  definition.fields[0].options.items = [{ value: { a: 1, b: 2 }, label: "Structured" }];
  node.values.Outcome = { b: 2, a: 1 };
  assert.equal(nodePresentation(node, definition).badges[0].label, "Structured");
});

test("pending connection geometry snaps to a named target and retains the pointer when unavailable", () => {
  const pointer = { x: 100, y: 120 };
  const target = { nodeId: "node", portId: "named-input" };
  const calls = [];
  assert.deepEqual(connectionPreviewEnd(pointer, target, (nodeId, portId) => { calls.push([nodeId, portId]); return { x: 200, y: 220 }; }), { x: 200, y: 220 });
  assert.deepEqual(calls, [["node", "named-input"]]);
  assert.equal(connectionPreviewEnd(pointer, target, () => null), pointer);
  assert.equal(connectionPreviewEnd(pointer, undefined, () => { throw Error("No target lookup expected"); }), pointer);
});

test("detached connection feedback highlights the whole identity without interpreting runtime values", () => {
  const target = { kind: "connection", id: "route" };
  const annotations = [{ target, tone: "info", label: "In progress", values: { status: "opaque", lanes: 2 } }];
  assert.deepEqual(feedbackFor(target, annotations), { tone: "info", labels: ["In progress"] });
  assert.deepEqual(feedbackFor({ kind: "connection", id: "other" }, annotations), { tone: "neutral", labels: [] });
  assert.deepEqual(feedbackFor(target, annotations, [{ severity: "error", code: "route", message: "Review route", target }]), { tone: "error", labels: ["In progress", "Review route"] });
  assert.deepEqual(feedbackFor(target), { tone: "neutral", labels: [] });
});

test("untargeted diagnostics belong to document feedback while block annotations stay targeted", () => {
  const issue = { severity: "warning", code: "board", message: "Review the board" };
  const block = { kind: "block", id: "__proto__" };
  assert.deepEqual(feedbackFor({ kind: "document" }, [], [issue]), { tone: "warning", labels: ["Review the board"] });
  assert.deepEqual(feedbackFor(block, [{ target: block, tone: "success", label: "Confirmed" }], [issue]), { tone: "success", labels: ["Confirmed"] });
  assert.equal(selected({ targets: [block], primary: block }, block), true);
  assert.equal(selected({ targets: [block] }, { kind: "node", id: "__proto__" }), false);
});

test("connection captions use declared route labels and do not guess authored field names", () => {
  const connection = { ...document.connections[0], values: { caption: "Must remain opaque" } };
  assert.equal(connectionCaption(connection, schema, "Accepted"), "Accepted · Link");
  assert.equal(connectionCaption(connection, schema), "Link");
  assert.equal(connectionCaption({ ...connection, type: "unknown-route" }, schema), "unknown-route");
});

test("route captions center inside endpoint-card gaps and shorten without splitting Unicode characters", () => {
  const midpoint = { x: 255, y: 110 };
  const source = { left: 0, top: 40, width: 220, height: 200 };
  const target = { left: 300, top: 40, width: 220, height: 200 };
  assert.deepEqual(connectionCaptionPlacement(midpoint, source, target), { x: 260, maxWidth: 68 });
  assert.deepEqual(connectionCaptionPlacement(midpoint, target, source), { x: 260, maxWidth: 68 });
  assert.deepEqual(connectionCaptionPlacement(midpoint, source, source), { x: 255, maxWidth: 240 });
  const measured = value => Array.from(value).length * 10;
  assert.equal(fitGraphText("Ready · Link", 68, measured), "Ready…");
  assert.equal(fitGraphText("Accepted · Link", 68, measured), "Accep…");
  assert.equal(fitGraphText("🚀🚀🚀", 20, measured), "🚀…");
  assert.equal(fitGraphText("Ready", 100, measured), "Ready");
  assert.equal(fitGraphText("Ready", 4, measured), "");
});

test("world geometry and fallback node positions remain detached from authored graph data", () => {
  const input = structuredClone(document); input.nodes[0].position = null;
  assert.deepEqual(nodePosition(input, 0), { x: 48, y: 48 });
  assert.equal(input.nodes[0].position, null);
  assert.deepEqual(nodePosition(document, 0), document.nodes[0].position);
  assert.deepEqual(worldPoint({ x: 110, y: 70 }, { x: 10, y: 20, scale: .5 }), { x: 200, y: 100 });
  assert.equal(intersects({ left: 0, top: 0, width: 10, height: 10 }, { left: 10, top: 5, width: 4, height: 4 }), true);
  assert.equal(intersects({ left: 0, top: 0, width: 10, height: 10 }, { left: 11, top: 5, width: 4, height: 4 }), false);
});

test("curve markers lie on the same cubic for forward, backward and close-spaced routes", () => {
  for (const [start, end] of [[{ x: 10, y: 20 }, { x: 240, y: 140 }], [{ x: 300, y: 100 }, { x: 10, y: 30 }], [{ x: 10, y: 10 }, { x: 15, y: 90 }]]) {
    const curve = connectionCurve(start, end);
    const values = curve.match(/-?\d+(?:\.\d+)?/g).map(Number);
    const expected = { x: values[0] / 8 + values[2] * 3 / 8 + values[4] * 3 / 8 + values[6] / 8, y: values[1] / 8 + values[3] * 3 / 8 + values[5] * 3 / 8 + values[7] / 8 };
    assert.deepEqual(connectionMidpoint(start, end), expected);
    assert.ok(Object.values(expected).every(Number.isFinite));
  }
});

test("schema-allowed self-routes bend above their card and keep feedback markers on that curve", () => {
  const start = { x: 260, y: 140 }, end = { x: 45, y: 140 }, top = 0;
  const values = connectionCurve(start, end, top).match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(values[3], top); assert.equal(values[5], top);
  const midpoint = connectionMidpoint(start, end, top);
  assert.equal(midpoint.y, 35);
  assert.ok(midpoint.y < 80, "marker sits above the owning card");
  assert.deepEqual(midpoint, { x: values[0] / 8 + values[2] * .375 + values[4] * .375 + values[6] / 8, y: values[1] / 8 + values[3] * .375 + values[5] * .375 + values[7] / 8 });
});
