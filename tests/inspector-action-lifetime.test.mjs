import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./helpers/http-server.mjs";

/** Mounted inspector controls display current action progress and discard messages from prior targets. */
test("pending inspector actions settle against the current controls after a redraw", async (t) => {
  // Arrange.
  const server = await serveConsumer(fileURLToPath(new URL("../", import.meta.url)));
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(new URL("package.json", server.url).href);
  await page.setContent('<div id="action-inspector" style="width: 1000px; height: 800px"></div>');

  await page.evaluate(async () => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    const { inspectorFixture } = await import("/tests/fixtures/consumer/inspector-data.mjs");
    const fixture = inspectorFixture();
    fixture.schema.panels = fixture.schema.panels.filter((panel) => panel.role === "inspector");
    fixture.schema.nodes[0].actions = ["first", "second"].map((id) => ({
      id,
      label: id,
      operation: { operationId: "mutate", request: { source: "literal", value: id } },
    }));

    window.inspectorCalls = [];
    window.actionWorkbench = mountWorkbench(document.querySelector("#action-inspector"), {
      ...fixture,
      actions: {
        execute(request, signal) {
          return new Promise((resolve, reject) => {
            inspectorCalls.push({ request, signal, resolve, reject });
          });
        },
      },
    });
    window.selectActionNode = (id) => {
      const node = { kind: "node", id };
      actionWorkbench.model.select({ targets: [node], primary: node });
    };
    selectActionNode("a");
  });

  const host = page.locator("#action-inspector");
  const first = host.getByRole("button", { name: "first", exact: true });
  const second = host.getByRole("button", { name: "second", exact: true });
  const status = host.getByRole("status");

  // Complete the first action while the second remains pending after the redraw.
  // Act.
  await first.click();
  await second.click();
  await page.evaluate(() => {
    const call = inspectorCalls[0];
    call.resolve({ value: "First completed", document: call.request.document });
  });
  // Assert.
  await expect(status).toHaveText("First completed");
  await expect(second).toBeDisabled();
  await expect(second).toHaveAttribute("aria-busy", "true");

  // Settling the second action updates the controls currently on screen.
  await page.evaluate(() => inspectorCalls[1].resolve({ value: "Second completed" }));
  await expect(status).toHaveText("Second completed");
  await expect(second).toBeEnabled();
  await expect(second).not.toHaveAttribute("aria-busy");
  assert.equal(await page.evaluate(() => inspectorCalls.length), 2);

  await second.click();

  // A current provider failure restores the action and announces the error.
  await page.evaluate(() => inspectorCalls[2].reject(new Error("Second failed")));
  await expect(status).toHaveText("Second failed");
  await expect(second).toBeEnabled();

  await second.click();

  // Switch targets while a request is pending, then deliver its obsolete result.
  await page.evaluate(() => selectActionNode("b"));
  await second.click();
  await page.evaluate(() => inspectorCalls[3].resolve({ value: "Obsolete result" }));
  await expect(second).toBeDisabled();
  await expect(status).toHaveCount(0);
  assert.equal(await page.evaluate(() => inspectorCalls[3].signal.aborted), true);

  await page.evaluate(() => inspectorCalls[4].resolve({ value: "Current result" }));
  await expect(status).toHaveText("Current result");
  await expect(second).toBeEnabled();
  assert.equal(await page.evaluate(() => inspectorCalls.length), 5);
  await page.evaluate(() => actionWorkbench.dispose());
  assert.deepEqual(errors, []);
});
