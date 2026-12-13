import assert from "node:assert/strict";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./http-server.mjs";

/** Exercises the neutral gallery solely through an independently installed package. */
export async function verifyGalleryBrowser(parent, consumer) {
  await copyFile(new URL("../../examples/gallery/catalog.json", import.meta.url), path.join(consumer, "gallery-catalog.json"));
  await copyFile(
    new URL("../../examples/gallery/option-sources.json", import.meta.url),
    path.join(consumer, "gallery-options.json"),
  );
  await copyFile(
    new URL("../../examples/gallery/projection.mjs", import.meta.url),
    path.join(consumer, "gallery-projection.mjs"),
  );
  const server = await serveConsumer(consumer),
    browser = await chromium.launch();
  try {
    async function scenario(name, check, query = "") {
      await parent.test(name, async () => {
        const context = await browser.newContext({ viewport: { width: 1600, height: 1100 } });
        const page = await context.newPage(),
          errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        try {
          await page.goto(new URL("gallery.html" + query, server.url).href);
          await page.waitForFunction(() => window.galleryReady);
          await check(page);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });
    }
    const field = (page, id) => page.locator("[data-inspector-field=" + JSON.stringify(id) + "]");
    /** Column gallery keeps live controls, metadata and case navigation separate at container widths. */
    await scenario(
      "column gallery keeps live controls, metadata and case navigation separate at container widths",
      async (page) => {
        // Arrange.
        const gallery = page.locator(".flowgraph-gallery");
        await expect(gallery).toHaveAttribute("data-gallery-layout", "columns");
        const preview = page.getByRole("region", { name: "Live preview", exact: true });
        await expect(preview.getByLabel("Long Text", { exact: true })).toBeVisible();
        await expect(preview.locator(".fg-inspector-label")).toHaveCSS("font-size", "14px");
        await gallery.evaluate((element) => element.style.setProperty("--accent", "#7461d0"));
        assert.equal(
          await preview
            .locator("[data-gallery-preview]")
            .evaluate((element) => getComputedStyle(element).getPropertyValue("--accent").trim()),
          "#7461d0",
        );
        // Act and assert.
        for (const width of [1200, 900, 390]) {
          await gallery.evaluate((element, width) => {
            element.style.width = `${width}px`;
          }, width);
          await expect
            .poll(async () =>
              gallery.locator(".fg-gallery-cases,.fg-gallery-preview,.fg-gallery-details").evaluateAll((elements) => {
                const rects = elements.map((element) => element.getBoundingClientRect());
                return rects.every(
                  (rect, index) =>
                    rect.width > 0 &&
                    rect.height > 0 &&
                    rects.every(
                      (other, next) =>
                        index === next ||
                        rect.right <= other.left + 1 ||
                        other.right <= rect.left + 1 ||
                        rect.bottom <= other.top + 1 ||
                        other.bottom <= rect.top + 1,
                    ),
                );
              }),
            )
            .toBe(true);
          await expect(preview.getByLabel("Long Text", { exact: true })).toBeVisible();
          await page.getByRole("button", { name: "Hide details", exact: true }).click();
          await page.getByRole("button", { name: "Collapse examples", exact: true }).click();
          await expect(preview).toBeVisible();
          await page.getByRole("button", { name: "Show examples", exact: true }).click();
          await page.getByRole("button", { name: "Show details", exact: true }).click();
        }
        await preview.getByLabel("Long Text", { exact: true }).fill("Edited in the column preview");
        await preview.getByLabel("Long Text", { exact: true }).blur();
        await expect(page.locator("[data-gallery-data]")).toContainText("Edited in the column preview");
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("Field label", { exact: true }).fill("Readable field");
        await page.getByLabel("Field label", { exact: true }).blur();
        await expect(preview.getByLabel("Readable field", { exact: true })).toHaveValue("Edited in the column preview");
        await page.getByRole("button", { name: "Reset Case", exact: true }).click();
        await expect(preview.getByLabel("Long Text", { exact: true })).toHaveValue(/Line 1/);
        await page.evaluate(() => {
          gallery.select("graph-display", "node");
          gallery.dispose();
        });
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(gallery).toHaveCount(0);
      },
      "?case=text-area&context=node&layout=columns",
    );
    /** Gallery presentation keeps preset fields compact without changing ordinary inspectors. */
    await scenario(
      "gallery presentation keeps preset fields compact without changing ordinary inspectors",
      async (page) => {
        // Arrange.
        const preview = page.locator("[data-gallery-preview]");
        await expect(preview.locator(".fg-inspector-identity")).toBeHidden();
        const initialScale = await preview
          .locator("[data-graph-viewport]")
          .evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a);
        assert.ok(initialScale <= 1, "Initial gallery fitting must not enlarge the graph beyond natural size.");
        const textarea = field(page, "LongText").locator("textarea");
        const metrics = await textarea.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            font: parseFloat(style.fontSize),
            line: parseFloat(style.lineHeight),
            rows: element.rows,
            height: element.getBoundingClientRect().height,
          };
        });
        assert.equal(metrics.font, 10.88);
        assert.ok(Number.isFinite(metrics.line) && metrics.line > metrics.font);
        assert.equal(
          await field(page, "LongText")
            .locator(".fg-inspector-label")
            .evaluate((element) => getComputedStyle(element).fontSize),
          "10.88px",
        );
        // Act.
        await textarea.fill(Array.from({ length: 12 }, (_, index) => `Long line ${index}`).join("\n"));
        await textarea.blur();
        const expanded = await textarea.evaluate((element) => ({
          rows: element.rows,
          height: element.getBoundingClientRect().height,
          scroll: element.scrollHeight,
          client: element.clientHeight,
        }));
        // Assert.
        assert.ok(expanded.height > metrics.height);
        assert.ok(expanded.scroll > expanded.client, "Text beyond the maximum rows must remain scrollable.");
        await page.evaluate(async () => {
          const { mountWorkbench } = await import("./node_modules/@flowgraph/editor/dist/workbench.js");
          const context = galleryCatalog.presets
            .find((preset) => preset.id === "text-area")
            .contexts.find((context) => context.id === "node");
          const container = document.createElement("div");
          container.id = "ordinary-inspector";
          container.style.height = "500px";
          document.body.append(container);
          window.ordinaryWorkbench = mountWorkbench(container, { schema: context.schema, document: context.document });
          ordinaryWorkbench.model.select({ targets: [context.target], primary: context.target });
          ordinaryWorkbench.refresh();
        });
        const ordinary = page.locator("#ordinary-inspector");
        await expect(ordinary.locator(".fg-inspector-identity")).toBeVisible();
        assert.equal(
          await ordinary
            .locator('[data-inspector-field="LongText"] textarea')
            .evaluate((element) => getComputedStyle(element).fontSize),
          "12.8px",
        );
        assert.equal(
          await ordinary
            .locator('[data-inspector-field="LongText"] .fg-inspector-label')
            .evaluate((element) => getComputedStyle(element).fontSize),
          "11.52px",
        );
        await page.getByRole("button", { name: "Reset Case", exact: true }).click();
        await expect(preview.locator(".fg-inspector-identity")).toBeHidden();
        await expect(preview.locator('[data-inspector-field="LongText"] textarea')).toHaveValue(/Line 1/);
        await page.evaluate(() => ordinaryWorkbench.dispose());
      },
      "?case=text-area&context=node",
    );
    /** Application toolbar styling and listeners survive gallery preview remounts and disposal. */
    await scenario("application toolbar styling and listeners survive gallery preview remounts and disposal", async (page) => {
      // Arrange.
      await page.addStyleTag({
        content: ".application-brand{color:rgb(12,34,56)}.application-brand img{width:24px;height:24px}",
      });
      // Act.
      await page.evaluate(async () => {
        gallery.dispose();
        const holder = document.createElement("div");
        holder.id = "brand-parent";
        const before = document.createElement("span"),
          after = document.createElement("span");
        after.id = "brand-next";
        const brand = document.createElement("div");
        brand.id = "application-brand";
        brand.className = "application-brand";
        brand.slot = "original-slot";
        const image = document.createElement("img");
        image.alt = "Application icon";
        image.src =
          "data:image/svg+xml," +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">' +
              '<rect width="1024" height="1024" fill="red"/></svg>',
          );
        const action = document.createElement("button");
        action.textContent = "Host action";
        window.brandClicks = 0;
        action.addEventListener("click", () => window.brandClicks++);
        brand.append(image, action);
        holder.append(before, brand, after);
        document.body.prepend(holder);
        const { mountInspectorGallery } = await import("./node_modules/@flowgraph/editor/dist/gallery.js");
        window.gallery = mountInspectorGallery(document.querySelector("#gallery"), {
          catalog: galleryCatalog,
          initialCaseId: "text-area",
          initialContext: "node",
          toolbarStart: brand,
        });
      });
      const brand = page.locator("#application-brand");
      const geometry = () =>
        brand.evaluate((element) => ({
          width: element.querySelector("img").getBoundingClientRect().width,
          color: getComputedStyle(element).color,
          lightDom: element.parentElement === gallery.root,
          slot: element.assignedSlot?.name,
        }));
      // Assert.
      assert.deepEqual(await geometry(), { width: 24, color: "rgb(12, 34, 56)", lightDom: true, slot: "gallery-toolbar-start" });
      await page.evaluate(() => {
        gallery.select("property-order", "node");
        gallery.select("text-area", "node");
      });
      assert.deepEqual(await geometry(), { width: 24, color: "rgb(12, 34, 56)", lightDom: true, slot: "gallery-toolbar-start" });
      await page.getByRole("button", { name: "Host action", exact: true }).click();
      assert.equal(await page.evaluate(() => brandClicks), 1);
      await page.evaluate(() => {
        gallery.dispose();
        gallery.dispose();
      });
      const restored = await brand.evaluate((element) => ({
        parent: element.parentElement.id,
        next: element.nextSibling.id,
        slot: element.getAttribute("slot"),
        color: getComputedStyle(element).color,
        width: element.querySelector("img").getBoundingClientRect().width,
      }));
      assert.deepEqual(restored, {
        parent: "brand-parent",
        next: "brand-next",
        slot: "original-slot",
        color: "rgb(12, 34, 56)",
        width: 24,
      });
      const failed = await page.evaluate(async () => {
        const { mountInspectorGallery } = await import("./node_modules/@flowgraph/editor/dist/gallery.js");
        const brand = document.querySelector("#application-brand");
        let rejected = false;
        try {
          mountInspectorGallery(document.querySelector("#gallery"), {
            catalog: galleryCatalog,
            toolbarStart: brand,
            projectSchema() {
              throw Error("Expected projection failure");
            },
          });
        } catch {
          rejected = true;
        }
        return {
          rejected,
          parent: brand.parentElement.id,
          next: brand.nextSibling.id,
          slot: brand.getAttribute("slot"),
          galleries: document.querySelectorAll(".flowgraph-gallery").length,
        };
      });
      assert.deepEqual(failed, {
        rejected: true,
        parent: "brand-parent",
        next: "brand-next",
        slot: "original-slot",
        galleries: 0,
      });
    });
    /** Gallery deep links edit real package controls and reset disposable state. */
    await scenario(
      "gallery deep links edit real package controls and reset disposable state",
      async (page) => {
        // Arrange.
        await expect(field(page, "LongText").locator("textarea")).toBeVisible();
        // Act.
        await field(page, "LongText").locator("textarea").fill("Changed example");
        await field(page, "LongText").locator("textarea").blur();
        // Assert.
        await expect(page.locator("[data-gallery-data]")).toContainText("Changed example");
        await page.getByRole("button", { name: "Reset Case", exact: true }).click();
        await expect(field(page, "LongText").locator("textarea")).toHaveValue(/Line 1/);
        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
        await expect(field(page, "LongText").locator("textarea")).toBeVisible();
        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
        await expect(page.locator(".flowgraph-gallery")).toHaveCount(0);
      },
      "?case=text-area&context=node",
    );
    /** Gallery metadata edits preserve values and removal restores base order. */
    await scenario(
      "gallery metadata edits preserve values and removal restores base order",
      async (page) => {
        // Arrange.
        // Act.
        await field(page, "LockedText").locator("input").fill("Retained");
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("PropertyOrder Order", { exact: true }).fill("50");
        // Assert.
        await expect(page.locator("[data-inspector-field]").first()).toHaveAttribute("data-inspector-field", "LaterText");
        await expect(field(page, "LockedText").locator("input")).toHaveValue("Retained");
        await page.getByRole("button", { name: "Remove PropertyOrder", exact: true }).click();
        await expect(page.locator("[data-inspector-field]").first()).toHaveAttribute("data-inspector-field", "LockedText");
        await page.getByRole("tab", { name: "Details", exact: true }).focus();
        await page.keyboard.press("ArrowRight");
        await expect(page.getByRole("region", { name: "Metadata editor" })).toBeVisible();
      },
      "?case=property-order&context=node",
    );
    /** Gallery composes exact field identities and independent groups. */
    await scenario(
      "gallery composes exact field identities and independent groups",
      async (page) => {
        // Arrange.
        // Act.
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("Preset to combine").selectOption("text-area");
        await page.getByRole("button", { name: "Combine preset", exact: true }).click();
        // Assert.
        await expect(field(page, "LongText").locator("textarea")).toBeVisible();
        await page.getByRole("button", { name: "Duplicate field", exact: true }).click();
        await expect(field(page, "LongText2").locator("textarea")).toBeVisible();
        await page.getByRole("button", { name: "Add field", exact: true }).click();
        await expect(field(page, "NewField").locator("input")).toBeVisible();
        await page.getByRole("button", { name: "Remove field", exact: true }).click();
        await expect(field(page, "NewField")).toHaveCount(0);
        await page.getByRole("button", { name: "Reset Case", exact: true }).click();
        await expect(field(page, "LongText")).toHaveCount(0);
      },
      "?case=property-order&context=node",
    );
    /** Gallery retains scroll positions and mounts every neutral preset context. */
    await scenario("gallery retains scroll positions and mounts every neutral preset context", async (page) => {
      // Arrange.
      const cases = page.getByRole("navigation", { name: "Metadata examples" });
      await cases.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      const before = await cases.evaluate((element) => element.scrollTop);
      await page.evaluate(() => gallery.select("tab-group", "node"));
      await expect.poll(() => cases.evaluate((element) => element.scrollTop)).toBe(before);
      // Act.
      await page.getByRole("button", { name: "Collapse examples", exact: true }).click();
      // Assert.
      await expect(cases).toBeHidden();
      await page.getByRole("button", { name: "Show examples", exact: true }).click();
      await expect(cases).toBeVisible();
      const contexts = await page.evaluate(() =>
        galleryCatalog.presets.flatMap((preset) => preset.contexts.map((context) => ({ id: preset.id, context: context.id }))),
      );
      for (const context of contexts) {
        await page.evaluate((value) => gallery.select(value.id, value.context), context);
        await expect(page.locator("[data-inspector-target]")).toHaveCount(1);
      }
      assert.ok(contexts.length > 100);
      await page.evaluate(() => gallery.dispose());
      await expect(page.locator(".flowgraph-gallery")).toHaveCount(0);
    });
    /** Application projections rebuild edited action labels and defaults. */
    await scenario(
      "application projections rebuild edited action labels and defaults",
      async (page) => {
        // Arrange.
        // Act.
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("Edit metadata for").selectOption({ label: "Component" });
        await page.getByLabel("InspectorAction Label", { exact: true }).fill("Edited action");
        // Assert.
        await expect(page.getByRole("button", { name: "Edited action", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Remove InspectorAction", exact: true }).click();
        await expect(page.getByRole("button", { name: "Edited action", exact: true })).toHaveCount(0);
        await page.evaluate(() => gallery.select("inspector-action-reset-value", "node"));
        await page.getByLabel("Edit metadata for").selectOption("ReferencedNodeId");
        await page.getByText("Base field settings", { exact: true }).click();
        await page.getByLabel("Default Value", { exact: true }).fill("new-default");
        await page.locator("[data-inspector-action]").click();
        assert.equal(await page.evaluate(() => lastGalleryAction.defaultValue), "new-default");
      },
      "?case=inspector-action&context=node",
    );
    /** Combined endpoint operations follow remapped parent bindings. */
    await scenario(
      "combined endpoint operations follow remapped parent bindings",
      async (page) => {
        // Arrange.
        // Act.
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("Preset to combine").selectOption("data-endpoint-depends-on");
        await page.getByRole("button", { name: "Combine preset", exact: true }).click();
        // Assert.
        await expect(field(page, "SelectedFlag").locator("select option")).toHaveCount(2);
        await page.getByLabel("Preset to combine").selectOption("data-endpoint-depends-on");
        await page.getByRole("button", { name: "Combine preset", exact: true }).click();
        await expect(field(page, "SelectedFlag2").locator("select option")).toHaveCount(2);
        await page.getByLabel("Edit metadata for").selectOption("IncludeEntered2");
        await page.getByLabel("Field value", { exact: true }).check();
        await expect(field(page, "SelectedFlag2").locator("select option")).toHaveCount(3);
        await expect(field(page, "SelectedFlag").locator("select option")).toHaveCount(2);
      },
      "?case=property-order&context=node",
    );
    /** Graph metadata edit removal and reset rebuild the preview appearance. */
    await scenario(
      "graph metadata edit removal and reset rebuild the preview appearance",
      async (page) => {
        // Arrange.
        const node = page.locator('[data-graph-node][data-node-id="example"]');
        await expect(node).toContainText("Guided step");
        // Act.
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("Edit metadata for").selectOption({ label: "Component" });
        await page.getByLabel("GraphDisplay Color", { exact: true }).fill("#ff0000");
        // Assert.
        await expect.poll(() => node.evaluate((element) => element.style.getPropertyValue("--fg-node-accent"))).toBe("#ff0000");
        await page.getByLabel("GraphDisplay Color", { exact: true }).fill("not-a-color");
        await expect(page.getByRole("region", { name: "Metadata editor" }).getByRole("status")).toContainText(
          "enter a valid color",
        );
        await expect.poll(() => node.evaluate((element) => element.style.getPropertyValue("--fg-node-accent"))).toBe("#ff0000");
        await page.getByRole("button", { name: "Remove GraphDisplay", exact: true }).click();
        await expect.poll(() => node.evaluate((element) => element.style.getPropertyValue("--fg-node-accent"))).toBe("");
        await expect(node).not.toHaveClass(/fg-node--colored/);
        await expect(node).not.toContainText("Guided step");
        await page.getByRole("button", { name: "Reset Case", exact: true }).click();
        await expect(node).toContainText("Guided step");
        await expect.poll(() => node.evaluate((element) => element.style.getPropertyValue("--fg-node-accent"))).toBe("#367da8");
      },
      "?case=graph-display&context=node",
    );
    /** GraphDisplay edits and removal preserve declared identity and unrelated presentation. */
    await scenario(
      "GraphDisplay edits and removal preserve declared identity and unrelated presentation",
      async (page) => {
        // Arrange.
        await page.evaluate(() => {
          const context = galleryCatalog.presets
            .find((preset) => preset.id === "graph-display")
            .contexts.find((context) => context.id === "node");
          const entity = context.document.nodes.find((node) => node.id === context.target.id);
          const definition = context.schema.nodes.find((node) => node.type === entity.type);
          entity.values.StableIdentity = "canonical-gallery-id";
          definition.appearance = {
            ...definition.appearance,
            identity: ["values", "StableIdentity"],
            futurePresentation: { preserved: true },
          };
          gallery.select("graph-display", "node");
        });
        const node = page.locator("[data-graph-node]").filter({ hasText: "canonical-gallery-id" });
        await expect(node).toHaveCount(1);
        // Act.
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("Edit metadata for").selectOption({ label: "Component" });
        await page.getByLabel("GraphDisplay Color", { exact: true }).fill("#ff0000");
        // Assert.
        await expect(node).toHaveCount(1);
        await page.getByRole("button", { name: "Remove GraphDisplay", exact: true }).click();
        await expect(node).toHaveCount(1);
        const appearance = await page
          .locator("[data-gallery-schema]")
          .evaluate((element) => JSON.parse(element.textContent).appearance);
        assert.deepEqual(appearance.identity, ["values", "StableIdentity"]);
        assert.deepEqual(appearance.futurePresentation, { preserved: true });
        assert.equal(Object.hasOwn(appearance, "title"), false);
      },
      "?case=graph-display&context=node",
    );
    /** Literal field identities do not collide with gallery UI state. */
    await scenario(
      "literal field identities do not collide with gallery UI state",
      async (page) => {
        // Arrange.
        await page.evaluate(() => {
          const context = galleryCatalog.presets.find((item) => item.id === "property-order").contexts[0];
          for (const id of ["condition:literal", "component", "@component"]) {
            const field = {
              id,
              label: id,
              binding: ["values", id],
              control: "text",
              value: { type: "string" },
              readOnly: true,
              metadata: [],
            };
            context.schema.nodes[0].fields.push(field);
            context.baseFields.push(structuredClone(field));
            context.document.nodes[0].values[id] = "kept";
          }
          gallery.select("property-order", "node");
        });
        // Act.
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("Edit metadata for").selectOption("component");
        // Assert.
        await expect(page.getByLabel("Field label", { exact: true })).toHaveValue("component");
        await page.getByLabel("Edit metadata for").selectOption({ label: "Component" });
        await expect(page.getByLabel("Field label", { exact: true })).toHaveCount(0);
        await page.getByLabel("Edit metadata for").selectOption("LockedText");
        await page.getByLabel("Field label", { exact: true }).fill("Changed label");
        for (const id of ["condition:literal", "component", "@component"]) {
          await expect(field(page, id).locator("input")).toHaveValue("kept");
        }
      },
      "?case=property-order&context=node",
    );
    /** Invalid metadata and base bounds retain the accepted preview until corrected. */
    await scenario(
      "invalid metadata and base bounds retain the accepted preview until corrected",
      async (page) => {
        // Arrange.
        // Act.
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        const editor = page.getByRole("region", { name: "Metadata editor" });
        const range = field(page, "DurationSeconds").getByRole("slider");
        await editor.getByLabel("PropertyRange Minimum", { exact: true }).fill("10");
        // Assert.
        await expect(editor.getByRole("status")).toContainText("minimum must not exceed maximum");
        await expect(range).toHaveAttribute("min", "0");
        await expect(range).toHaveAttribute("max", "5");
        await editor.getByLabel("PropertyRange Maximum", { exact: true }).fill("20");
        await expect(editor.getByRole("status")).toBeEmpty();
        await expect(range).toHaveAttribute("min", "10");
        await expect(range).toHaveAttribute("max", "20");
        await page.evaluate(() => gallery.select("field", "node"));
        await editor.getByLabel("Edit metadata for").selectOption("GuidanceText");
        await editor.getByText("Base field settings", { exact: true }).click();
        const text = field(page, "GuidanceText").locator("input");
        await editor.getByLabel("Value Max Length", { exact: true }).fill("12");
        await expect(text).toHaveAttribute("maxlength", "12");
        await editor.getByLabel("Value Min Length", { exact: true }).fill("20");
        await expect(editor.getByRole("status")).toContainText("minimum must not exceed maximum");
        await expect(text).toHaveAttribute("minlength", "2");
        await editor.getByLabel("Value Min Length", { exact: true }).fill("3");
        await expect(editor.getByRole("status")).toBeEmpty();
        await expect(text).toHaveAttribute("minlength", "3");
      },
      "?case=property-range&context=node",
    );
    /** Editable enum metadata updates labels and items then removal and reset restore the base. */
    await scenario(
      "editable enum metadata updates labels and items then removal and reset restore the base",
      async (page) => {
        // Arrange.
        await expect(field(page, "ToggleMode").getByRole("button", { name: "Alpha", exact: true })).toBeVisible();
        // Act.
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByLabel("EnumOptions Options 1 Label", { exact: true }).fill("First choice");
        // Assert.
        await expect(field(page, "ToggleMode").getByRole("button", { name: "First choice", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Add EnumOptions Options", exact: true }).click();
        await page.getByLabel("EnumOptions Options 4 Label", { exact: true }).fill("Fourth choice");
        await page.getByLabel("EnumOptions Options 4 Value", { exact: true }).fill("Delta");
        await field(page, "ToggleMode").getByRole("button", { name: "Fourth choice", exact: true }).click();
        await page.getByRole("tab", { name: "Details", exact: true }).click();
        await expect(page.locator("[data-gallery-data]")).toContainText('"ToggleMode": "Delta"');
        await page.getByRole("tab", { name: "Metadata", exact: true }).click();
        await page.getByRole("button", { name: "Remove EnumOptions", exact: true }).click();
        await expect(field(page, "ToggleMode").getByRole("button", { name: "Fourth choice", exact: true })).toHaveCount(0);
        await expect(field(page, "ToggleMode").getByRole("button", { name: "First choice", exact: true })).toHaveCount(0);
        await page.getByRole("button", { name: "Reset Case", exact: true }).click();
        await expect(field(page, "ToggleMode").getByRole("button", { name: "Alpha", exact: true })).toBeVisible();
        await expect(field(page, "ToggleMode").getByRole("button", { name: "Fourth choice", exact: true })).toHaveCount(0);
      },
      "?case=enum-toggle-buttons&context=node",
    );
  } finally {
    await browser.close();
    await server.close();
  }
}
