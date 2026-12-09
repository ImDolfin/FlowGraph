import assert from "node:assert/strict";
import test from "node:test";
import { buildSchemaFieldLayout } from "../dist/workbench/inspector/layout-model.js";
import { collectionHelp, displayValue, getFirstMetadataEntry, getMetadataEntries, hasMetadata, isFieldEnabled, isFieldVisible, matchesInspectorCondition, matchesMetadataRule, multilineOptions, multiselectValue, normalizeNumber, progressOptions, readInspectorPath, resolveInspectorBinding, suffixLabel } from "../dist/workbench/inspector/metadata.js";

const hint = (name, values = {}) => ({ name, values });
const field = (id = "title", extra = {}) => ({ id, label: id, binding: ["values", id], control: "text", value: { type: "string" }, ...extra });
const withHint = (name, values = {}, extra = {}) => field("title", { metadata: [hint(name, values)], ...extra });
const target = values => ({ target: { values } });
const grouped = (id, name, values = {}, extra = {}) => field(id, { metadata: [hint(name, values)], ...extra });
const numeric = extra => field("amount", { control: "number", value: { type: "number" }, ...extra });

test("metadata names are exact and repeated messages retain declaration order", () => {
  const schema = { metadata: [hint("TypeInfoBox", { message: "First" }), hint("typeinfobox", { message: "Ignored" }), hint("TypeInfoBox", { message: "Second" })] };
  assert.deepEqual(getMetadataEntries(schema, "TypeInfoBox").map(entry => entry.values.message), ["First", "Second"]);
  assert.equal(getFirstMetadataEntry(schema, "TypeInfoBox").values.message, "First");
});
test("unknown metadata is retained without becoming executable policy", () => {
  const custom = hint("Unfamiliar", { unknown: { keep: true } }), schema = field("x", { metadata: [custom] });
  assert.equal(getFirstMetadataEntry(schema, "Unfamiliar"), custom);
  assert.equal(isFieldVisible(schema, [schema], target({})), true);
});
test("HideInInspector suppresses only its declared field", () => {
  const hidden = withHint("HideInInspector"), other = field("other");
  assert.equal(isFieldVisible(hidden, [hidden, other], target({})), false);
  assert.equal(isFieldVisible(other, [hidden, other], target({})), true);
});
test("HideLabel, ToggleLeft and DelayedProperty remain exact presentation markers", () => {
  for (const name of ["HideLabel", "ToggleLeft", "DelayedProperty"]) {
    assert.equal(hasMetadata(withHint(name), name), true);
    assert.equal(hasMetadata(withHint(name.toLowerCase()), name), false);
  }
});
test("display strings preserve arrays and structured objects without mutating them", () => {
  assert.equal(displayValue(null), ""); assert.equal(displayValue(undefined), "");
  assert.equal(displayValue(["alpha", "beta"]), "alpha, beta");
  assert.equal(displayValue({ mode: "alpha" }), '{"mode":"alpha"}');
});
test("ShowIf uses exact declared field IDs rather than guessed casing", () => {
  const source = field("ID", { binding: ["values", "Case"] }), shown = withHint("ShowIf", { fieldName: "ID" });
  assert.equal(isFieldVisible(shown, [source, shown], target({ Case: true })), true);
  assert.equal(isFieldVisible(shown, [source, shown], target({ case: true })), false);
});
test("HideIf uses JSON truthiness without source-language string coercion", () => {
  const source = field("flag"), hidden = withHint("HideIf", { fieldName: "flag" });
  for (const value of [null, false, 0, ""]) assert.equal(isFieldVisible(hidden, [source, hidden], target({ flag: value })), true);
  for (const value of [true, 1, "false", [], {}]) assert.equal(isFieldVisible(hidden, [source, hidden], target({ flag: value })), false);
});
test("conditional equality preserves JSON value types and key case", () => {
  const source = field("state"), shown = withHint("ShowIf", { fieldName: "state", value: 1 });
  assert.equal(isFieldVisible(shown, [source, shown], target({ state: 1 })), true);
  assert.equal(isFieldVisible(shown, [source, shown], target({ state: "1" })), false);
});
test("conditional metadata distinguishes explicit null from a missing value", () => {
  const source = field("state"), rule = hint("ShowIf", { fieldName: "state", value: null });
  assert.equal(matchesMetadataRule(rule, "fieldName", [source], { values: { state: null } }), true);
  assert.equal(matchesMetadataRule(rule, "fieldName", [source], { values: {} }), false);
});
test("conditional metadata compares structured JSON without object-key ordering", () => {
  const source = field("state"), rule = hint("ShowIf", { fieldName: "state", value: { a: 1, b: [false] } });
  assert.equal(matchesMetadataRule(rule, "fieldName", [source], { values: { state: { b: [false], a: 1 } } }), true);
});
test("all ShowIf rules must match and any matching HideIf suppresses a field", () => {
  const a = field("a"), b = field("b"), shown = field("shown", { metadata: [hint("ShowIf", { fieldName: "a" }), hint("ShowIf", { fieldName: "b" }), hint("HideIf", { fieldName: "a", value: "hide" })] });
  assert.equal(isFieldVisible(shown, [a, b, shown], target({ a: true, b: true })), true);
  assert.equal(isFieldVisible(shown, [a, b, shown], target({ a: true, b: false })), false);
  assert.equal(isFieldVisible(shown, [a, b, shown], target({ a: "hide", b: true })), false);
});
test("normalized visibleWhen takes precedence over metadata visibility", () => {
  const shown = withHint("ShowIf", { fieldName: "missing" }, { visibleWhen: { kind: "all", conditions: [] } });
  assert.equal(isFieldVisible(shown, [shown], target({})), true);
});
test("normalized enabledWhen takes precedence over metadata conditions", () => {
  const enabled = withHint("EnableIf", { fieldName: "missing" }, { enabledWhen: { kind: "all", conditions: [] } });
  assert.equal(isFieldEnabled(enabled, [enabled], target({})), true);
});
test("EnableIf and DisableIf affect editing independently of visibility", () => {
  const source = field("ready"), enabled = field("enabled", { metadata: [hint("EnableIf", { fieldName: "ready" }), hint("DisableIf", { fieldName: "ready", value: "locked" })] });
  assert.equal(isFieldVisible(enabled, [source, enabled], target({ ready: false })), true);
  assert.equal(isFieldEnabled(enabled, [source, enabled], target({ ready: false })), false);
  assert.equal(isFieldEnabled(enabled, [source, enabled], target({ ready: true })), true);
  assert.equal(isFieldEnabled(enabled, [source, enabled], target({ ready: "locked" })), false);
});
test("explicit readOnly cannot be overridden by EnableGUI or enabledWhen", () => {
  const readonly = withHint("EnableGUI", {}, { readOnly: true, enabledWhen: { kind: "all", conditions: [] } });
  assert.equal(isFieldEnabled(readonly, [readonly], target({})), false);
});
test("metadata can bind document and entity built-in properties by declared exact paths", () => {
  const source = field("order", { binding: ["order"] });
  assert.equal(matchesMetadataRule(hint("ShowIf", { fieldName: "order", value: 4 }), "fieldName", [source], { order: 4, values: { Order: 1 } }), true);
});
test("normalized field groups merge boxes and explicit layout hints take precedence", () => {
  const result = buildSchemaFieldLayout([field("a", { group: "General" }), field("b", { group: "General" }), grouped("c", "FoldoutGroup", { groupId: "Advanced" }, { group: "General" })]);
  assert.equal(result[0].kind, "box"); assert.equal(result[0].items.length, 2); assert.equal(result[1].kind, "foldout");
});
test("slash-separated boxes merge nested members and retain initial options", () => {
  const result = buildSchemaFieldLayout([grouped("a", "BoxGroup", { groupId: "General/Details", centerLabel: true, showLabel: false }), grouped("b", "BoxGroup", { groupId: "General/Details" })]);
  assert.equal(result.length, 1); assert.equal(result[0].groupId, "General");
  const child = result[0].items[0]; assert.equal(child.groupId, "General/Details"); assert.equal(child.items.length, 2); assert.equal(child.centerLabel, true); assert.equal(child.showLabel, false);
});
test("foldout members merge and preserve authored initial collapse state", () => {
  const result = buildSchemaFieldLayout([grouped("a", "FoldoutGroup", { groupId: "Extra", expanded: false }), grouped("b", "FoldoutGroup", { groupId: "Extra", expanded: true })]);
  assert.equal(result[0].kind, "foldout"); assert.equal(result[0].expanded, false); assert.equal(result[0].items.length, 2);
});
test("title groups retain static subtitle alignment separator weight and indentation", () => {
  const [result] = buildSchemaFieldLayout([grouped("a", "TitleGroup", { groupId: "Main", subtitle: "Guide", titleAlignment: "Centered", horizontalLine: false, boldTitle: false, indent: false })]);
  assert.equal(result.kind, "title"); assert.equal(result.subtitle, "Guide"); assert.equal(result.alignment, "center"); assert.equal(result.horizontalLine, false); assert.equal(result.boldTitle, false); assert.equal(result.indent, false);
});
test("HideIfGroup composes with visual metadata on the same path", () => {
  const [result] = buildSchemaFieldLayout([field("a", { metadata: [hint("HideIfGroup", { groupId: "Main", condition: "flag" }), hint("BoxGroup", { groupId: "Main" })] })]);
  assert.equal(result.kind, "box"); assert.deepEqual(result.visibilityMetadata, [hint("HideIfGroup", { groupId: "Main", condition: "flag" })]);
});
test("ShowIfGroup retains explicit typed comparison values", () => {
  const [result] = buildSchemaFieldLayout([grouped("a", "ShowIfGroup", { groupId: "Main", condition: "flag", value: false })]);
  assert.equal(result.kind, "conditional"); assert.equal(result.visibilityMetadata[0].values.value, false);
});
test("horizontal rows retain auto fractional pixel sizing margins gap and title", () => {
  const [result] = buildSchemaFieldLayout([grouped("a", "HorizontalGroup", { groupId: "Row", width: .4, marginLeft: 8, marginRight: 3, gap: 12, title: "Coordinates" }), grouped("b", "HorizontalGroup", { groupId: "Row", width: 120 })]);
  assert.equal(result.kind, "horizontal"); assert.equal(result.gap, 12); assert.equal(result.title, "Coordinates");
  assert.deepEqual(result.items.map(item => item.horizontalLayout), [{ width: .4, marginLeft: 8, marginRight: 3 }, { width: 120, marginLeft: 0, marginRight: 0 }]);
});
test("vertical columns compose inside shared horizontal rows", () => {
  const layout = buildSchemaFieldLayout([field("a", { metadata: [hint("HorizontalGroup", { groupId: "Row", width: .5 }), hint("VerticalGroup", { groupId: "Row/Left" })] }), field("b", { metadata: [hint("HorizontalGroup", { groupId: "Row", width: .5 }), hint("VerticalGroup", { groupId: "Row/Right" })] })]);
  assert.equal(layout[0].kind, "horizontal"); assert.deepEqual(layout[0].items.map(item => item.kind), ["vertical", "vertical"]);
  assert.deepEqual(layout[0].items.map(item => item.horizontalLayout.width), [.5, .5]);
});
test("toggle groups identify an exact controlling schema field ID", () => {
  const [result] = buildSchemaFieldLayout([grouped("ready", "ToggleGroup", { groupId: "Enabled", title: "Use settings", toggleMember: "ready" }), grouped("a", "ToggleGroup", { groupId: "Enabled", toggleMember: "ready" })]);
  assert.equal(result.kind, "toggle"); assert.equal(result.toggleMember, "ready"); assert.equal(result.title, "Use settings"); assert.equal(result.items.length, 2);
});
test("tabs merge stable pages and retain set presentation", () => {
  const [result] = buildSchemaFieldLayout([grouped("a", "TabGroup", { groupId: "Settings", tabName: "One", order: 3, useFixedHeight: true, hideTabGroupIfTabGroupOnlyHasOneTab: true, paddingless: true }), grouped("b", "TabGroup", { groupId: "Settings", tabName: "Two" }), grouped("c", "TabGroup", { groupId: "Settings", tabName: "One" })]);
  assert.equal(result.kind, "tabs"); assert.equal(result.useFixedHeight, true); assert.equal(result.hideSingleTab, true); assert.equal(result.paddingless, true); assert.equal(result.order, 3);
  assert.deepEqual(result.items.map(item => item.groupId), ["Settings/One", "Settings/Two"]); assert.equal(result.items[0].items.length, 2);
});
test("tabs inherit the first nonempty static label color", () => {
  const [result] = buildSchemaFieldLayout([grouped("a", "TabGroup", { groupId: "Settings", tabName: "One" }), grouped("b", "TabGroup", { groupId: "Settings", tabName: "One", textColor: "#4ab" }), grouped("c", "TabGroup", { groupId: "Settings", tabName: "One", textColor: "red" })]);
  assert.equal(result.items[0].textColor, "#4ab");
});
test("tab pages retain composed conditional group metadata", () => {
  const [result] = buildSchemaFieldLayout([field("a", { metadata: [hint("TabGroup", { groupId: "Settings", tabName: "One" }), hint("ShowIfGroup", { groupId: "Settings/One", condition: "ready", value: true })] })]);
  assert.equal(result.items[0].kind, "tab"); assert.equal(result.items[0].visibilityMetadata[0].name, "ShowIfGroup");
});
test("property ordering is stable and normalized order wins over metadata", () => {
  const result = buildSchemaFieldLayout([field("a", { order: 4 }), field("b", { order: -1, metadata: [hint("PropertyOrder", { order: 100 })] }), field("c", { order: 4 }), field("d")]);
  assert.deepEqual(result.map(item => item.field.id), ["b", "d", "a", "c"]);
});
test("group ordering anchors to earliest descendant unless explicitly ordered", () => {
  const result = buildSchemaFieldLayout([field("a", { order: 2 }), grouped("b", "BoxGroup", { groupId: "Box" }, { order: -1 }), field("c", { order: 0 })]);
  assert.equal(result[0].groupId, "Box"); assert.equal(result[1].field.id, "c");
});
test("unknown empty tab declarations do not invent pages", () => {
  const result = buildSchemaFieldLayout([grouped("a", "TabGroup", { groupId: "Settings", tabName: "" })]);
  assert.equal(result[0].kind, "field");
});
test("slash path whitespace is normalized for visual group membership", () => {
  const [result] = buildSchemaFieldLayout([grouped("a", "BoxGroup", { groupId: " Main / Details " })]);
  assert.equal(result.groupId, "Main"); assert.equal(result.items[0].groupId, "Main/Details");
});
test("suffix labels trim static text and preserve overlay mode", () => {
  assert.deepEqual(suffixLabel(withHint("SuffixLabel", { label: " kg ", overlay: true })), { label: "kg", overlay: true });
  assert.equal(suffixLabel(withHint("SuffixLabel", { label: " " })), null);
});
test("progress meters retain static bounds color segmentation and label state", () => {
  const settings = progressOptions(numeric({ metadata: [hint("ProgressBar", { minimum: 0, maximum: 10, red: 2, green: .5, blue: -1, height: 200, segmented: true, drawValueLabel: false })] }));
  assert.deepEqual(settings, { minimum: 0, maximum: 10, color: "rgb(255,128,0)", height: 64, segmented: true, drawValueLabel: false });
});
test("progress meters use default height and clamp tiny heights", () => {
  assert.equal(progressOptions(numeric({ metadata: [hint("ProgressBar", { minimum: 0, maximum: 1 })] })).height, 16);
  assert.equal(progressOptions(numeric({ metadata: [hint("ProgressBar", { minimum: 0, maximum: 1, height: 0 })] })).height, 4);
});
test("progress rejects unsupported controls and invalid static ranges", () => {
  assert.equal(progressOptions(withHint("ProgressBar", { minimum: 0, maximum: 1 })), null);
  for (const maximum of [0, -1, "10"]) assert.equal(progressOptions(numeric({ metadata: [hint("ProgressBar", { minimum: 0, maximum })] })), null);
});
test("numeric wrap preserves both inclusive boundaries and cycles positive overflow", () => {
  const schema = numeric({ metadata: [hint("Wrap", { minimum: 0, maximum: 10 })] });
  assert.equal(normalizeNumber(schema, 0), 0); assert.equal(normalizeNumber(schema, 10), 10); assert.equal(normalizeNumber(schema, 12), 2); assert.equal(normalizeNumber(schema, 22), 2);
});
test("numeric wrap cycles negative overflow and ignores invalid ranges", () => {
  assert.equal(normalizeNumber(numeric({ metadata: [hint("Wrap", { minimum: 0, maximum: 10 })] }), -2), 8);
  assert.equal(normalizeNumber(numeric({ metadata: [hint("Wrap", { minimum: 10, maximum: 0 })] }), -2), -2);
});
test("normalized numeric minimum clamps independently", () => {
  const schema = numeric({ value: { type: "number", minimum: 2 } }); assert.equal(normalizeNumber(schema, -1), 2); assert.equal(normalizeNumber(schema, 8), 8);
});
test("normalized numeric maximum clamps independently", () => {
  const schema = numeric({ value: { type: "number", maximum: 2 } }); assert.equal(normalizeNumber(schema, 8), 2); assert.equal(normalizeNumber(schema, -1), -1);
});
test("normalized numeric bounds apply after metadata wrapping", () => {
  const schema = numeric({ value: { type: "number", minimum: 3, maximum: 8 }, metadata: [hint("Wrap", { minimum: 0, maximum: 10 })] });
  assert.equal(normalizeNumber(schema, 12), 3); assert.equal(normalizeNumber(schema, -1), 8);
});
test("integer numeric fields round committed values", () => {
  assert.equal(normalizeNumber(numeric({ value: { type: "number", integer: true } }), 1.7), 2);
});
test("integer fields respect fractional maximum bounds after rounding", () => {
  assert.equal(normalizeNumber(numeric({ value: { type: "number", integer: true, maximum: 1.5 } }), 1.5), 1);
});
test("integer fields respect fractional minimum bounds after rounding", () => {
  assert.equal(normalizeNumber(numeric({ value: { type: "number", integer: true, minimum: 1.5 } }), 1.5), 2);
});
test("integer fields reject bounds containing no legal integer", () => {
  assert.throws(() => normalizeNumber(numeric({ value: { type: "number", integer: true, minimum: 1.1, maximum: 1.9 } }), 1.5), /no integer value/);
});
test("multiline metadata distinguishes expanding and fixed-height controls", () => {
  assert.deepEqual(multilineOptions(withHint("TextArea", { minimumLines: 2, maximumLines: 6 })), { minimumRows: 2, maximumRows: 6, expands: true });
  assert.deepEqual(multilineOptions(withHint("MultiLineProperty", { lines: 5 })), { minimumRows: 5, maximumRows: 5, expands: false });
});
test("normalized multiline false overrides multiline presentation hints", () => {
  assert.equal(multilineOptions(withHint("TextArea", { minimumLines: 2 }, { multiline: false })), null);
});
test("multiline rows reject invalid counts and maintain maximum above minimum", () => {
  assert.deepEqual(multilineOptions(withHint("TextArea", { minimumLines: -1, maximumLines: 0 })), { minimumRows: 3, maximumRows: 8, expands: true });
  assert.deepEqual(multilineOptions(withHint("TextArea", { minimumLines: 8, maximumLines: 2 })), { minimumRows: 8, maximumRows: 8, expands: true });
});
test("ordinary text fields do not invent multiline presentation", () => {
  assert.equal(multilineOptions(field()), null); assert.deepEqual(multilineOptions(field("x", { multiline: true })), { minimumRows: 3, maximumRows: 3, expands: false });
});
test("ordinary multi-selection keeps typed values and unknown authored values", () => {
  const schema = field("choices", { control: "multiselect" }), items = [{ value: 1 }, { value: "1" }];
  assert.deepEqual(multiselectValue(schema, items, ["unknown", 1], ["1"]), ["unknown", "1"]);
});
test("inverse multi-selection stores unchecked values and keeps unknown authored values", () => {
  const schema = withHint("SelectionList", { storesUnselectedValues: true }, { control: "multiselect" }), items = [{ value: "a" }, { value: "b" }];
  assert.deepEqual(multiselectValue(schema, items, ["unknown"], ["a"]), ["unknown", "b"]);
});
test("inverse multi-selection stores an empty array when all choices are checked", () => {
  const schema = withHint("SelectionList", { storesUnselectedValues: true }, { control: "multiselect" }), items = [{ value: "a" }, { value: "b" }];
  assert.deepEqual(multiselectValue(schema, items, [], ["a", "b"]), []);
});
test("collection help describes exact bounded and one-sided normalized limits", () => {
  assert.equal(collectionHelp(field("x", { value: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 2 } })), "Exactly 2 items.");
  assert.equal(collectionHelp(field("x", { value: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 5 } })), "1–5 items.");
  assert.equal(collectionHelp(field("x", { value: { type: "array", items: { type: "string" }, minItems: 1 } })), "1–unlimited items.");
  assert.equal(collectionHelp(field("x", { value: { type: "array", items: { type: "string" }, maxItems: 4 } })), "0–4 items.");
});
test("collection help does not reinterpret unrelated source metadata", () => {
  assert.equal(collectionHelp(withHint("RequiredListLength", { minimum: 2 })), ""); assert.equal(collectionHelp(field("x", { value: { type: "array", items: { type: "string" } } })), "");
});
test("inspector display isolates incompatible authored container shapes without rewriting them", () => {
  const authored = { values: { details: [] } };
  const result = readInspectorPath(authored, ["values", "details", "name"]);
  assert.equal(result.found, false); assert.match(result.error, /Array paths/);
  assert.deepEqual(authored, { values: { details: [] } });
});
test("inspector conditions and operation inputs suspend incompatible authored paths", () => {
  const context = { target: { values: { details: [] } } }, input = { source: "target", path: ["values", "details", "name"] };
  assert.equal(resolveInspectorBinding(input, context).found, false);
  assert.equal(matchesInspectorCondition({ kind: "compare", input, operator: "truthy" }, context), false);
  const source = field("details", { binding: ["values", "details", "name"] });
  assert.equal(matchesMetadataRule(hint("ShowIf", { fieldName: "details" }), "fieldName", [source], context.target), false);
});
