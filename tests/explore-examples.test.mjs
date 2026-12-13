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
  ["playground", "Graph playground"],
  ["gallery", "Control gallery"],
  ["panels", "Asset assignment"],
  ["workbench", "Multiple workspaces"],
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

test("asset assignment retains tab inputs and shows undoable results on desktop and mobile", async () => {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.goto(`${base}panels/index.html`);
      const headerLines = await page.getByRole("columnheader", { name: "Select", exact: true }).evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects().length;
      });
      assert.equal(headerLines, 1, "the selection column label must remain on one line");
      if (width === 390) {
        await page.getByRole("button", { name: "Find & assign", exact: true }).click();
        await expect(page.getByRole("button", { name: "Assign selected asset", exact: true })).toBeInViewport();
      }
      await expect(page.getByRole("button", { name: "Assign selected asset", exact: true })).toBeDisabled();
      await page
        .getByRole("row", { name: /Valve assembly/ })
        .getByRole("checkbox")
        .check();
      await page
        .getByRole("row", { name: /Pump housing/ })
        .getByRole("checkbox")
        .check();
      await expect(page.getByRole("button", { name: "Assign selected asset", exact: true })).toBeDisabled();
      await page
        .getByRole("row", { name: /Valve assembly/ })
        .getByRole("checkbox")
        .uncheck();
      await page.getByRole("textbox", { name: "Find assets", exact: true }).fill("pump");
      await page.getByRole("textbox", { name: "Find assets", exact: true }).blur();
      await expect(page.getByRole("row", { name: /Pump housing/ })).toHaveCount(1);
      await page
        .getByRole("row", { name: /Pump housing/ })
        .getByRole("checkbox")
        .check();
      await page.getByRole("button", { name: "Write a note", exact: true }).click();
      await page.getByRole("textbox", { name: "Note", exact: true }).fill("A note from the UI");
      await page.getByRole("textbox", { name: "Note", exact: true }).blur();
      await page.getByRole("tab", { name: "Matching assets", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Find assets", exact: true })).toHaveValue("pump");
      await expect(page.getByRole("row", { name: /Pump housing/ }).getByRole("checkbox")).toBeChecked();
      await page.getByRole("button", { name: "Assign selected asset", exact: true }).click();
      await expect(page.locator('[data-assignment="review"]')).toHaveText("Pump housing");
      await expect(page.locator('[data-assignment="archive"]')).toHaveText("No asset assigned");
      await expect(page.getByRole("textbox", { name: "Assignment receipt", exact: true })).toHaveValue(
        "Pump housing assigned to Review station.",
      );
      await expect(page.locator("#assignment-status")).toHaveText("Pump housing is assigned to Review station.");
      await page.getByRole("button", { name: "Write a note", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Note", exact: true })).toHaveValue("A note from the UI");
      await page.getByRole("button", { name: "Submit note", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Receipt", exact: true })).toHaveValue("Note received: A note from the UI");
      await page.getByRole("button", { name: "Find & assign", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Assignment receipt", exact: true })).toHaveValue(
        "Pump housing assigned to Review station.",
      );
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await expect(page.locator('[data-assignment="review"]')).toHaveText("No asset assigned");
      await page.getByRole("button", { name: "Redo", exact: true }).click();
      await expect(page.locator('[data-assignment="review"]')).toHaveText("Pump housing");
      await page.getByRole("button", { name: "Write a note", exact: true }).click();
      await page.locator('[data-station="archive"]').click();
      await expect(page.getByRole("row", { name: /Pump housing/ })).toHaveCount(1);
      await page
        .getByRole("row", { name: /Pump housing/ })
        .getByRole("checkbox")
        .check();
      await page.getByRole("button", { name: "Assign selected asset", exact: true }).click();
      await expect(page.locator('[data-assignment="archive"]')).toHaveText("Pump housing");
      await expect(page.getByRole("textbox", { name: "Assignment receipt", exact: true })).toHaveValue(
        "Pump housing assigned to Archive station.",
      );
      await page.getByRole("button", { name: "Reset demo", exact: true }).click();
      await expect(page.locator('[data-assignment="review"]')).toHaveText("No asset assigned");
      await expect(page.locator('[data-assignment="archive"]')).toHaveText("No asset assigned");
      await expect(page.getByRole("textbox", { name: "Find assets", exact: true })).toHaveValue("");
      await expect(page.getByRole("textbox", { name: "Assignment receipt", exact: true })).toHaveValue("");
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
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

test("multiple workspaces keep port icons inside side rails and disclose external labels independently", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const workspaces = ["review", "comparison"].map(id => page.locator(`[data-instance="${id}"]`));
  const nodes = workspace => workspace.locator("[data-graph-node]");
  const primary = workspace => workspace.locator('[data-graph-node][data-node-id="review"]');
  const authoringState = async workspace => ({
    nodes: await nodes(workspace).evaluateAll(cards => cards.map(card => ({
      id: card.dataset.nodeId, position: card.style.transform,
      title: card.querySelector("[data-node-title]").textContent,
      selected: card.classList.contains("is-selected"), marked: card.classList.contains("is-marked")
    }))),
    inspectorTargets: await workspace.locator("[data-inspector-target]").evaluateAll(elements => elements.map(element => element.dataset.inspectorTarget)),
    undoDisabled: await workspace.locator('[data-instance-action="undo"]').isDisabled()
  });
  const icons = card => card.locator("[data-port-id]").evaluateAll(elements => elements.map(element => {
    const box = element.getBoundingClientRect(), owner = element.closest("[data-graph-node]").getBoundingClientRect();
    return { id: element.dataset.portId, x: box.x - owner.x, y: box.y - owner.y, width: box.width, height: box.height };
  }));
  const assertStableIcons = (before, after) => {
    assert.deepEqual(after.map(icon => icon.id), before.map(icon => icon.id));
    after.forEach((icon, index) => {
      for (const key of ["x", "y", "width", "height"]) assert.ok(Math.abs(icon[key] - before[index][key]) <= 1, `${icon.id} ${key} stays fixed while revealing a label`);
    });
  };
  const assertRailLayout = async workspace => {
    const cards = await nodes(workspace).evaluateAll(elements => elements.map(card => {
      const rect = element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height }; };
      const main = card.querySelector(".fg-node-main");
      return {
        id: card.dataset.nodeId, card: rect(card), header: rect(card.querySelector(".fg-node-header")), main: main.checkVisibility() ? rect(main) : null,
        rows: [...card.querySelectorAll(".fg-port-row")].map(row => {
          const icon = row.querySelector("[data-port-id]"), label = [...row.querySelectorAll(".fg-port-label-short,.fg-port-label-full")].find(element => element.checkVisibility());
          return { id: icon.dataset.portId, direction: icon.dataset.portDirection, icon: rect(icon), rail: rect(row.closest(".fg-inputs,.fg-outputs")), label: label ? rect(label) : null,
            short: row.querySelector(".fg-port-label-short").textContent, full: row.querySelector(".fg-port-label-full").textContent,
            iconText: icon.textContent.trim(), glyph: getComputedStyle(icon, "::before").content, accessible: icon.getAttribute("aria-label") };
        })
      };
    }));
    const intersects = (left, right) => Math.min(left.right, right.right) - Math.max(left.left, right.left) > 1 && Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) > 1;
    for (const card of cards) for (const row of card.rows) {
      const message = `${card.id}/${row.id}`;
      assert.equal(row.short, `${Array.from(row.full)[0]}..`, `${message} uses its first character and two dots`);
      assert.equal(row.iconText, "", `${message} separates its label from its icon`);
      assert.ok(["none", "normal"].includes(row.glyph), `${message} uses a plain circle without an output chevron`);
      assert.ok(row.accessible.includes(row.full), `${message} retains its full accessible name`);
      assert.ok(Math.abs(row.icon.width - row.icon.height) <= 1, `${message} retains a circular icon`);
      for (const bounds of [card.card, row.rail]) assert.ok(row.icon.left >= bounds.left - 1 && row.icon.right <= bounds.right + 1 && row.icon.top >= bounds.top - 1 && row.icon.bottom <= bounds.bottom + 1, `${message} icon stays inside its card and rail`);
      assert.equal(intersects(row.icon, card.header), false, `${message} leaves the title and identity clear`);
      if (card.main) assert.equal(intersects(row.icon, card.main), false, `${message} leaves the node content clear`);
      assert.ok(row.label, `${message} has a visible label`);
      assert.ok(Math.abs((row.label.top + row.label.bottom) / 2 - (row.icon.top + row.icon.bottom) / 2) <= 1, `${message} label centers on its port`);
      if (row.direction === "input") assert.ok(row.label.right <= card.card.left + 1, `${message} labels the left rail outside the card`);
      else assert.ok(row.label.left >= card.card.right - 1, `${message} labels the right rail outside the card`);
    }
  };
  try {
    await page.goto(`${base}workbench/index.html`);
    for (const workspace of workspaces) await expect(nodes(workspace)).toHaveCount(3);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const workspace of workspaces) {
      await expect(primary(workspace).locator(".fg-node-subtitle")).toBeHidden();
      await expect(workspace.locator(".fg-inputs .fg-port-label-full")).toHaveText(["Asset", "Review", "Entry"]);
      await expect(workspace.locator(".fg-inputs .fg-port-label-short")).toHaveText(["A..", "R..", "E.."]);
      await expect(workspace.getByRole("textbox", { name: "Summary", exact: true })).toHaveValue("Inspect the supporting evidence");
    }
    const initial = await Promise.all(workspaces.map(authoringState));
    assert.ok(initial.every(state => state.undoDisabled), "both real examples begin without authored history");
    for (const [index, workspace] of workspaces.entries()) {
      const card = primary(workspace), toggle = card.locator("[data-node-port-toggle]");
      await card.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await expect(card).toHaveAttribute("data-ports-expanded", "false");
      await assertRailLayout(workspace);
      for (const rail of ["fg-inputs", "fg-outputs"]) {
        const row = card.locator(`.${rail} .fg-port-row`).first(), short = row.locator(".fg-port-label-short"), full = row.locator(".fg-port-label-full");
        const beforeHover = await icons(card);
        await expect(short).toBeVisible(); await expect(full).toBeHidden();
        const shortBounds = await short.boundingBox();
        assert.ok(shortBounds);
        await page.mouse.move(shortBounds.x + shortBounds.width / 2, shortBounds.y + shortBounds.height / 2);
        await expect(full).toBeVisible(); assertStableIcons(beforeHover, await icons(card));
        await page.mouse.move(0, 0);
        await row.locator("[data-port-id]").focus();
        await expect(full).toBeVisible(); assertStableIcons(beforeHover, await icons(card));
        await toggle.focus();
      }
      await toggle.focus(); await toggle.press("Enter");
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(card).toHaveAttribute("data-ports-expanded", "true");
      assert.equal(await card.locator(".fg-port-label-full").evaluateAll(labels => labels.every(label => label.checkVisibility())), true, "one header control expands every input and output label");
      await expect(primary(workspaces[1 - index])).toHaveAttribute("data-ports-expanded", "false");
      await assertRailLayout(workspace);
      await toggle.press("Space");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(card).toHaveAttribute("data-ports-expanded", "false");
      assert.equal(await card.locator(".fg-port-label-full").evaluateAll(labels => labels.every(label => !label.checkVisibility())), true, "keyboard folding restores abbreviated labels");
    }
    assert.deepEqual(await Promise.all(workspaces.map(authoringState)), initial, "hover, focus and disclosure preserve authored positions, selection and independent histories");
    const review = workspaces[0], comparison = workspaces[1];
    await primary(review).locator("[data-node-port-toggle]").click();
    await review.getByRole("button", { name: "Try an edit", exact: true }).click();
    await expect(review.locator("[data-instance-asset]")).toHaveText("Valve assembly · edited");
    await expect(primary(review)).toHaveAttribute("data-ports-expanded", "true");
    await expect(primary(comparison)).toHaveAttribute("data-ports-expanded", "false");
    await review.locator('[data-instance-action="undo"]').click();
    await expect(review.locator("[data-instance-asset]")).toHaveText("Valve assembly");
    await expect(primary(review)).toHaveAttribute("data-ports-expanded", "true");
    await review.getByRole("button", { name: "Fit graph", exact: true }).click();
    await expect.poll(() => review.locator(".fg-graph-surface").evaluate(surface => {
      const bounds = surface.getBoundingClientRect();
      const labels = [...surface.querySelectorAll(".fg-port-label-short,.fg-port-label-full")].filter(label => label.checkVisibility());
      return labels.length > 0 && labels.every(label => { const box = label.getBoundingClientRect(); return box.left >= bounds.left - 1 && box.right <= bounds.right + 1 && box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1; });
    })).toBe(true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
