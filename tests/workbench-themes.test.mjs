import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { parseWorkbenchTheme } from "@flowgraph/editor/workbench";
import { center, routeMetrics, routingFixture, workbenchPage } from "./helpers/workbench-page.mjs";

const theme = {
  version: 1,
  id: "midnight",
  label: "Midnight",
  base: "dark",
  colors: {
    "editor.foreground": "#ddeeff",
    "canvas.background": "#112233",
    "panel.background": "#223344",
    "input.background": "#314153",
    "input.foreground": "#e4f2ff",
    "node.background": "#344455",
    "node.foreground": "#e1edff",
  },
  typography: { fontFamily: "monospace", fontSize: 24 },
};

function inspectorFixture() {
  const fixture = routingFixture();
  fixture.schema.fields = [
    {
      id: "note",
      label: "Note",
      binding: ["values", "note"],
      control: "text",
      value: { type: "string" },
    },
  ];
  fixture.document.values.note = "Keep this value";
  fixture.schema.panels.push({ id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "right" });
  return fixture;
}

/** Checks painted caption bounds and outlines against visible node cards.
 * @param {import("@playwright/test").Page} page Mounted consumer page.
 * @returns {Promise<boolean>} Whether every painted caption clears the cards.
 */
async function captionsClear(page) {
  return page.locator("[data-connection-caption]").evaluateAll((captions) =>
    captions.every((caption) => {
      if (!caption.textContent) {
        return true;
      }
      const box = caption.getBoundingClientRect();
      const outline = parseFloat(getComputedStyle(caption).strokeWidth) / 2;
      return [...caption.getRootNode().querySelectorAll("[data-node-id]")].every((node) => {
        const card = node.getBoundingClientRect();
        return (
          box.right + outline <= card.left ||
          box.left - outline >= card.right ||
          box.bottom + outline <= card.top ||
          box.top - outline >= card.bottom
        );
      });
    }),
  );
}

/** Protects whole-editor theme selection as visual state, independent of flow edits and undo history. */
test("the theme chooser updates graph, controls and typography without authoring a change", async (t) => {
  // Arrange: the consumer supplies a separate theme and an editable flow.
  const fixture = inspectorFixture();
  const page = await workbenchPage(t, fixture, { themes: [theme] });
  const input = page.getByRole("textbox", { name: "Note", exact: true });
  await input.fill("An authored change");
  await input.blur();
  const before = await page.evaluate(() => window.workspace.model.document);

  // Act: select a registered theme through the existing options menu.
  await page.locator('summary[aria-label="Workspace Options"]').click();
  await page.getByLabel("Color theme", { exact: true }).selectOption("midnight");

  // Assert: visible controls and graph share the theme, while the original edit remains undoable.
  await expect(input).toHaveCSS("background-color", "rgb(49, 65, 83)");
  await expect(input).toHaveCSS("color", "rgb(228, 242, 255)");
  await expect(page.locator('[data-node-id="b"]')).toHaveCSS("color", "rgb(225, 237, 255)");
  assert.equal(await page.evaluate(() => window.workspace.themeId), "midnight");
  assert.equal(await page.evaluate(() => window.workspace.uiSnapshot.themeId), "midnight");
  assert.deepEqual(await page.evaluate(() => window.workspace.model.document), before);
  await page.evaluate(() => window.workspace.model.undo());
  await expect(input).toHaveValue("Keep this value");
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);

  // Explicit palettes supply readable toolbar text while retaining host geometry.
  await page.evaluate(() => {
    window.workspace.root.style.color = "#010203";
    window.workspace.root.style.setProperty("--radius-md", "23px");
    window.workspace.setTheme("dark");
  });
  const darkText = await input.evaluate((element) => getComputedStyle(element).color);
  assert.notEqual(darkText, "rgb(1, 2, 3)");
  await expect(page.locator('summary[aria-label="Workspace Options"]')).toHaveCSS("color", darkText);
  assert.equal(
    await page.evaluate(() => getComputedStyle(window.workspace.root).getPropertyValue("--radius-md").trim()),
    "23px",
  );
});

/** Protects geometry invalidation when a theme changes the fonts used to measure ports, cards and captions. */
test("typography changes remeasure painted graph attachments and retain schema accents", async (t) => {
  // Arrange: compare font sizes against an explicit base with an intentional semantic node accent.
  const fixture = routingFixture();
  fixture.schema.nodes.push({ ...structuredClone(fixture.schema.nodes[0]), type: "semantic", appearance: { color: "#d4a857" } });
  fixture.document.nodes[0].type = "semantic";
  const largeType = { ...theme, typography: { fontFamily: "system-ui", fontSize: 32 } };
  const page = await workbenchPage(t, fixture, { themes: [largeType], defaultThemeId: "light" });
  await page.evaluate(() => {
    const edge = { kind: "connection", id: "edge" };
    window.workspace.model.select({ targets: [edge], primary: edge });
  });
  const title = page.locator('[data-node-id="a"] [data-node-title]');
  const original = await title.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  const before = await page.evaluate(() => ({
    document: window.workspace.model.document,
    viewport: window.workspace.graphSnapshot.viewport,
    selection: window.workspace.model.selection,
  }));

  // Act: change the font family and reference size without changing the schema.
  await page.evaluate(() => window.workspace.setTheme("midnight"));

  // Assert: actual text scales and the repainted route still meets its endpoints.
  await expect.poll(() => title.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeCloseTo(original * 2);
  await expect(title).toHaveCSS("font-family", "system-ui");
  await expect.poll(async () => (await routeMetrics(page)).attached).toBe(true);
  const actual = await page.evaluate(() => ({
    document: window.workspace.model.document,
    viewport: window.workspace.graphSnapshot.viewport,
    selection: window.workspace.model.selection,
    accent: getComputedStyle(window.workspace.root.shadowRoot.querySelector('[data-node-id="a"]'))
      .getPropertyValue("--fg-node-accent")
      .trim(),
  }));
  assert.deepEqual(actual.document, before.document);
  assert.deepEqual(actual.viewport, before.viewport);
  assert.deepEqual(actual.selection, before.selection);
  assert.equal(actual.accent, "#d4a857");
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
  assert.equal(await captionsClear(page), true, "painted captions and their outline must clear cards at larger sizes");
});

/** Protects caption clearance during card previews beyond the route's ordinary obstacle margin. */
test("enlarged captions refit while a third card is dragged into their painted area", async (t) => {
  // Arrange: the elevated marker leaves its caption above the route's ordinary clearance band.
  const fixture = routingFixture();
  fixture.document.nodes[0].position.y = 600;
  fixture.document.nodes[1].position.y = 600;
  fixture.document.nodes[2].position = { x: 450, y: 80 };
  fixture.document.connections[0].position = { x: 500, y: 400 };
  const largeType = { ...theme, typography: { fontFamily: "system-ui", fontSize: 64 } };
  const page = await workbenchPage(t, fixture, { themes: [largeType], defaultThemeId: "midnight" });
  await page.evaluate(() => {
    const edge = { kind: "connection", id: "edge" };
    window.workspace.model.select({ targets: [edge], primary: edge });
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const caption = page.locator("[data-connection-caption]");
  assert.ok(await caption.textContent(), "the starting route has a visible caption");
  const box = await caption.boundingBox();
  const blocker = page.locator('[data-node-id="blocker"]');
  const card = await blocker.boundingBox();
  const origin = await center(blocker.locator("[data-node-title]"));
  const before = await page.evaluate(() => window.workspace.model.document);

  // Act: hold the unrelated card over the caption, outside the route's ordinary clearance band.
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(
    origin.x + box.x + box.width / 2 - card.x - card.width / 2,
    origin.y + box.y + 5 - card.y - card.height,
    { steps: 10 },
  );

  // Assert: text clears the held card before any authored edit commits.
  const held = await blocker.boundingBox();
  const route = await page.locator("[data-edge-path]").boundingBox();
  assert.ok(held.y + held.height > box.y);
  assert.ok(held.y + held.height < route.y - 24);
  await expect.poll(() => captionsClear(page)).toBe(true);
  assert.deepEqual(await page.evaluate(() => window.workspace.model.document), before);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(caption).not.toBeEmpty();
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects active graph gestures when an unrelated host font finishes loading in the shared document. */
test("font loading preserves an active node drag through its committed move", async (t) => {
  // Arrange: the mounted graph shares a document-wide font set with its host.
  const page = await workbenchPage(t, routingFixture(), { themes: [theme], defaultThemeId: "midnight" });
  const origin = await center(page.locator('[data-node-id="a"] [data-node-title]'));
  const before = await page.evaluate(() => ({
    position: window.workspace.model.document.nodes[0].position,
    scale: window.workspace.graphSnapshot.viewport.scale,
  }));

  // Act: load a host-only font while the drag has a live pointer projection.
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + 30, origin.y + 35, { steps: 3 });
  await page.evaluate(async () => {
    const loaded = new Promise((resolve) => document.fonts.addEventListener("loadingdone", resolve, { once: true }));
    const face = new FontFace(
      "HostOnly",
      ['local("Arial")', 'local("Liberation Sans")', 'local("DejaVu Sans")', 'local("FreeSans")', 'local("Noto Sans")'].join(
        ", ",
      ),
    );
    document.fonts.add(face);
    await face.load();
    await loaded;
  });
  await page.mouse.move(origin.x + 70, origin.y + 85, { steps: 3 });
  await page.mouse.up();

  // Assert: the whole gesture commits once and stays undoable.
  const after = await page.evaluate(() => window.workspace.model.document.nodes[0].position);
  assert.ok(Math.abs(after.x - before.position.x - 70 / before.scale) < 1);
  assert.ok(Math.abs(after.y - before.position.y - 85 / before.scale) < 1);
  await page.evaluate(() => window.workspace.model.undo());
  assert.deepEqual(await page.evaluate(() => window.workspace.model.document.nodes[0].position), before.position);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects scoped selection persistence and restoration of the host/system styling layer. */
test("theme choices remain instance-scoped, survive remounts and return to current host styling", async (t) => {
  // Arrange: two mounts share definitions but have separate storage scopes.
  const page = await workbenchPage(t, inspectorFixture());
  await page.evaluate(async (theme) => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    window.themeFixture = { schema: window.workspace.model.schema, document: window.workspace.model.document };
    window.workspace.dispose();
    window.mountThemed = (key = "first", defaultThemeId = "system", initialUi) =>
      mountWorkbench(document.getElementById("editor"), {
        ...window.themeFixture,
        themes: [theme],
        storage: localStorage,
        storageKey: key,
        defaultThemeId,
        initialUi,
      });
    window.workspace = window.mountThemed();
    const sibling = document.createElement("div");
    sibling.style.cssText = "height:400px;width:650px";
    document.body.append(sibling);
    window.sibling = mountWorkbench(sibling, {
      ...window.themeFixture,
      themes: [theme],
      storage: localStorage,
      storageKey: "second",
    });
    window.workspace.root.style.setProperty("--field-bg", "#abcdef");
    window.workspace.setTheme("midnight");
  }, theme);

  // Act: remount the same instance and then select the system/host palette.
  assert.equal(await page.evaluate(() => window.sibling.themeId), "system");
  const siblingInput = page.locator(".flowgraph-workbench").last().getByRole("textbox", { name: "Note", exact: true });
  await page.emulateMedia({ colorScheme: "light" });
  const systemLight = await siblingInput.evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => siblingInput.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(systemLight);
  await expect(page.locator("#editor").getByRole("textbox", { name: "Note", exact: true })).toHaveCSS(
    "background-color",
    "rgb(49, 65, 83)",
  );
  await page.evaluate(() => {
    window.workspace.dispose();
    window.workspace = window.mountThemed();
  });
  assert.equal(await page.evaluate(() => window.workspace.themeId), "midnight");
  await page.evaluate(() => {
    window.workspace.root.style.setProperty("--field-bg", "#abcdef");
    window.workspace.setTheme("system");
  });

  // Assert: returning to system exposes the host's current styling and preserves the other mount.
  await expect(page.locator("#editor").getByRole("textbox", { name: "Note", exact: true })).toHaveCSS(
    "background-color",
    "rgb(171, 205, 239)",
  );
  assert.equal(await page.evaluate(() => window.sibling.themeId), "system");
  await page.evaluate(() => {
    window.workspace.dispose();
    localStorage.setItem("flowgraph.workbench.v1:first", JSON.stringify({ themeId: "removed-theme" }));
    window.workspace = window.mountThemed("first", "dark");
    window.sibling.dispose();
  });
  assert.equal(await page.evaluate(() => window.workspace.themeId), "dark");
  await page.evaluate(() => {
    window.workspace.dispose();
    window.workspace = window.mountThemed("first", "light", { themeId: "midnight" });
  });
  assert.equal(await page.evaluate(() => window.workspace.themeId), "midnight");
});

/** Protects the versioned theme input boundary and rejection before a failed mount changes host content. */
test("invalid theme definitions and unknown selections fail without changing the mounted editor", async (t) => {
  // Arrange: callers can parse detached JSON without introducing a schema/document wire kind.
  const original = structuredClone(theme);
  const parsed = parseWorkbenchTheme(original);
  original.colors["canvas.background"] = "#ffffff";
  assert.equal(parsed.colors["canvas.background"], "#112233");
  const page = await workbenchPage(t, inspectorFixture(), { themes: [theme] });

  // Act and assert: reject malformed definitions through the supported parser.
  for (const invalid of [
    { ...theme, version: 2 },
    { ...theme, colors: { "canvas.background": "url(https://example.invalid/image)" } },
    { ...theme, typography: { fontFamily: "sans-serif; color: red" } },
  ]) {
    assert.throws(() => parseWorkbenchTheme(invalid), TypeError);
  }
  const rejected = await page.evaluate(async (theme) => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    const host = document.createElement("div");
    host.append(document.createElement("span"));
    document.body.append(host);
    const fixture = { schema: window.workspace.model.schema, document: window.workspace.model.document };
    const errors = [];
    for (const options of [{ themes: [theme, theme] }, { defaultThemeId: "unknown" }]) {
      try {
        mountWorkbench(host, { ...fixture, ...options });
      } catch (error) {
        errors.push(error.name);
      }
    }
    try {
      window.workspace.setTheme("unknown");
    } catch (error) {
      errors.push(error.name);
    }
    return { errors, children: host.children.length, id: window.workspace.themeId, history: window.workspace.model.canUndo };
  }, theme);
  assert.deepEqual(rejected, { errors: ["RangeError", "RangeError", "RangeError"], children: 1, id: "system", history: false });
});
