import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { withParityGraph } from "./helpers/parity-graph-browser.mjs";

test("pending inspector actions settle against the current controls after a redraw", async () => {
  await withParityGraph(async (page, errors) => {
    await page.evaluate(async () => {
      const { DocumentModel } = await import("/dist/index.js");
      const { InspectorController } = await import("/dist/workbench/inspector/controller.js");
      const { inspectorFixture } = await import("/tests/fixtures/consumer/inspector-data.mjs");
      const fixture = inspectorFixture();
      fixture.schema.nodes[0].actions = ["first", "second"].map((id) => ({
        id,
        label: id,
        operation: { operationId: "mutate", request: { source: "literal", value: id } },
      }));

      const body = document.createElement("section");
      body.id = "action-inspector";
      document.body.prepend(body);
      window.actionModel = new DocumentModel(fixture.schema, fixture.document);
      window.selectActionNode = (id) => {
        const node = { kind: "node", id };
        actionModel.select({ targets: [node], primary: node });
      };
      selectActionNode("a");
      window.inspectorCalls = [];
      window.actionInspector = new InspectorController(body, actionModel, {
        onChange() {},
        actions: {
          execute(request, signal) {
            return new Promise((resolve, reject) => {
              inspectorCalls.push({ request, signal, resolve, reject });
            });
          },
        },
      });
    });

    const first = page.locator('#action-inspector [data-inspector-action="first"]');
    const second = page.locator('#action-inspector [data-inspector-action="second"]');
    const status = page.locator("#action-inspector > .fg-inspector-status");
    await first.click();
    await second.click();
    const oldSecond = await second.elementHandle();
    await page.evaluate(() => {
      const call = inspectorCalls[0];
      call.resolve({ value: "First completed", document: call.request.document });
    });

    await expect(status).toHaveText("First completed");
    assert.equal(await oldSecond.evaluate((button) => button.isConnected), false);
    await oldSecond.dispose();
    await expect(second).toBeDisabled();
    const pending = await second.getAttribute("aria-busy");
    await page.evaluate(() => inspectorCalls[1].resolve({ value: "Second completed" }));
    await expect(status).toHaveText("Second completed");
    await expect(second).toBeEnabled();
    assert.equal(pending, "true");
    await expect(second).not.toHaveAttribute("aria-busy");
    assert.equal(await page.evaluate(() => inspectorCalls.length), 2);

    await second.click();
    await page.evaluate(() => actionInspector.refresh());
    await page.evaluate(() => inspectorCalls[2].reject(new Error("Second failed")));
    await expect(status).toHaveText("Second failed");
    await expect(second).toBeEnabled();

    await second.click();
    await page.evaluate(() => selectActionNode("b"));
    await second.click();
    await page.evaluate(() => inspectorCalls[3].resolve({ value: "Obsolete result" }));
    await expect(second).toBeDisabled();
    await expect(status).toBeEmpty();
    assert.equal(await page.evaluate(() => inspectorCalls[3].signal.aborted), true);
    await page.evaluate(() => inspectorCalls[4].resolve({ value: "Current result" }));
    await expect(status).toHaveText("Current result");
    await expect(second).toBeEnabled();
    assert.equal(await page.evaluate(() => inspectorCalls.length), 5);
    assert.deepEqual(errors, []);
  });
});
