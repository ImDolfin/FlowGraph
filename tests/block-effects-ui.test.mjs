import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";

test("effect opt-in drives catalog groups and attachment controls while preserving loaded effects", async () => {
  await withParityGraph(async (page, errors) => {
    await page.evaluate(async () => {
      const { DocumentModel } = await import("/dist/model/editing/document-model.js");
      const { GraphController } = await import("/dist/workbench/graph/interaction-controller.js");
      const { GraphCatalog } = await import("/dist/workbench/graph/catalog.js");
      const { InspectorController } = await import("/dist/workbench/inspector/controller.js");
      const schema = structuredClone(model.schema);
      const source = structuredClone(model.document);
      graph.dispose();
      catalog.dispose();
      delete schema.blocks[0].allowAsEffect;
      schema.blocks[0].category = "Effects";
      schema.blocks[0].fields = [{
        id: "message", label: "Legacy message", binding: ["values", "message"],
        control: "text", value: { type: "string" }
      }];
      schema.blocks.push({ type: "action-only", label: "Action only", allowAsEffect: false, fields: [] });
      schema.connections[0].blockSlots = [{ id: "effects", label: "Effects", allowedTypes: ["note", "action-only"], maxItems: 4 }];
      source.connections[0].blocks.effects = [{ id: "legacy-note", type: "note", values: { message: "Loaded before effect opt-in" } }];
      window.effectAllowed = false;
      window.model = new DocumentModel(schema, source, {
        policy: {
          evaluate(proposal) {
            const schema = structuredClone(proposal.schema);
            const note = schema.blocks.find(block => block.type === "note");
            if (effectAllowed) {
              note.allowAsEffect = true;
            } else {
              delete note.allowAsEffect;
            }
            return { kind: "accept", document: proposal.proposed, schema };
          }
        }
      });
      model.select({ targets: [{ kind: "connection", id: "ab" }], primary: { kind: "connection", id: "ab" } });
      window.graph = new GraphController(document.querySelector("#graph"), model, {
        getPreferences: () => ({ snapNodesToGrid: false, graphGridSize: 28 })
      });
      window.catalog = new GraphCatalog(document.querySelector("#catalog"), {
        createNode: type => graph.createNode(type),
        createBlock: (owner, slot, type) => graph.createBlock(owner, slot, type)
      });
      model.subscribe(() => catalog.refresh(model.snapshot));
      catalog.refresh(model.snapshot);
      const body = document.createElement("div");
      body.id = "effect-inspector";
      document.body.append(body);
      window.effectInspector = new InspectorController(body, model, { onChange() {} });
      graph.resize();
    });

    const actions = page.locator('#catalog [data-catalog-group="actions"]');
    const effects = page.locator('#catalog [data-catalog-group="effects"]');
    const note = page.locator('#catalog [data-catalog-kind="block"][data-catalog-type="note"]');
    const actionOnly = page.locator('#catalog [data-catalog-kind="block"][data-catalog-type="action-only"]');
    const inspectorAdd = page.locator('#effect-inspector [data-inspector-add-block="effects"]');
    const graphAdd = page.locator('[data-graph-connection][data-connection-id="ab"] [data-graph-action="add-block"]');
    await expect(effects).toBeHidden();
    await expect(actions.locator('[data-catalog-type="note"]')).toBeDisabled();
    await expect(actionOnly).toBeDisabled();
    await expect(inspectorAdd).toBeDisabled();
    await expect(graphAdd).toBeDisabled();
    await expect(page.getByRole("button", { name: "Select block Note", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Legacy message", exact: true })).toHaveValue("Loaded before effect opt-in");

    await page.evaluate(() => {
      model.select({ targets: [{ kind: "node", id: "a" }], primary: { kind: "node", id: "a" } });
    });
    await expect(note).toBeEnabled();
    await page.evaluate(() => {
      window.retainedNote = document.querySelector('#catalog [data-catalog-type="note"]');
      window.effectAllowed = true;
      model.transact("Allow route effects", draft => draft.set({ kind: "document" }, ["values", "schemaEdit"], 1));
    });
    await expect(effects.locator('[data-catalog-type="note"]')).toBeEnabled();
    assert.equal(await page.evaluate(() => document.querySelector('#catalog [data-catalog-type="note"]') === retainedNote), true);
    assert.equal(await note.count(), 1, "reclassification retains one keyed definition/destination button");

    await page.evaluate(() => {
      model.select({ targets: [{ kind: "connection", id: "ab" }], primary: { kind: "connection", id: "ab" } });
    });
    await expect(note).toBeEnabled();
    await expect(actionOnly).toBeDisabled();
    await expect(inspectorAdd).toBeEnabled();
    await expect(graphAdd).toBeEnabled();
    await inspectorAdd.click();
    await expect(page.locator('#effect-inspector .fg-inspector-block-picker button')).toHaveText(["Note"]);

    await page.evaluate(() => {
      window.effectAllowed = false;
      model.transact("Disable route effects", draft => draft.set({ kind: "document" }, ["values", "schemaEdit"], 2));
    });
    await expect(effects).toBeHidden();
    await expect(note).toBeDisabled();
    await expect(inspectorAdd).toBeDisabled();
    await expect(graphAdd).toBeDisabled();
    const message = page.getByRole("textbox", { name: "Legacy message", exact: true });
    await message.fill("Still editable without effect opt-in");
    await message.press("Tab");
    assert.equal(await page.evaluate(() => model.document.connections[0].blocks.effects[0].values.message), "Still editable without effect opt-in");
    await page.getByRole("button", { name: "Remove Note", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => model.document.connections[0].blocks.effects), []);
    await page.evaluate(() => model.undo());
    await expect(message).toHaveValue("Still editable without effect opt-in");
    assert.deepEqual(errors, []);
  });
});
