import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./helpers/http-server.mjs";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

/** Native navigation keeps fields and paired actions aligned in narrow panels without authoring changes. */
test("native navigation keeps fields and paired actions aligned in narrow panels without authoring changes", async () => {
  // Arrange.
  const server = await serveConsumer(fileURLToPath(new URL("../", import.meta.url)));
  const browser = await chromium.launch();
  // Act and assert.
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(new URL("package.json", server.url).href);
    await page.setContent('<style>html,body{margin:0}#editor{width:100vw;height:100vh}</style><div id="editor"></div>');
    const fixture = editingFixture();
    fixture.schema.panels = [
      { id: "canvas", kind: "builtin", role: "graph", title: "Graph" },
      { id: "navigate", kind: "builtin", role: "navigation", title: "Navigate", dock: "left" },
    ];
    fixture.document.nodes[0].label = "A long node label that must remain contained in its selector";
    fixture.document.nodes[1].label = "Destination";
    await page.evaluate(
      async ({ origin, fixture }) => {
        const { mountWorkbench } = await import(origin + "/dist/workbench.js");
        window.workspace = mountWorkbench(document.querySelector("#editor"), fixture);
      },
      { origin: new URL(server.url).origin, fixture },
    );
    const panel = page.locator('[data-panel-id="navigate"]');
    const check = async () => {
      const bounds = await panel.locator(".fg-graph-controls").evaluate((toolbar) => {
        const rect = (element) => {
          const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
          return { x, y, width, height, right, bottom };
        };
        return {
          toolbar: rect(toolbar),
          controls: [...toolbar.children].map(rect),
          overflow: toolbar.scrollWidth > toolbar.clientWidth,
        };
      });
      assert.equal(bounds.overflow, false);
      for (const [index, control] of bounds.controls.entries()) {
        assert.ok(control.width > 0 && control.height >= 32);
        assert.ok(control.x >= bounds.toolbar.x - 1 && control.right <= bounds.toolbar.right + 1);
        for (const other of bounds.controls.slice(index + 1)) {
          assert.ok(
            control.right <= other.x || other.right <= control.x || control.bottom <= other.y || other.bottom <= control.y,
            "Controls must never overlap",
          );
        }
      }
      for (const [first, second] of [
        [1, 2],
        [3, 4],
        [6, 7],
        [8, 9],
      ]) {
        assert.equal(bounds.controls[first].y, bounds.controls[second].y, "Related controls must share a row");
        assert.equal(bounds.controls[first].height, bounds.controls[second].height, "Paired controls must share a height");
      }
    };
    await expect(panel).toBeVisible();
    await check();
    const handle = await panel.locator('[data-edge="right"]').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x - 65, handle.y + handle.height / 2, { steps: 5 });
    await page.mouse.up();
    await check();
    await panel.getByRole("searchbox", { name: "Find node", exact: true }).fill("Destination");
    await expect(panel.getByRole("combobox", { name: "Graph node", exact: true }).locator("option")).toHaveCount(1);
    await panel.getByRole("button", { name: "Jump", exact: true }).click();
    assert.equal(await page.evaluate(() => workspace.model.snapshot.selection.primary?.id), "b");
    await panel.getByRole("button", { name: "Fit all", exact: true }).click();
    await panel.getByRole("button", { name: "Back", exact: true }).click();
    await panel.getByRole("button", { name: "Forward", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.scrollIntoViewIfNeeded();
    await check();
    await panel.getByRole("button", { name: "Delete", exact: true }).focus();
    await expect(panel.getByRole("button", { name: "Delete", exact: true })).toBeInViewport();
    assert.ok(
      await panel.locator("[data-panel-body]").evaluate((body) => body.scrollTop > 0),
      "Compact panels must scroll the focused final control into view",
    );
    assert.deepEqual(await page.evaluate(() => workspace.model.snapshot.document), fixture.document);
    assert.equal(await page.evaluate(() => workspace.model.canUndo), false);
  } finally {
    await browser.close();
    await server.close();
  }
});
