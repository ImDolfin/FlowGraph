import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { METADATA_NAMES } from "@flowgraph/editor/contracts";
import {
  compileGalleryField,
  createGalleryFieldDraft,
  getUniqueGalleryFieldName,
  remapGalleryMetadata,
  getInspectorGalleryAttributes,
} from "../dist/gallery.js";
import { DocumentModel } from "../dist/index.js";
const catalog = { ...JSON.parse(readFileSync(new URL("../examples/gallery/catalog.json", import.meta.url), "utf8")), attributes: getInspectorGalleryAttributes() };

test("built-in metadata names match the gallery declarations exactly", () => {
  assert.ok(Object.isFrozen(METADATA_NAMES));
  assert.deepEqual(Object.values(METADATA_NAMES).sort(), catalog.attributes.map(({ name }) => name).sort());
});

test("neutral gallery presets mount all declared contexts as independent documents", () => {
  assert.equal(catalog.presets.length, 51);
  for (const preset of catalog.presets) for (const context of preset.contexts) {
    const model = new DocumentModel(context.schema, context.document);
    assert.deepEqual(model.snapshot.document, context.document);
    assert.equal(model.canUndo, false);
  }
  assert.ok(catalog.presets.some(item => item.contexts.some(context => context.target.kind === "connection")));
});
test("metadata removal restores base settings and references remain exact", () => {
  const context = catalog.presets.find(item => item.id === "property-order").contexts[0];
  const field = context.schema.nodes[0].fields[0], base = context.baseFields[0];
  const draft = createGalleryFieldDraft(field, base);
  draft.metadata[0].values.order = 50;
  assert.equal(compileGalleryField(draft, catalog.attributes).order, 50);
  assert.equal(compileGalleryField({ ...draft, metadata: [] }, catalog.attributes).order, 0);
  assert.equal(getUniqueGalleryFieldName(field.id, [draft]), field.id + "2");
  const source = [{ name: "ShowIf", values: { fieldName: "Enabled", value: false } }];
  assert.equal(remapGalleryMetadata(source, new Map([["Enabled","Enabled2"]]))[0].values.fieldName, "Enabled2");
  assert.equal(source[0].values.fieldName, "Enabled");
});
test("null numeric effects remove bounds and reserved paths remain literal own properties", () => {
  const field = { id: "value", label: "Value", binding: ["values", "value"], control: "number", value: { type: "number", minimum: 2 } };
  const definitions = [{ name: "Bounds", effects: [{ path: ["value", "minimum"], parameter: "minimum" }] },
    { name: "Literal", effects: [{ path: ["__proto__", "literal"], value: true }] }];
  const result = compileGalleryField({ base: field, metadata: [{ name: "Bounds", values: { minimum: null } }, { name: "Literal", values: {} }] }, definitions);
  assert.equal(Object.hasOwn(result.value, "minimum"), false);
  assert.equal(Object.hasOwn(result, "__proto__"), true);
  assert.equal(result.__proto__.literal, true);
  assert.equal({}.literal, undefined);
});


test("package owns detached metadata parameter declarations and native field effects", () => {
 const attributes=getInspectorGalleryAttributes();
 assert.equal(attributes.length,46);
 assert.deepEqual(attributes.find(item=>item.name==="PropertyRange").effects.find(effect=>effect.parameter==="minimum").path,["value","minimum"]);
 attributes[0].values.changed=true;
 assert.equal(getInspectorGalleryAttributes()[0].values.changed,undefined);
});

test("enum metadata effects retain typed option identities and removal clears derived options", () => {
  const base = { id: "choice", label: "Choice", binding: ["values", "choice"], control: "select", value: { type: "any" } };
  const items = [{ label: "Number", value: 1 }, { label: "Text", value: "1" }, { label: "False", value: false }];
  const result = compileGalleryField({ base, metadata: [{ name: "EnumOptions", values: { options: items } }] }, getInspectorGalleryAttributes());
  assert.deepEqual(result.options, { kind: "static", items });
  assert.equal(compileGalleryField({ base, metadata: [] }, getInspectorGalleryAttributes()).options, undefined);
});
