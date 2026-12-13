import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./http-server.mjs";

const hostPanel = (page, id, host = "one") => page.locator(`#${host} [data-panel-id="${id}"]`);
const closeTo = (actual, expected, message) =>
  assert.ok(Math.abs(actual - expected) <= 2, `${message}: ${actual} vs ${expected}`);

/** Exercises the installed artifact in a real browser with fresh state for each scenario. */
export async function verifyWorkbenchBrowser(parent, consumer) {
  const server = await serveConsumer(consumer);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    async function scenario(name, verify) {
      await parent.test(name, async () => {
        const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
        const errors = [];
        const page = await context.newPage();
        page.on("pageerror", (error) => errors.push(error.message));
        try {
          await page.goto(server.url);
          await page.waitForFunction(() => window.workbenchReady);
          await verify(page);
          assert.deepEqual(errors, [], "browser errors");
        } finally {
          await context.close();
        }
      });
    }

    /** External edits and selection update views without refresh and events retire independently. */
    await scenario("external edits and selection update views without refresh and events retire independently", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => {
        window.changeEvents = [];
        const callback = (change) => changeEvents.push(change.reason);
        const firstAbort = new AbortController();
        first.on("change", callback, firstAbort.signal);
        first.on("change", callback);
        firstAbort.abort();
        first.model.select({ targets: [{ kind: "node", id: "a" }], primary: { kind: "node", id: "a" } });
        first.model.transact("External label", (draft) => draft.set({ kind: "node", id: "a" }, ["label"], "External update"));
      });
      // Assert.
      await expect(page.locator('#one [data-node-id="a"] [data-node-title]')).toHaveText("External update");
      await expect(page.locator('#one [data-panel-id="properties"] [data-inspector-field="label"] input')).toHaveValue(
        "External update",
      );
      assert.deepEqual(await page.evaluate(() => changeEvents), ["selection", "transaction"]);
      await page.evaluate(() => first.model.undo());
      await expect(page.locator('#one [data-node-id="a"] [data-node-title]')).not.toHaveText("External update");
      assert.deepEqual(
        await page.evaluate(() => {
          const delivered = [];
          first.on("ui", () => first.dispose());
          first.on("ui", () => delivered.push("retired"));
          first.setPreferences({ reduceMotion: true });
          return { delivered, connected: first.root.isConnected };
        }),
        { delivered: [], connected: false },
      );
    });

    /** Registered host commands dispatch declared shortcuts and preserve native text editing. */
    await scenario("registered host commands dispatch declared shortcuts and preserve native text editing", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        window.exportCalls = 0;
        first.commands.register({ id: "app.export", label: "Export", shortcut: ["Mod+E"], run: () => exportCalls++ });
        first.root.focus();
      });
      // Act.
      await page.keyboard.press("Control+e");
      // Assert.
      assert.equal(await page.evaluate(() => exportCalls), 1);
      await page.locator('#one [data-panel-id="outline"] input').first().focus();
      await page.keyboard.press("Control+e");
      assert.equal(await page.evaluate(() => exportCalls), 1);
      assert.equal(await page.evaluate(() => first.commands.execute("missing")), false);
    });

    /** Host panel renderers receive model, visibility, preferences and feedback with owned disposal. */
    await scenario(
      "host panel renderers receive model, visibility, preferences and feedback with owned disposal",
      async (page) => {
        // Arrange.
        // Act.
        const result = await page.evaluate(async () => {
          const host = document.createElement("div");
          host.style.height = "400px";
          document.body.append(host);
          let created = 0,
            disposed = 0,
            visible = true,
            state,
            nextSchema;
          const instance = mountWorkbench(host, {
            schema: { ...shellSchema, panels: [{ id: "host", title: "Host", kind: "builtin", role: "console" }] },
            document: shellDocument,
            documentOptions: {
              policy: {
                evaluate: (proposal) => ({ kind: "accept", document: proposal.proposed, schema: nextSchema ?? proposal.schema }),
              },
            },
            panelRenderers: [
              {
                key: "app:host",
                matches: (def) => def.id === "host",
                create(body) {
                  created++;
                  return {
                    update(ctx) {
                      state = {
                        name: ctx.model.document.values.name,
                        rows: ctx.preferences.listVisibleRows,
                        annotations: ctx.annotations.length,
                        diagnostics: ctx.diagnostics.length,
                      };
                      body.textContent = JSON.stringify(state);
                    },
                    setVisible(value) {
                      visible = value;
                    },
                    layout() {},
                    dispose() {
                      disposed++;
                    },
                  };
                },
              },
            ],
          });
          const noGraph = instance.graph === null && !instance.commands.execute("graph.fit");
          instance.model.transact("External", (draft) => draft.set({ kind: "document" }, ["values", "name"], "Changed"));
          await Promise.resolve();
          instance.setPreferences({ listVisibleRows: 8 });
          instance.setPanelVisible("host", false);
          instance.setAnnotations([{ target: { kind: "document" }, label: "Seen" }]);
          instance.setDiagnostics([{ code: "sample", message: "Check", severity: "warning" }]);
          const feedback = { ...state };
          nextSchema = { ...instance.model.schema, panels: [] };
          instance.model.transact("Remove host panel", (draft) => draft.set({ kind: "document" }, ["values", "removed"], true));
          await Promise.resolve();
          const removedAutomatically = disposed === 1 && Object.keys(instance.uiSnapshot.panels).length === 0;
          instance.dispose();
          instance.dispose();
          host.remove();
          return { created, disposed, visible, feedback, noGraph, removedAutomatically };
        });
        // Assert.
        assert.deepEqual(result, {
          created: 1,
          disposed: 1,
          visible: false,
          feedback: { name: "Changed", rows: 8, annotations: 1, diagnostics: 1 },
          noGraph: true,
          removedAutomatically: true,
        });
      },
    );

    /** Mounts schema-defined panels with isolated DOM, styles, models and arbitrary identities. */
    await scenario("mounts schema-defined panels with isolated DOM, styles, models and arbitrary identities", async (page) => {
      // Arrange.
      const before = await page.locator("#host-control").evaluate((element) => getComputedStyle(element).backgroundColor);
      // Act.
      const result = await page.evaluate(() => {
        first.setPanelVisible("assets", false);
        first.setPreferences({ reduceMotion: true });
        first.model.transact("Local", (draft) => draft.set({ kind: "document" }, ["values", "local"], true));
        first.refresh();
        const copy = first.uiSnapshot;
        copy.panels.properties.visible = false;
        first.setPanelVisible("__proto__", true);
        first.setPanelVisible('unsafe"]<id>', true);
        const ids = (instance) => [...instance.root.shadowRoot.querySelectorAll("[id]")].map((element) => element.id);
        const oneIds = ids(first),
          twoIds = ids(second);
        return {
          firstAssets: first.uiSnapshot.panels.assets.visible,
          secondAssets: second.uiSnapshot.panels.assets.visible,
          secondMotion: second.uiSnapshot.preferences.reduceMotion,
          secondLocal: second.model.snapshot.document.values.local,
          retained: first.uiSnapshot.panels.properties.visible,
          reserved: first.uiSnapshot.panels.__proto__.visible,
          unsafe: first.uiSnapshot.panels['unsafe"]<id>'].visible,
          injectedImages: first.root.shadowRoot.querySelectorAll("img").length,
          compromised: window.compromised === true,
          duplicateIds: new Set([...oneIds, ...twoIds]).size !== oneIds.length + twoIds.length,
        };
      });
      // Assert.
      assert.deepEqual(result, {
        firstAssets: false,
        secondAssets: true,
        secondMotion: false,
        secondLocal: undefined,
        retained: true,
        reserved: true,
        unsafe: true,
        injectedImages: 0,
        compromised: false,
        duplicateIds: false,
      });
      assert.equal(await page.locator("#host-control").evaluate((element) => getComputedStyle(element).backgroundColor), before);
      await page.addStyleTag({
        content: "section { width: 7px !important; } button { background: rgb(255,0,0) !important; height: 7px !important; }",
      });
      const shellButton = page.locator("#one button").first();
      assert.notEqual(await shellButton.evaluate((element) => getComputedStyle(element).backgroundColor), "rgb(255, 0, 0)");
      assert.ok((await hostPanel(page, "outline").boundingBox()).width > 7);
    });

    /** Docked strips partition space exactly and track container width above 860 pixels. */
    await scenario("docked strips partition space exactly and track container width above 860 pixels", async (page) => {
      // Arrange.
      for (const width of [1241, 1240, 1100, 861, 1400]) {
        await page.evaluate((value) => {
          document.getElementById("one").style.width = value + "px";
        }, width);
        await page.waitForFunction(
          (value) => !first.uiSnapshot.compact && Math.abs(first.root.getBoundingClientRect().width - value) < 1,
          width,
        );
        await expect
          .poll(async () => {
            const a = await hostPanel(page, "outline").boundingBox();
            const b = await hostPanel(page, "catalog").boundingBox();
            const graph = await hostPanel(page, "canvas").boundingBox();
            const right = await hostPanel(page, "properties").boundingBox();
            const bottom = await hostPanel(page, "assets").boundingBox();
            return (
              Math.abs(a.x - b.x) < 2 &&
              Math.abs(a.y + a.height - b.y) < 2 &&
              Math.abs(b.x + b.width - graph.x) < 2 &&
              Math.abs(graph.x + graph.width - right.x) < 2 &&
              Math.abs(graph.y + graph.height - bottom.y) < 2
            );
          })
          .toBe(true);
      }
    });

    /** Compact layout stacks toolbar, graph and visible panels without horizontal overflow. */
    await scenario("compact layout stacks toolbar, graph and visible panels without horizontal overflow", async (page) => {
      // Arrange.
      for (const width of [860, 800, 600, 360, 320]) {
        await page.evaluate((value) => {
          document.getElementById("one").style.width = value + "px";
        }, width);
        await page.waitForFunction(() => first.uiSnapshot.compact);
        await expect
          .poll(() =>
            page.evaluate(() => {
              const root = first.root,
                shadow = root.shadowRoot;
              const elements = [
                shadow.querySelector("[data-toolbar]"),
                ...["canvas", "outline", "catalog", "properties", "assets"].map((id) =>
                  [...shadow.querySelectorAll("[data-panel-id]")].find((element) => element.dataset.panelId === id),
                ),
              ];
              const bounds = root.getBoundingClientRect();
              const rects = elements.map((element) => element.getBoundingClientRect());
              return (
                rects.every(
                  (rect, index) =>
                    rect.width > 0 &&
                    rect.left >= bounds.left - 1 &&
                    rect.right <= bounds.right + 1 &&
                    (index === 0 || rect.top >= rects[index - 1].bottom - 1),
                ) && root.scrollWidth <= root.clientWidth + 1
              );
            }),
          )
          .toBe(true);
      }
      // Act and assert.
      assert.equal(await page.evaluate(() => second.uiSnapshot.compact), false);
    });

    /** Header clicks keep docking; deliberate drag shows compass and undocks. */
    await scenario("header clicks keep docking; deliberate drag shows compass and undocks", async (page) => {
      // Arrange.
      const header = hostPanel(page, "properties").locator("[data-panel-header]");
      // Act.
      await header.click({ position: { x: 30, y: 14 } });
      // Assert.
      assert.equal(await page.evaluate(() => first.uiSnapshot.panels.properties.layout.dockTo), "right");
      const box = await header.boundingBox();
      await page.mouse.move(box.x + 30, box.y + 14);
      await page.mouse.down();
      await page.mouse.move(box.x + 32, box.y + 14);
      assert.equal(await page.evaluate(() => first.uiSnapshot.panels.properties.layout.dockTo), "right");
      await page.mouse.move(box.x - 150, box.y + 160, { steps: 8 });
      await expect(page.locator("#one [data-dock-side='left']")).toBeVisible();
      await page.mouse.up();
      assert.equal(await page.evaluate(() => first.uiSnapshot.panels.properties.layout.dockTo), null);
      const before = await hostPanel(page, "properties").boundingBox();
      await page.evaluate(() => {
        first.setPanelVisible("properties", false);
        first.setPanelVisible("properties", true);
      });
      const restored = await hostPanel(page, "properties").boundingBox();
      closeTo(restored.x, before.x, "floating x");
      closeTo(restored.y, before.y, "floating y");
    });

    /** Compass docking previews placement and panel-half drops reorder within a strip. */
    await scenario("compass docking previews placement and panel-half drops reorder within a strip", async (page) => {
      // Arrange.
      const header = hostPanel(page, "properties").locator("[data-panel-header]");
      const box = await header.boundingBox();
      await page.mouse.move(box.x + 24, box.y + 14);
      await page.mouse.down();
      await page.mouse.move(box.x - 100, box.y + 100, { steps: 5 });
      const target = await page.locator("#one [data-dock-side='left']").boundingBox();
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 5 });
      // Act and assert.
      await expect(page.locator("#one [data-dock-preview]")).toBeVisible();
      await page.mouse.up();
      assert.equal(await page.evaluate(() => first.uiSnapshot.panels.properties.layout.dockTo), "left");
      const moved = await hostPanel(page, "properties").locator("[data-panel-header]").boundingBox();
      await page.mouse.move(moved.x + 24, moved.y + 14);
      await page.mouse.down();
      await page.mouse.move(moved.x + 90, moved.y + 25, { steps: 3 });
      const catalog = await hostPanel(page, "catalog").boundingBox();
      await page.mouse.move(catalog.x + 60, catalog.y + catalog.height - 15, { steps: 12 });
      await page.mouse.up();
      const order = await page.evaluate(() =>
        first.uiSnapshot.panelOrder.filter((id) => first.uiSnapshot.panels[id].layout.dockTo === "left"),
      );
      assert.ok(order.indexOf("properties") > order.indexOf("catalog"));
    });

    /** Same-edge split resizing conserves the strip and thickness resizing updates every panel. */
    await scenario("same-edge split resizing conserves the strip and thickness resizing updates every panel", async (page) => {
      // Arrange.
      const outline = hostPanel(page, "outline"),
        catalog = hostPanel(page, "catalog");
      const a = await outline.boundingBox(),
        b = await catalog.boundingBox();
      const split = await outline.locator("[data-resize-edge='bottom']").boundingBox();
      await page.mouse.move(split.x + split.width / 2, split.y + split.height / 2);
      await page.mouse.down();
      await page.mouse.move(split.x + split.width / 2, split.y + split.height / 2 + 60, { steps: 8 });
      await page.mouse.up();
      const a2 = await outline.boundingBox(),
        b2 = await catalog.boundingBox();
      // Act and assert.
      assert.ok(a2.height - a.height > 35);
      assert.ok(b.height - b2.height > 35);
      closeTo(a2.height + b2.height, a.height + b.height, "conserved side span");
      const thickness = await outline.locator("[data-resize-edge='right']").boundingBox();
      await page.mouse.move(thickness.x + thickness.width / 2, thickness.y + thickness.height / 2);
      await page.mouse.down();
      await page.mouse.move(thickness.x + thickness.width / 2 + 55, thickness.y + thickness.height / 2, { steps: 8 });
      await page.mouse.up();
      const a3 = await outline.boundingBox(),
        b3 = await catalog.boundingBox();
      assert.ok(a3.width - a2.width > 30);
      closeTo(a3.width, b3.width, "shared strip thickness");
    });

    /** Bottom-row split resizing conserves row width and its thickness is shared. */
    await scenario("bottom-row split resizing conserves row width and its thickness is shared", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => {
        first.dockPanel("outline", "bottom");
        first.dockPanel("catalog", "bottom");
        first.setPanelVisible("assets", false);
      });
      const outline = hostPanel(page, "outline"),
        catalog = hostPanel(page, "catalog");
      const a = await outline.boundingBox(),
        b = await catalog.boundingBox();
      const split = await outline.locator("[data-resize-edge='right']").boundingBox();
      await page.mouse.move(split.x + split.width / 2, split.y + split.height / 2);
      await page.mouse.down();
      await page.mouse.move(split.x + split.width / 2 + 75, split.y + split.height / 2, { steps: 8 });
      await page.mouse.up();
      const a2 = await outline.boundingBox(),
        b2 = await catalog.boundingBox();
      // Assert.
      assert.ok(a2.width - a.width > 40);
      closeTo(a2.width + b2.width, a.width + b.width, "conserved row span");
      const thickness = await outline.locator("[data-resize-edge='top']").boundingBox();
      await page.mouse.move(thickness.x + thickness.width / 2, thickness.y + thickness.height / 2);
      await page.mouse.down();
      await page.mouse.move(thickness.x + thickness.width / 2, thickness.y + thickness.height / 2 - 45, { steps: 8 });
      await page.mouse.up();
      const a3 = await outline.boundingBox(),
        b3 = await catalog.boundingBox();
      assert.ok(a3.height - a2.height > 25);
      closeTo(a3.height, b3.height, "shared row thickness");
    });

    /** Storage scopes preserve only UI preferences/layout and default mounts do not persist. */
    await scenario("storage scopes preserve only UI preferences/layout and default mounts do not persist", async (page) => {
      // Arrange.
      // Act.
      const saved = await page.evaluate(() => {
        first.setPreferences({ graphGridSize: 40, snapNodesToGrid: true });
        first.setPanelVisible("assets", false);
        first.dockPanel("properties", "floating");
        return Object.fromEntries(Object.entries(localStorage));
      });
      const firstEntry = Object.entries(saved).find(([key]) => key.endsWith(":one"));
      // Assert.
      assert.ok(firstEntry, "explicit first storage scope");
      assert.equal(firstEntry[1].includes('"nodes"'), false, "authored graph stays outside UI storage");
      await page.reload();
      await page.waitForFunction(() => window.workbenchReady);
      const restored = await page.evaluate(() => ({
        first: first.uiSnapshot,
        second: second.uiSnapshot,
      }));
      assert.equal(restored.first.preferences.graphGridSize, 40);
      assert.equal(restored.first.preferences.snapNodesToGrid, true);
      assert.equal(restored.first.panels.assets.visible, false);
      assert.equal(restored.first.panels.properties.layout.dockTo, null);
      assert.equal(restored.second.preferences.graphGridSize, 28);
      assert.equal(restored.second.panels.assets.visible, true);
      assert.equal(
        await page.evaluate(() => {
          const before = localStorage.length;
          const target = document.createElement("div");
          document.body.append(target);
          const ephemeral = mountWorkbench(target, { schema: shellSchema, document: shellDocument });
          ephemeral.setPreferences({ reduceMotion: true });
          ephemeral.dispose();
          target.remove();
          return localStorage.length === before;
        }),
        true,
      );
    });

    /** Corrupt or unavailable preference storage does not prevent mounting. */
    await scenario("corrupt or unavailable preference storage does not prevent mounting", async (page) => {
      // Arrange.
      // Act.
      const result = await page.evaluate(() => {
        const mount = (storage) => {
          const container = document.createElement("div");
          document.body.append(container);
          const workbench = mountWorkbench(container, {
            schema: shellSchema,
            document: shellDocument,
            storage,
            storageKey: "broken",
          });
          workbench.setPreferences({ reduceMotion: true });
          const value = workbench.uiSnapshot.preferences;
          workbench.dispose();
          container.remove();
          return value;
        };
        return [
          mount({ getItem: () => "broken JSON", setItem() {} }),
          mount({
            getItem() {
              throw Error("disabled");
            },
            setItem() {
              throw Error("full");
            },
          }),
        ];
      });
      // Assert.
      assert.ok(result.every((item) => item.graphGridSize === 28 && item.reduceMotion));
    });

    /** Custom preference values survive menu updates and a scoped reload. */
    await scenario("custom preference values survive menu updates and a scoped reload", async (page) => {
      // Arrange.
      const mount = () => {
        const host = document.createElement("div");
        host.id = "custom-preferences";
        host.style.height = "600px";
        document.body.prepend(host);
        const graphGridSizes = [32, 24, 32];
        const listVisibleRows = [];
        window.customInstance = mountWorkbench(host, {
          schema: shellSchema,
          document: shellDocument,
          storage: localStorage,
          storageKey: "custom-preferences",
          preferences: { snapNodesToGrid: true, graphGridSize: 20, listVisibleRows: 7 },
          preferencePresets: { graphGridSizes, listVisibleRows },
        });
        graphGridSizes.push(40);
        listVisibleRows.push(8);
      };
      const host = page.locator("#custom-preferences");
      const options = host.locator('summary[aria-label="Workspace Options"]');
      const grid = host.getByLabel("Grid size", { exact: true });
      const rows = host.getByLabel("List rows visible", { exact: true });
      const values = (select) => select.locator("option").evaluateAll((options) => options.map((option) => option.value));

      await page.evaluate(mount);
      // Act.
      await options.click();
      // Assert.
      await expect(grid).toHaveValue("20");
      await expect(rows).toHaveValue("7");
      assert.deepEqual(await values(grid), ["32", "24", "20"]);
      assert.deepEqual(await values(rows), ["7"]);

      await grid.selectOption("32");
      await expect.poll(() => values(grid)).toEqual(["32", "24"]);
      await page.evaluate(() => customInstance.setPreferences({ graphGridSize: 0.5, listVisibleRows: 6 }));
      await expect(grid).toHaveValue("0.5");
      await expect(rows).toHaveValue("6");
      assert.deepEqual(await values(grid), ["32", "24", "0.5"]);
      assert.deepEqual(await values(rows), ["6"]);

      await page.reload();
      await page.waitForFunction(() => window.workbenchReady);
      await page.evaluate(mount);
      await options.click();
      await expect(grid).toHaveValue("0.5");
      await expect(rows).toHaveValue("6");
      const restored = await page.evaluate(() => ({
        css: ["--grid-size", "--fg-list-rows", "--execution-timeline-rows"].map((name) =>
          getComputedStyle(customInstance.root).getPropertyValue(name).trim(),
        ),
        siblingGrid: first.uiSnapshot.preferences.graphGridSize,
        siblingRows: second.uiSnapshot.preferences.listVisibleRows,
      }));
      assert.deepEqual(restored, { css: ["0.5px", "6", "6"], siblingGrid: 28, siblingRows: 5 });
    });

    /** Toolbar menus, preferences, collapse and normal Tab navigation remain scoped and in bounds. */
    await scenario(
      "toolbar menus, preferences, collapse and normal Tab navigation remain scoped and in bounds",
      async (page) => {
        // Arrange.
        await page.evaluate(() => {
          document.getElementById("one").style.width = "320px";
        });
        await page.waitForFunction(() => first.uiSnapshot.compact);
        const options = page.locator("#one details").filter({ has: page.locator('summary[aria-label="Workspace Options"]') });
        // Act.
        await options.locator("summary").click();
        // Assert.
        await expect(options.getByRole("group", { name: "Graph", exact: true })).toBeVisible();
        await expect(options.getByRole("group", { name: "Interface", exact: true })).toBeVisible();
        await expect(options.getByRole("button", { name: "Restore default panels", exact: true })).toBeVisible();
        await options.getByLabel("List rows visible", { exact: true }).selectOption("8");
        await options.getByLabel("Snap dragged nodes", { exact: true }).check();
        await options.getByLabel("Grid size", { exact: true }).selectOption("40");
        await options.getByLabel("Reduce motion", { exact: true }).check();
        await options.getByLabel("Snap dragged nodes", { exact: true }).focus();
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(() => first.root.shadowRoot.activeElement.tagName), "SELECT");
        const root = await page.locator("#one [data-flowgraph-workbench]").boundingBox();
        const menu = await options.locator(".menu").boundingBox();
        assert.ok(menu.x >= root.x && menu.x + menu.width <= root.x + root.width);
        assert.equal(await page.evaluate(() => first.uiSnapshot.preferences.graphGridSize), 40);
        assert.equal(await page.evaluate(() => second.uiSnapshot.preferences.graphGridSize), 28);
        await page.locator("#host-control").click();
        assert.equal(await options.evaluate((element) => element.open), false);
        await page.locator("#one [data-action='collapse-toolbar']").click();
        assert.equal(await page.evaluate(() => first.uiSnapshot.toolbarCollapsed), true);
        await expect(options).toBeHidden();
        await page.locator("#one [data-action='collapse-toolbar']").click();
        await expect(options).toBeVisible();
        await options.locator("summary").click();
        await page.keyboard.press("Escape");
        assert.equal(await options.evaluate((element) => element.open), false);
      },
    );

    /** Connection style changes persist per workspace without authoring document edits. */
    await scenario("connection style changes persist per workspace without authoring document edits", async (page) => {
      // Arrange.
      const readPaths = (host) =>
        page.locator(`#${host} [data-edge-path]`).evaluateAll((paths) => paths.map((path) => path.getAttribute("d")));
      const originalDocument = await page.evaluate(() => structuredClone(first.model.document));
      const siblingPaths = await readPaths("two");
      assert.ok(siblingPaths.length > 0, "the fixture contains a rendered connection");
      const options = page.locator("#one details").filter({ has: page.locator('summary[aria-label="Workspace Options"]') });
      // Act.
      await options.locator("summary").click();
      const style = options.getByLabel("Connection style", { exact: true });
      // Assert.
      await expect(style).toHaveValue("curved");
      await style.selectOption("orthogonal");
      await expect.poll(async () => (await readPaths("one")).every((path) => !/[CQ]/.test(path))).toBe(true);
      assert.equal((await readPaths("one")).length, siblingPaths.length);
      assert.deepEqual(await readPaths("two"), siblingPaths, "the second workspace keeps its own style");
      assert.deepEqual(await page.evaluate(() => first.model.document), originalDocument);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      await page.reload();
      await page.waitForFunction(() => window.workbenchReady && first.graphSnapshot !== null);
      await options.locator("summary").click();
      await expect(style).toHaveValue("orthogonal");
      assert.equal(await page.evaluate(() => second.uiSnapshot.preferences.connectionStyle), "curved");
      await style.selectOption("curved");
      await expect(style).toHaveValue("curved");
      assert.equal(await page.evaluate(() => first.uiSnapshot.preferences.connectionStyle), "curved");
      for (const path of await readPaths("one")) {
        assert.ok(!path.includes("L") || !path.includes("C"), "curved paths cannot mix straight stems with curves");
      }
      assert.deepEqual(await page.evaluate(() => first.model.document), originalDocument);
    });

    /** Escape rolls back an active panel drag without changing sibling state. */
    await scenario("Escape rolls back an active panel drag without changing sibling state", async (page) => {
      // Arrange.
      const initial = await page.evaluate(() => first.uiSnapshot);
      const box = await hostPanel(page, "properties").locator("[data-panel-header]").boundingBox();
      await page.mouse.move(box.x + 25, box.y + 14);
      await page.mouse.down();
      await page.mouse.move(box.x - 120, box.y + 100, { steps: 6 });
      // Act.
      await page.keyboard.press("Escape");
      await page.mouse.up();
      const restored = await page.evaluate(() => first.uiSnapshot);
      // Assert.
      assert.deepEqual(restored.panels, initial.panels);
      assert.deepEqual(restored.panelOrder, initial.panelOrder);
      await expect(page.locator("#one [data-dock-side='left']")).toBeHidden();
      assert.equal(await page.evaluate(() => second.uiSnapshot.panels.properties.layout.dockTo), "right");
    });

    /** Accepted schema refresh reconciles panel identities while preserving surviving UI and content. */
    await scenario(
      "accepted schema refresh reconciles panel identities while preserving surviving UI and content",
      async (page) => {
        // Arrange.
        // Act.
        const result = await page.evaluate(() => {
          const host = document.createElement("div");
          host.style.cssText = "height:600px;width:1100px";
          document.body.append(host);
          let replacement;
          const mounted = mountWorkbench(host, {
            schema: shellSchema,
            document: shellDocument,
            documentOptions: {
              policy: {
                evaluate: (proposal) => ({
                  kind: "accept",
                  document: proposal.proposed,
                  schema: replacement ?? proposal.schema,
                }),
              },
            },
          });
          mounted.setPanelVisible("properties", false);
          const retainedBody = mounted.panelBody("catalog");
          const sentinel = document.createElement("span");
          sentinel.textContent = "Retain renderer content";
          retainedBody.append(sentinel);
          replacement = structuredClone(shellSchema);
          replacement.panels = replacement.panels.filter((panel) => panel.id !== "outline");
          replacement.panels.push({
            id: "new-panel",
            kind: "builtin",
            role: "validation",
            title: "Review checks",
            dock: "right",
          });
          mounted.model.transact("Schema revision", (draft) => draft.set({ kind: "document" }, ["values", "revision"], 2));
          mounted.refresh();
          const ids = [...mounted.root.shadowRoot.querySelectorAll("[id]")].map((element) => element.id);
          const value = {
            removed: !Object.hasOwn(mounted.uiSnapshot.panels, "outline"),
            added: mounted.uiSnapshot.panels["new-panel"].layout.dockTo,
            visibility: mounted.uiSnapshot.panels.properties.visible,
            bodyRetained: retainedBody === mounted.panelBody("catalog") && sentinel.isConnected,
            uniqueIds: new Set(ids).size === ids.length,
          };
          mounted.dispose();
          host.remove();
          return value;
        });
        // Assert.
        assert.deepEqual(result, { removed: true, added: "right", visibility: false, bodyRetained: true, uniqueIds: true });
      },
    );

    /** Explicit graph docking follows schema and failed mounts retain host children. */
    await scenario("explicit graph docking follows schema and failed mounts retain host children", async (page) => {
      // Arrange.
      // Act.
      const result = await page.evaluate(() => {
        const host = document.createElement("div");
        host.style.cssText = "height:600px;width:1100px";
        const sentinel = document.createElement("span");
        sentinel.textContent = "Host";
        host.append(sentinel);
        document.body.append(host);
        const candidate = structuredClone(shellSchema);
        candidate.panels[0].dock = "right";
        const mounted = mountWorkbench(host, { schema: candidate, document: shellDocument });
        const dock = mounted.uiSnapshot.panels.canvas.layout.dockTo;
        mounted.dispose();
        let rejected = false;
        candidate.panels.push({ ...candidate.panels[0] });
        try {
          mountWorkbench(host, { schema: candidate, document: shellDocument });
        } catch {
          rejected = true;
        }
        let invalidPresetRejected = false;
        try {
          mountWorkbench(host, {
            schema: shellSchema,
            document: shellDocument,
            preferencePresets: { graphGridSizes: [0] },
            toolbarStart: sentinel,
          });
        } catch (error) {
          invalidPresetRejected = error instanceof RangeError;
        }
        const value = {
          dock,
          rejected,
          invalidPresetRejected,
          hostPreserved: host.children.length === 1 && sentinel.isConnected,
        };
        host.remove();
        return value;
      });
      // Assert.
      assert.deepEqual(result, { dock: "right", rejected: true, invalidPresetRejected: true, hostPreserved: true });
    });

    /** Keyboard shortcuts stay within the focused mount and preserve text editing. */
    await scenario("keyboard shortcuts stay within the focused mount and preserve text editing", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => {
        first.model.transact("First", (draft) => draft.set({ kind: "document" }, ["values", "edited"], 1));
        second.model.transact("Second", (draft) => draft.set({ kind: "document" }, ["values", "edited"], 2));
        first.refresh();
      });
      await hostPanel(page, "canvas").click();
      await page.keyboard.press("Control+z");
      // Assert.
      assert.equal(await page.evaluate(() => first.model.snapshot.document.values.edited), undefined);
      assert.equal(await page.evaluate(() => second.model.snapshot.document.values.edited), 2);
      await page.locator('#one [data-panel-id="assets"] input[aria-label="Local text"]').fill("Keep text");
      await page.keyboard.press("Control+Shift+z");
      assert.equal(await page.evaluate(() => first.model.snapshot.document.values.edited), undefined);
      await page.locator("#host-control").click();
      await page.keyboard.press("Control+z");
      assert.equal(await page.evaluate(() => second.model.snapshot.document.values.edited), 2);
    });

    /** Dispose retires observers/queued work and removes only its own root. */
    await scenario("dispose retires observers/queued work and removes only its own root", async (page) => {
      // Arrange.
      // Act.
      const result = await page.evaluate(async () => {
        const sentinel = document.createElement("span");
        sentinel.textContent = "Host retained";
        document.getElementById("one").append(sentinel);
        const callbacks = trackedObservers.map((observer) => observer.callback);
        first.dispose();
        first.dispose();
        for (const callback of callbacks) {
          callback([], {});
        }
        window.dispatchEvent(new Event("resize"));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        second.setPanelVisible("assets", false);
        return {
          firstRemoved: !first.root.isConnected,
          sentinelRetained: sentinel.isConnected,
          secondAlive: second.root.isConnected,
          secondUpdated: !second.uiSnapshot.panels.assets.visible,
          observersStopped: trackedObservers.some((observer) => observer.disconnected),
        };
      });
      // Assert.
      assert.deepEqual(result, {
        firstRemoved: true,
        sentinelRetained: true,
        secondAlive: true,
        secondUpdated: true,
        observersStopped: true,
      });
    });

    /** Disposal during a drag and repeated mount cycles leave the surviving editor usable. */
    await scenario("disposal during a drag and repeated mount cycles leave the surviving editor usable", async (page) => {
      // Arrange.
      const box = await hostPanel(page, "properties").locator("[data-panel-header]").boundingBox();
      await page.mouse.move(box.x + 20, box.y + 14);
      await page.mouse.down();
      await page.mouse.move(box.x - 100, box.y + 70, { steps: 5 });
      // Act.
      await page.evaluate(() => first.dispose());
      await page.mouse.up();
      const result = await page.evaluate(() => {
        for (let index = 0; index < 4; index++) {
          const temporary = mountWorkbench(document.getElementById("one"), { schema: shellSchema, document: shellDocument });
          temporary.dispose();
        }
        second.dockPanel("assets", "right");
        return { children: document.getElementById("one").children.length, dock: second.uiSnapshot.panels.assets.layout.dockTo };
      });
      // Assert.
      assert.deepEqual(result, { children: 0, dock: "right" });
    });
  } finally {
    await browser?.close();
    await server.close();
  }
}
