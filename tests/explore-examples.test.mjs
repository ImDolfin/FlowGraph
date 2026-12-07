import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { chromium, expect } from "@playwright/test";
import { createPreviewServer } from "../scripts/preview.mjs";

let server, browser, base;
before(async () => {
  server = createPreviewServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}/examples/`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  if (server) await new Promise(resolve => server.close(resolve));
});

const sections = [
  ["playground", "Graph playground"], ["gallery", "Control gallery"],
  ["panels", "Panels & callbacks"], ["workbench", "Multiple workspaces"]
];

test("every Explore destination keeps shared navigation and usable responsive panes", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`${base}playground/index.html`);
      for (const [id, title] of sections) {
        const navigation = page.getByRole("navigation", { name: "Explore examples", exact: true });
        await navigation.getByRole("link", { name: title, exact: true }).click();
        await expect(navigation.getByRole("link", { name: title, exact: true })).toHaveAttribute("aria-current", "page");
        await expect(page.locator("[data-flowgraph-workbench]").first()).toBeVisible();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${id} at ${width}px`);
        if (id === "gallery") {
          await expect.poll(async () => page.locator(".fg-gallery-cases,.fg-gallery-preview,.fg-gallery-details").evaluateAll(elements => {
            const rects = elements.map(element => element.getBoundingClientRect());
            return rects.every((rect, index) => rect.width >= 190 && rects.every((other, next) => index === next || rect.right <= other.left + 1 || other.right <= rect.left + 1 || rect.bottom <= other.top + 1 || other.bottom <= rect.top + 1));
          })).toBe(true);
          await expect(page.getByRole("region", { name: "Live preview", exact: true }).getByLabel("Long Text", { exact: true })).toBeVisible();
        }
        await page.getByRole("button", { name: "Quick guide", exact: true }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toBeHidden();
      }
    }
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(`${base}gallery/index.html`);
    const palette = await page.locator("[data-gallery-preview]").evaluate(element => ({
      text: getComputedStyle(element).getPropertyValue("--text").trim(),
      surface: getComputedStyle(element).getPropertyValue("--surface").trim()
    }));
    assert.equal(palette.text, "#e2e7f5");
    assert.equal(palette.surface, "#252c3d");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("gallery edits remain live in the separated preview and reset preserves the selected case", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.goto(`${base}gallery/index.html`);
    const preview = page.getByRole("region", { name: "Live preview", exact: true });
    await preview.getByLabel("Long Text", { exact: true }).fill("Live edit from the example");
    await preview.getByLabel("Long Text", { exact: true }).blur();
    await expect(page.locator("[data-gallery-data]")).toContainText("Live edit from the example");
    await page.getByRole("tab", { name: "Metadata", exact: true }).click();
    await page.getByLabel("Field label", { exact: true }).fill("My field");
    await page.getByLabel("Field label", { exact: true }).blur();
    await expect(preview.getByLabel("My field", { exact: true })).toHaveValue("Live edit from the example");
    await page.getByRole("button", { name: "Reset Case", exact: true }).click();
    await expect(preview.getByLabel("Long Text", { exact: true })).toHaveValue(/Line 1/);
    await page.getByRole("button", { name: "Graph display", exact: true }).click();
    await expect(preview.locator("[data-graph-node]")).toContainText("Guided step");
    await page.reload();
    await expect(preview.locator("[data-graph-node]")).toContainText("Guided step");
    await page.getByRole("button", { name: "Text area", exact: true }).click();
    await page.getByRole("searchbox", { name: "Filter attributes", exact: true }).fill("TextArea");
    await expect(page.locator("[data-gallery-case]")).toHaveCount(2);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("panels assign real results and submit review callbacks on desktop and mobile", async () => {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    try {
      await page.goto(`${base}panels/index.html`);
      const headerLines = await page.getByRole("columnheader", { name: "Select", exact: true }).evaluate(element => {
        const range = document.createRange(); range.selectNodeContents(element); return range.getClientRects().length;
      });
      assert.equal(headerLines, 1, "the selection column label must remain on one line");
      if (width === 390) {
        await page.getByRole("button", { name: "Find & assign", exact: true }).click();
        await expect(page.getByRole("button", { name: "Assign selected asset", exact: true })).toBeInViewport();
      }
      await page.getByRole("textbox", { name: "Find assets", exact: true }).fill("pump");
      await page.getByRole("textbox", { name: "Find assets", exact: true }).blur();
      await expect(page.getByRole("row", { name: /Pump housing/ })).toHaveCount(1);
      await page.getByRole("row", { name: /Pump housing/ }).getByRole("checkbox").check();
      await page.getByRole("button", { name: "Assign selected asset", exact: true }).click();
      await expect(page.locator('[data-assignment="review"]')).toHaveText("Pump housing");
      await expect(page.locator('[data-assignment="archive"]')).toHaveText("No asset assigned");
      await page.getByRole("button", { name: "Write a note", exact: true }).click();
      await page.getByRole("textbox", { name: "Note", exact: true }).fill("A note from the UI");
      await page.getByRole("textbox", { name: "Note", exact: true }).blur();
      await page.getByRole("button", { name: "Submit note", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Receipt", exact: true })).toHaveValue("Note received: A note from the UI");
      await page.getByRole("button", { name: "Reset demo", exact: true }).click();
      await expect(page.locator('[data-assignment="review"]')).toHaveText("No asset assigned");
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
});

test("multiple workspaces retain separate edits and undo histories", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  try {
    await page.addInitScript(() => {
      localStorage.setItem("flowgraph.viewport.v1:examples:v2:review", JSON.stringify({ documentId: "asset-board", viewport: { x: 99, y: 30, scale: .9 } }));
    });
    await page.goto(`${base}workbench/index.html`);
    const review = page.locator('[data-instance="review"]');
    const comparison = page.locator('[data-instance="comparison"]');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(review.locator(".fg-viewport")).toHaveCSS("transform", "matrix(0.9, 0, 0, 0.9, 99, 30)");
    await review.getByRole("button", { name: "Try an edit", exact: true }).click();
    await expect(review.locator("[data-instance-asset]")).toHaveText("Valve assembly · edited");
    await expect(comparison.locator("[data-instance-asset]")).toHaveText("Valve assembly");
    await comparison.getByRole("button", { name: "Try an edit", exact: true }).click();
    await review.locator('[data-instance-action="undo"]').click();
    await expect(review.locator("[data-instance-asset]")).toHaveText("Valve assembly");
    await expect(comparison.locator("[data-instance-asset]")).toHaveText("Valve assembly · edited");
  } finally { await page.close(); }
});
