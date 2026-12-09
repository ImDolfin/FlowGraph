import assert from "node:assert/strict";
import test from "node:test";
import { isFieldEnabled, isFieldVisible } from "../dist/workbench/inspector/metadata.js";

const field = (id, extra = {}) => ({ id, label: id, binding: ["values", id], control: "text", value: { type: "string" }, ...extra });

test("panel metadata field references use the full panel state while graph target remains independent", () => {
  const gate = field("gate", { binding: ["values", "Gate"], metadata: [{ name: "HideInInspector", values: {} }] });
  const conditional = field("conditional", { metadata: [{ name: "ShowIf", values: { fieldName: "gate" } }, { name: "EnableIf", values: { fieldName: "gate" } }] });
  const fields = [gate, conditional];
  const context = { target: { values: { Gate: false } }, panel: { values: { Gate: true } } };
  assert.equal(isFieldVisible(conditional, fields, context, context.panel), true);
  assert.equal(isFieldEnabled(conditional, fields, context, context.panel), true);
  assert.equal(isFieldVisible(conditional, fields, context), false);
  assert.equal(isFieldEnabled(conditional, fields, context), false);
});

test("normalized panel conditions retain graph target and panel binding roots", () => {
  const condition = { kind: "all", conditions: [
    { kind: "compare", input: { source: "target", path: ["values", "ready"] }, operator: "truthy" },
    { kind: "compare", input: { source: "panel", path: ["values", "query"] }, operator: "equals", value: "find" }
  ] };
  const current = field("query", { visibleWhen: condition, enabledWhen: condition });
  const panel = { values: { query: "find", ready: false } };
  const context = { target: { values: { ready: true } }, panel };
  assert.equal(isFieldVisible(current, [current], context, panel), true);
  assert.equal(isFieldEnabled(current, [current], context, panel), true);
  assert.equal(isFieldVisible(current, [current], { ...context, target: { values: { ready: false } } }, panel), false);
  assert.equal(isFieldEnabled(current, [current], { ...context, panel: { values: { query: "other" } } }, panel), false);
});

test("panel metadata references keep typed equality and do not infer property names from IDs", () => {
  const source = field("source-id", { binding: ["observation", "State"] });
  const dependent = field("dependent", { metadata: [{ name: "ShowIf", values: { fieldName: "source-id", value: 1 } }] });
  const fields = [source, dependent], context = { target: { observation: { State: "1" } } };
  assert.equal(isFieldVisible(dependent, fields, context, { observation: { State: 1 } }), true);
  assert.equal(isFieldVisible(dependent, fields, context, { observation: { State: "1" } }), false);
  assert.equal(isFieldVisible(dependent, fields, context, { observation: { state: 1 } }), false);
});
