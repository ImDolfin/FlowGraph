import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./http-server.mjs";

const field = (page, id, host = "one") => page.locator(`#${host} [data-inspector-field=${JSON.stringify(id)}]`);
const input = (page, id, host = "one") => field(page, id, host).locator("input,textarea,select").first();
const values = (page) => page.evaluate(() => first.model.snapshot.document.nodes[0].values);
const choose = async (locator, label) => {
  const value = await locator
    .locator("option")
    .filter({ hasText: label })
    .evaluateAll((options, expected) => options.find((option) => option.textContent === expected)?.value, label);
  assert.notEqual(value, undefined, `expected option ${label}`);
  await locator.selectOption(value);
};

/** Exercises inspector behavior exclusively through an independently installed package. */
export async function verifyInspectorBrowser(parent, consumer) {
  const server = await serveConsumer(consumer);
  const browser = await chromium.launch();
  try {
    async function scenario(name, verify, width = 1440) {
      await parent.test(name, async () => {
        const context = await browser.newContext({ viewport: { width, height: 1100 } });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        try {
          await page.goto(new URL("inspector.html", server.url).href);
          await page.waitForFunction(() => window.inspectorReady);
          await expect(field(page, "Title")).toBeVisible();
          await verify(page);
          assert.deepEqual(errors, [], "inspector browser errors");
        } finally {
          await context.close();
        }
      });
    }

    for (const width of [600, 1440]) {
      /** Renders exact fields without authoring values at the selected casepx. */
      await scenario(
        `renders exact fields without authoring values at ${width}px`,
        async (page) => {
          // Arrange.
          // Act and assert.
          await expect(input(page, "Title")).toHaveValue("Initial");
          await expect(input(page, "literal.dot")).toHaveValue("literal key");
          await expect(input(page, "title")).toHaveValue("lowercase");
          await expect(field(page, "secret")).toHaveCount(0);
          assert.equal(await page.evaluate(() => first.model.canUndo), false);
          assert.deepEqual(
            await page.evaluate(() => first.model.snapshot.document),
            await page.evaluate(() => inspectorDocument),
          );
          const bounds = await field(page, "Title").boundingBox();
          assert.ok(bounds && bounds.width > 100 && bounds.x >= 0 && bounds.x + bounds.width <= width);
        },
        width,
      );
    }

    /** Edits exact case-sensitive and dotted paths while preserving opaque values. */
    await scenario("edits exact case-sensitive and dotted paths while preserving opaque values", async (page) => {
      // Arrange.
      // Act.
      await input(page, "Title").fill("Upper");
      await input(page, "literal.dot").fill("Dotted");
      const current = await values(page);
      // Assert.
      assert.equal(current.Title, "Upper");
      assert.equal(current.title, "lowercase");
      assert.equal(current["literal.dot"], "Dotted");
      assert.equal(Object.hasOwn(current, "literal"), false);
      assert.equal(current.secret, "retained");
      assert.deepEqual(current.object, { nested: [9] });
      await page.evaluate(() => {
        first.model.undo();
        first.refresh();
      });
      await expect(input(page, "literal.dot")).toHaveValue("literal key");
    });

    /** Keeps number, string, false and null select values distinct. */
    await scenario("keeps number, string, false and null select values distinct", async (page) => {
      // Arrange.
      // Act and assert.
      for (const [label, expected] of [
        ["String one", "1"],
        ["False", false],
        ["Null", null],
        ["Numeric one", 1],
      ]) {
        await choose(input(page, "choice"), label);
        assert.equal((await values(page)).choice, expected);
      }
    });

    /** Retains scalar controls and caret across local and external model changes. */
    await scenario("retains scalar controls and caret across local and external model changes", async (page) => {
      // Arrange.
      await input(page, "Title").evaluate((control) => {
        window.retainedTitleControl = control;
      });
      // Act.
      await input(page, "Title").fill("Retained title");
      await input(page, "Title").evaluate((control) => {
        control.focus();
        control.setSelectionRange(3, 3);
      });
      await page.evaluate(() =>
        first.model.transact("External field edit", (draft) =>
          draft.set({ kind: "node", id: "a" }, ["values", "title"], "External lowercase"),
        ),
      );
      // Assert.
      await expect(input(page, "title")).toHaveValue("External lowercase");
      assert.deepEqual(
        await input(page, "Title").evaluate((control) => ({
          same: control === window.retainedTitleControl,
          focused: control.getRootNode().activeElement === control,
          caret: control.selectionStart,
        })),
        { same: true, focused: true, caret: 3 },
      );
      await page.evaluate(() =>
        first.model.transact("External title edit", (draft) =>
          draft.set({ kind: "node", id: "a" }, ["values", "Title"], "External title"),
        ),
      );
      await expect(input(page, "Title")).toHaveValue("External title");
      assert.equal(await input(page, "Title").evaluate((control) => control === window.retainedTitleControl), true);
      await page.evaluate(() => first.model.undo());
      await expect(input(page, "Title")).toHaveValue("Retained title");
      assert.equal(await input(page, "Title").evaluate((control) => control === window.retainedTitleControl), true);
    });

    /** Typed multiselect choices retain their JSON identities. */
    await scenario("typed multiselect choices retain their JSON identities", async (page) => {
      // Arrange.
      // Act.
      await field(page, "tags").getByRole("checkbox", { name: "Numeric", exact: true }).check();
      const current = (await values(page)).tags;
      // Assert.
      assert.equal(current.includes(1), true);
      assert.equal(current.includes("1"), true);
      await field(page, "tags").getByRole("checkbox", { name: "Text", exact: true }).uncheck();
      assert.deepEqual((await values(page)).tags, [1]);
    });

    /** String-list rows add, edit and remove arrays within their declared limit. */
    await scenario("string-list rows add, edit and remove arrays within their declared limit", async (page) => {
      // Arrange.
      // Act.
      await field(page, "entries").getByRole("button", { name: "Add item", exact: true }).click();
      await field(page, "entries").getByRole("textbox", { name: "entries item 2", exact: true }).fill("B");
      await field(page, "entries").getByRole("button", { name: "Add item", exact: true }).click();
      // Assert.
      await expect(field(page, "entries").getByRole("button", { name: "Add item", exact: true })).toBeDisabled();
      assert.deepEqual((await values(page)).entries, ["A", "B", ""]);
      await field(page, "entries").getByRole("button", { name: "Remove item 2", exact: true }).click();
      assert.deepEqual((await values(page)).entries, ["A", ""]);
      await expect(field(page, "entries").getByRole("button", { name: "Add item", exact: true })).toBeEnabled();
    });

    /** JSON editing preserves structured values and rejects invalid text. */
    await scenario("JSON editing preserves structured values and rejects invalid text", async (page) => {
      // Arrange.
      // Act.
      await input(page, "object").fill('{"nested":[1,true,null],"str":"kept"}');
      await input(page, "object").blur();
      // Assert.
      assert.deepEqual((await values(page)).object, { nested: [1, true, null], str: "kept" });
      await input(page, "object").fill("{invalid");
      await input(page, "object").blur();
      assert.deepEqual((await values(page)).object, { nested: [1, true, null], str: "kept" });
      await expect(field(page, "object").locator("[data-inspector-error]")).toBeVisible();
    });

    /** Numeric slider and exact number commits share normalized bounds. */
    await scenario("numeric slider and exact number commits share normalized bounds", async (page) => {
      // Arrange.
      const number = field(page, "count").getByRole("spinbutton");
      // Act.
      await number.fill("20");
      await number.blur();
      // Assert.
      assert.equal((await values(page)).count, 10);
      await expect(field(page, "count").getByRole("slider")).toHaveValue("10");
      await field(page, "count")
        .getByRole("slider")
        .evaluate((slider) => {
          slider.value = "3";
          slider.dispatchEvent(new Event("input", { bubbles: true }));
          slider.dispatchEvent(new Event("change", { bubbles: true }));
        });
      assert.equal((await values(page)).count, 3);
      await expect(field(page, "count").getByRole("spinbutton")).toHaveValue("3");
    });

    /** Normalized conditions change visibility without clearing authored data. */
    await scenario("normalized conditions change visibility without clearing authored data", async (page) => {
      // Arrange.
      await expect(field(page, "conditional")).toBeVisible();
      // Act.
      await input(page, "enabled").uncheck();
      // Assert.
      await expect(field(page, "conditional")).toBeHidden();
      assert.equal((await values(page)).conditional, "shown");
      await input(page, "enabled").check();
      await expect(input(page, "conditional")).toHaveValue("shown");
    });

    /** Delayed controls commit on Enter and do not duplicate the blur transaction. */
    await scenario("delayed controls commit on Enter and do not duplicate the blur transaction", async (page) => {
      // Arrange.
      // Act.
      await input(page, "delayed").fill("After");
      // Assert.
      assert.equal((await values(page)).delayed, "Before");
      await input(page, "delayed").press("Enter");
      assert.equal((await values(page)).delayed, "After");
      await page.locator("#host-control").click();
      await page.evaluate(() => {
        first.model.undo();
        first.refresh();
      });
      assert.equal((await values(page)).delayed, "Before");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Retries rejected delayed text and JSON without changing the pending input. */
    await scenario("retries rejected delayed text and JSON without changing the pending input", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        remountInspector({
          policy: {
            evaluate({ proposed }) {
              if (!window.allowInspectorFieldEdit) {
                return {
                  kind: "reject",
                  diagnostics: [{ severity: "error", code: "locked", message: "Field is locked" }],
                };
              }

              return { kind: "accept", document: proposed };
            },
          },
        });
      });

      // Act.
      const attempts = [
        { id: "delayed", pending: "After", before: "Before", after: "After", trigger: (control) => control.press("Enter") },
        {
          id: "object",
          pending: '{"nested":[2]}',
          before: { nested: [9] },
          after: { nested: [2] },
          trigger: async (control) => {
            await control.focus();
            await control.blur();
          },
        },
      ];
      // Assert.
      for (const { id, pending, before, after, trigger } of attempts) {
        const control = input(page, id);
        const feedback = page.locator("#one").getByRole("status").filter({ hasText: "Field is locked" });
        await page.evaluate(() => {
          window.allowInspectorFieldEdit = false;
        });
        const changeId = await page.evaluate(() => first.model.changeId);
        await control.fill(pending);
        await trigger(control);
        await expect(feedback).toBeVisible();
        await expect(control).toHaveValue(pending);
        assert.deepEqual((await values(page))[id], before);
        assert.equal(await page.evaluate(() => first.model.changeId), changeId);

        await page.evaluate(() => {
          window.allowInspectorFieldEdit = true;
        });
        await trigger(control);
        assert.deepEqual((await values(page))[id], after);
        await expect(feedback).toHaveCount(0);
      }
    });

    /** Retained delayed and JSON controls accept a previous value after external edits. */
    await scenario("retained delayed and JSON controls accept a previous value after external edits", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() =>
        first.model.transact("External values", (draft) => {
          draft.set({ kind: "node", id: "a" }, ["values", "delayed"], "External");
          draft.set({ kind: "node", id: "a" }, ["values", "object"], { nested: [2] });
        }),
      );
      // Assert.
      await expect(input(page, "delayed")).toHaveValue("External");
      await input(page, "delayed").fill("Before");
      await input(page, "delayed").blur();
      assert.equal((await values(page)).delayed, "Before");
      await input(page, "object").fill(JSON.stringify({ nested: [9] }, null, 2));
      await input(page, "object").blur();
      assert.deepEqual((await values(page)).object, { nested: [9] });
      await input(page, "delayed").fill("Pending");
      await page.evaluate(() =>
        first.model.transact("Unrelated update", (draft) =>
          draft.set({ kind: "node", id: "a" }, ["values", "Title"], "Unrelated"),
        ),
      );
      await input(page, "delayed").blur();
      assert.equal((await values(page)).delayed, "Pending");
    });

    /** Cloned defaults and direct dependency resets form one undoable transaction. */
    await scenario("cloned defaults and direct dependency resets form one undoable transaction", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        remountInspector({
          fields: [
            field("source"),
            field("dependent", "json", { value: { type: "any" }, dependsOn: ["source"], defaultValue: { list: [null, 1] } }),
            field("transitive", "text", { dependsOn: ["dependent"], defaultValue: "reset" }),
          ],
          values: { source: "Before", dependent: { list: [9] }, transitive: "keep", opaque: { keep: true } },
        });
      });
      // Act.
      await input(page, "source").fill("After");
      // Assert.
      assert.deepEqual(await values(page), {
        source: "After",
        dependent: { list: [null, 1] },
        transitive: "keep",
        opaque: { keep: true },
      });
      await page.evaluate(() => {
        first.model.undo();
        first.refresh();
      });
      assert.deepEqual(await values(page), {
        source: "Before",
        dependent: { list: [9] },
        transitive: "keep",
        opaque: { keep: true },
      });
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      await page.evaluate(() => {
        first.model.redo();
        first.refresh();
      });
      assert.deepEqual((await values(page)).dependent, { list: [null, 1] });
    });

    /** Explicit reset restores cloned defaults and undo restores the authored container. */
    await scenario("explicit reset restores cloned defaults and undo restores the authored container", async (page) => {
      // Arrange.
      // Act.
      await page.locator('#one [data-inspector-reset="object"]').click();
      // Assert.
      assert.deepEqual((await values(page)).object, { nested: [1, null] });
      await page.evaluate(() => {
        first.model.undo();
        first.refresh();
      });
      assert.deepEqual((await values(page)).object, { nested: [9] });
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      assert.deepEqual(
        await page.evaluate(
          () => first.model.snapshot.schema.nodes[0].fields.find((field) => field.id === "object").defaultValue,
        ),
        { nested: [1, null] },
      );
    });

    /** Node blocks, connection components and document fields use their exact targets. */
    await scenario("node blocks, connection components and document fields use their exact targets", async (page) => {
      // Arrange.
      await page.evaluate(() => selectInspector("block", "part-a"));
      await expect(input(page, "message")).toHaveValue("Node detail");
      // Act.
      await input(page, "message").fill("Edited node detail");
      // Assert.
      assert.equal(
        await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.parts[0].values.message),
        "Edited node detail",
      );
      await page.evaluate(() => selectInspector("connection", "link-a"));
      await expect(input(page, "caption")).toHaveValue("A link");
      await input(page, "caption").fill("Edited link");
      await page.evaluate(() => selectInspector("block", "edge-part"));
      await expect(input(page, "message")).toHaveValue("Connection detail");
      await input(page, "message").fill("Edited connection detail");
      assert.equal(
        await page.evaluate(() => first.model.snapshot.document.connections[0].blocks.parts[0].values.message),
        "Edited connection detail",
      );
      await page.evaluate(() => {
        first.setPanelVisible("properties", false);
        first.setPanelVisible("document", true);
      });
      await expect(input(page, "documentTitle")).toHaveValue("A document");
      await input(page, "documentTitle").fill("Edited document");
      assert.equal(await page.evaluate(() => first.model.snapshot.document.values.documentTitle), "Edited document");
    });

    /** Nested groups honor explicit metadata over normalized group paths and preserve order. */
    await scenario("nested groups honor explicit metadata over normalized group paths and preserve order", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        remountInspector({
          fields: [
            field("late", "text", {
              order: 10,
              group: "Ignored",
              metadata: [{ name: "BoxGroup", values: { groupId: "General/Detail", centerLabel: true } }],
            }),
            field("early", "text", { order: -10, group: "General" }),
            field("folded", "text", { metadata: [{ name: "FoldoutGroup", values: { groupId: "Advanced", expanded: false } }] }),
            field("heading", "text", {
              metadata: [
                {
                  name: "TitleGroup",
                  values: { groupId: "Guidance", subtitle: "Help for authors", titleAlignment: "Right", boldTitle: false },
                },
              ],
            }),
          ],
          values: { early: "First", late: "Last", folded: "Keep", heading: "Title" },
        });
      });
      const general = page.locator('#one [data-inspector-group="General"]');
      await expect(general.locator('[data-inspector-group="General/Detail"]')).toBeVisible();
      await expect(page.locator('#one [data-inspector-group="Ignored"]')).toHaveCount(0);
      assert.deepEqual(
        await general.locator("[data-inspector-field]").evaluateAll((nodes) => nodes.map((node) => node.dataset.inspectorField)),
        ["early", "late"],
      );
      const folded = page.locator('#one details[data-inspector-group="Advanced"]');
      await expect(input(page, "folded")).toBeHidden();
      // Act.
      await folded.locator("summary").click();
      // Assert.
      await expect(input(page, "folded")).toBeVisible();
      await input(page, "folded").fill("Retained foldout");
      await expect(folded).toHaveAttribute("open", "");
      await expect(page.locator('#one [data-inspector-group="Guidance"]')).toContainText("Help for authors");
    });

    /** Tab pages support keyboard selection and retain the selected page after edits. */
    await scenario("tab pages support keyboard selection and retain the selected page after edits", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        const tab = (tabName) => [
          { name: "TabGroup", values: { groupId: "settings", tabName, useFixedHeight: true, paddingless: true } },
        ];
        remountInspector({
          fields: [
            field("firstPage", "text", { metadata: tab("General") }),
            field("secondPage", "text", { metadata: tab("Details") }),
          ],
          values: { firstPage: "One", secondPage: "Two" },
        });
      });
      const general = page.locator("#one").getByRole("tab", { name: "General", exact: true });
      const details = page.locator("#one").getByRole("tab", { name: "Details", exact: true });
      await expect(general).toHaveAttribute("aria-selected", "true");
      await general.focus();
      // Act.
      await general.press("ArrowRight");
      // Assert.
      await expect(details).toHaveAttribute("aria-selected", "true");
      await expect(input(page, "firstPage")).toBeHidden();
      await input(page, "secondPage").fill("Edited details");
      await expect(details).toHaveAttribute("aria-selected", "true");
      await details.press("Home");
      await expect(input(page, "firstPage")).toHaveValue("One");
      await general.press("End");
      await expect(input(page, "secondPage")).toHaveValue("Edited details");
    });

    /** Conditional tab pages fall back to a visible page without clearing values. */
    await scenario("conditional tab pages fall back to a visible page without clearing values", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        remountInspector({
          fields: [
            field("showDetails", "boolean"),
            field("general", "text", { metadata: [{ name: "TabGroup", values: { groupId: "settings", tabName: "General" } }] }),
            field("details", "text", {
              metadata: [
                { name: "TabGroup", values: { groupId: "settings", tabName: "Details" } },
                { name: "ShowIfGroup", values: { groupId: "settings/Details", condition: "showDetails" } },
              ],
            }),
          ],
          values: { showDetails: true, general: "General value", details: "Retained details" },
        });
      });
      // Act.
      await page.locator("#one").getByRole("tab", { name: "Details", exact: true }).click();
      await input(page, "showDetails").uncheck();
      // Assert.
      await expect(page.locator("#one").getByRole("tab", { name: "General", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(page.locator("#one").getByRole("tab", { name: "Details", exact: true })).toBeHidden();
      assert.equal((await values(page)).details, "Retained details");
    });

    /** Hidden serialized fields drive group conditions through their exact schema IDs. */
    await scenario("hidden serialized fields drive group conditions through their exact schema IDs", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        remountInspector({
          fields: [
            field("hidden-control", "boolean", {
              binding: ["values", "Gate"],
              metadata: [{ name: "HideInInspector", values: {} }],
            }),
            field("shown", "text", {
              metadata: [{ name: "ShowIfGroup", values: { groupId: "Shown", condition: "hidden-control" } }],
            }),
            field("hidden", "text", {
              metadata: [{ name: "HideIfGroup", values: { groupId: "Hidden", condition: "hidden-control" } }],
            }),
            field("wrongCase", "text", {
              metadata: [{ name: "ShowIfGroup", values: { groupId: "Wrong case", condition: "Hidden-Control" } }],
            }),
          ],
          values: { Gate: true, "hidden-control": false, shown: "Shown value", hidden: "Hidden value", wrongCase: "Preserved" },
        });
      });
      await expect(field(page, "hidden-control")).toHaveCount(0);
      await expect(field(page, "shown")).toBeVisible();
      await expect(field(page, "hidden")).toBeHidden();
      await expect(field(page, "wrongCase")).toBeHidden();
      // Act.
      await page.evaluate(() => {
        first.model.transact("Change hidden gate", (draft) => draft.set({ kind: "node", id: "a" }, ["values", "Gate"], false));
        first.refresh();
      });
      // Assert.
      await expect(field(page, "shown")).toBeHidden();
      await expect(field(page, "hidden")).toBeVisible();
      await expect(field(page, "wrongCase")).toBeHidden();
      assert.deepEqual(await values(page), {
        Gate: false,
        "hidden-control": false,
        shown: "Shown value",
        hidden: "Hidden value",
        wrongCase: "Preserved",
      });
    });

    /** Fixed-height tabs reserve the natural tallest page and retire inactive keyboard controls. */
    await scenario("fixed-height tabs reserve the natural tallest page and retire inactive keyboard controls", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        const tab = (tabName) => ({ name: "TabGroup", values: { groupId: "natural-height", tabName, useFixedHeight: true } });
        remountInspector({
          fields: [
            field("short", "text", { metadata: [tab("Short")] }),
            field("tall", "text", { metadata: [tab("Tall"), { name: "MultiLineProperty", values: { lines: 20 } }] }),
          ],
          values: { short: "Short value", tall: "Tall value" },
        });
      });
      const group = page.locator('#one [data-inspector-group="natural-height"]');
      const shortPage = group.getByRole("tabpanel", { name: "Short", exact: true, includeHidden: true });
      const tallPage = group.getByRole("tabpanel", { name: "Tall", exact: true, includeHidden: true });
      const before = await group.evaluate((element) => element.getBoundingClientRect().height);
      assert.ok(before > 350, `tall content determines the group height (${before}px)`);
      assert.equal(await tallPage.evaluate((element) => element.inert), true);
      await expect(tallPage).toHaveAttribute("aria-hidden", "true");
      // Act.
      await group.getByRole("tab", { name: "Tall", exact: true }).click();
      // Assert.
      await expect(input(page, "tall")).toBeVisible();
      const after = await group.evaluate((element) => element.getBoundingClientRect().height);
      assert.ok(Math.abs(before - after) <= 1, `page switching keeps natural height (${before} -> ${after})`);
      assert.equal(await shortPage.evaluate((element) => element.inert), true);
      await expect(shortPage).toHaveAttribute("aria-hidden", "true");
      const pageGeometry = await tallPage.evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        scroll: element.scrollHeight,
        client: element.clientHeight,
      }));
      assert.ok(pageGeometry.height > 350, "the tall page has its natural content height");
      assert.ok(pageGeometry.scroll <= pageGeometry.client + 1, "the page does not clip its content behind a fixed scroll area");
      await input(page, "short").evaluate((element) => element.focus());
      assert.equal(await input(page, "short").evaluate((element) => element === element.getRootNode().activeElement), false);
    });

    /** Toggle groups disable child editing while leaving their boolean controller usable. */
    await scenario("toggle groups disable child editing while leaving their boolean controller usable", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        const metadata = [{ name: "ToggleGroup", values: { groupId: "Options", toggleMember: "on", title: "Enable options" } }];
        remountInspector({
          fields: [field("on", "boolean", { metadata }), field("child", "text", { metadata })],
          values: { on: false, child: "Retained child" },
        });
      });
      await expect(input(page, "child")).toBeDisabled();
      await expect(
        page.locator('#one [data-inspector-group="Options"]').getByRole("checkbox", { includeHidden: true }),
      ).toHaveCount(1);
      // Act.
      await page.locator("#one").getByRole("checkbox", { name: "Enable options", exact: true }).check();
      // Assert.
      await expect(input(page, "child")).toBeEnabled();
      await expect(
        page.locator('#one [data-inspector-group="Options"]').getByRole("checkbox", { includeHidden: true }),
      ).toHaveCount(1);
      await input(page, "child").fill("Edited child");
      await page.locator("#one").getByRole("checkbox", { name: "Enable options", exact: true }).uncheck();
      assert.equal((await values(page)).child, "Edited child");
    });

    /** Static decorations render messages, suffixes, tooltips and read-only values. */
    await scenario("static decorations render messages, suffixes, tooltips and read-only values", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        const fixture = inspectorFixture();
        fixture.schema.nodes[0].metadata = [{ name: "TypeInfoBox", values: { message: "Type guidance" } }];
        fixture.schema.nodes[0].fields = [
          field("decorated", "text", {
            required: true,
            requiredMessage: "Supply this value",
            metadata: [
              {
                name: "Title",
                values: { title: "Field heading", subtitle: "Field subheading", bold: true, horizontalLine: true },
              },
              { name: "InfoBox", values: { message: "Field warning", messageType: "Warning" } },
              { name: "DetailedInfoBox", values: { message: "More help", details: "Expanded explanation" } },
              { name: "SuffixLabel", values: { label: "units", overlay: true } },
              { name: "PropertyTooltip", values: { tooltip: "Hover guidance" } },
              { name: "GUIColor", values: { color: "#248a50" } },
              { name: "PropertySpace", values: { spaceBefore: 12, spaceAfter: 8 } },
              { name: "Indent", values: { indent: 1 } },
            ],
          }),
          field("read", "text", {
            metadata: [{ name: "DisplayAsString", values: { fontSize: 18, textAlignment: "right", overflow: true } }],
          }),
        ];
        fixture.document.nodes[0].values = { decorated: "Value", read: { raw: [1, true] } };
        remountInspector(fixture);
      });
      const properties = page.locator('#one [data-panel-id="properties"]');
      for (const text of ["Type guidance", "Field heading", "Field subheading", "Field warning", "More help", "units"]) {
        await expect(properties).toContainText(text);
      }
      await expect(field(page, "decorated").getByLabel("Supply this value", { exact: true })).toHaveAttribute(
        "title",
        "Supply this value",
      );
      // Act.
      await field(page, "decorated").locator("summary").click();
      // Assert.
      await expect(field(page, "decorated")).toContainText("Expanded explanation");
      await expect(field(page, "decorated")).toHaveAttribute("title", "Hover guidance");
      await expect(field(page, "read").getByRole("textbox")).toHaveAttribute("aria-readonly", "true");
      await expect(field(page, "read")).toContainText('{"raw":[1,true]}');
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Long overlay suffixes reserve their intrinsic width in compact inspectors. */
    await scenario(
      "long overlay suffixes reserve their intrinsic width in compact inspectors",
      async (page) => {
        // Arrange.
        await page.evaluate(() => {
          const { field } = inspectorFixture();
          document.getElementById("one").style.width = "360px";
          remountInspector({
            fields: [
              field("distance", "text", {
                metadata: [{ name: "SuffixLabel", values: { label: "kilometres per operating cycle", overlay: true } }],
              }),
            ],
            values: { distance: "Keep the complete authored value" },
          });
        });
        await expect.poll(() => page.evaluate(() => first.uiSnapshot.compact)).toBe(true);
        await expect(input(page, "distance")).toHaveValue("Keep the complete authored value");
        const checkGeometry = async () => {
          const geometry = await field(page, "distance")
            .locator(".fg-inspector-suffix")
            .evaluate((frame) => {
              const input = frame.querySelector("input"),
                suffix = frame.querySelector("span");
              const outer = frame.getBoundingClientRect(),
                editor = input.getBoundingClientRect(),
                label = suffix.getBoundingClientRect(),
                style = getComputedStyle(input);
              return {
                frame: { left: outer.left, right: outer.right },
                suffix: { left: label.left, right: label.right },
                content: {
                  left: editor.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
                  right: editor.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
                },
                scroll: frame.scrollWidth,
                client: frame.clientWidth,
                label: suffix.textContent,
              };
            });
          assert.equal(geometry.label, "kilometres per operating cycle");
          assert.ok(
            geometry.suffix.left >= geometry.frame.left && geometry.suffix.right <= geometry.frame.right + 1,
            "the complete suffix stays within its control frame",
          );
          assert.ok(geometry.content.right <= geometry.suffix.left + 1, "the text editing region does not overlap the suffix");
          assert.ok(geometry.content.right - geometry.content.left >= 40, "the value retains usable editing space");
          assert.ok(geometry.scroll <= geometry.client + 1, "the shared control frame does not overflow horizontally");
        };
        await checkGeometry();
        // Act.
        await input(page, "distance").fill("Edited complete authored value");
        // Assert.
        assert.equal((await values(page)).distance, "Edited complete authored value");
        await checkGeometry();
      },
      600,
    );

    /** Enum buttons, paging and inverse multiselect preserve authored values. */
    await scenario("enum buttons, paging and inverse multiselect preserve authored values", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        const options = {
          kind: "static",
          items: [
            { value: "a", label: "Alpha" },
            { value: "b", label: "Beta" },
          ],
        };
        remountInspector({
          fields: [
            field("toggle", "select", { options, metadata: [{ name: "EnumToggleButtons", values: {} }] }),
            field("page", "select", { options, metadata: [{ name: "EnumPaging", values: {} }] }),
            field("inverse", "multiselect", {
              value: { type: "array", items: { type: "string" } },
              options,
              metadata: [{ name: "SelectionList", values: { storesUnselectedValues: true } }],
            }),
          ],
          values: { toggle: "a", page: "a", inverse: [] },
        });
      });
      // Act.
      await field(page, "toggle").getByRole("button", { name: "Beta", exact: true }).click();
      // Assert.
      assert.equal((await values(page)).toggle, "b");
      await expect(field(page, "page").getByRole("button", { name: "Previous value", exact: true })).toBeDisabled();
      await field(page, "page").getByRole("button", { name: "Next value", exact: true }).click();
      assert.equal((await values(page)).page, "b");
      await expect(field(page, "page").getByRole("button", { name: "Next value", exact: true })).toBeDisabled();
      await expect(field(page, "inverse").getByRole("checkbox", { name: "Alpha", exact: true })).toBeChecked();
      await field(page, "inverse").getByRole("checkbox", { name: "Beta", exact: true }).uncheck();
      assert.deepEqual((await values(page)).inverse, ["b"]);
    });

    /** Numeric wrap, meter and multiline bounds remain synchronized after edits. */
    await scenario("numeric wrap, meter and multiline bounds remain synchronized after edits", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        remountInspector({
          fields: [
            field("wrapped", "number", {
              metadata: [
                { name: "Wrap", values: { minimum: 0, maximum: 10 } },
                {
                  name: "ProgressBar",
                  values: { minimum: 0, maximum: 10, red: 0, green: 1, blue: 0, segmented: true, height: 24 },
                },
              ],
            }),
            field("fixed", "text", { metadata: [{ name: "MultiLineProperty", values: { lines: 4 } }] }),
            field("expanding", "text", { metadata: [{ name: "TextArea", values: { minimumLines: 2, maximumLines: 5 } }] }),
          ],
          values: { wrapped: 10, fixed: "Fixed", expanding: "Expanding" },
        });
      });
      await expect(field(page, "wrapped").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "10");
      const segmented = await field(page, "wrapped")
        .getByRole("progressbar")
        .evaluate((meter) => {
          const fill = meter.querySelector(".fg-inspector-progress-fill");
          const overlay = getComputedStyle(meter, "::after");
          return {
            image: overlay.backgroundImage,
            position: overlay.position,
            insets: [overlay.top, overlay.right, overlay.bottom, overlay.left],
            fill: fill.getBoundingClientRect().width,
            meter: meter.getBoundingClientRect().width,
          };
        });
      assert.match(segmented.image, /gradient/, "segment dividers remain visible on the filled layer at full progress");
      assert.equal(segmented.position, "absolute");
      assert.deepEqual(segmented.insets, ["0px", "0px", "0px", "0px"], "the segment overlay covers the visible meter");
      assert.ok(Math.abs(segmented.fill - segmented.meter) <= 1, "the segmented fill reaches the full progress width");
      // Act.
      await input(page, "wrapped").fill("12");
      // Assert.
      assert.equal((await values(page)).wrapped, 2);
      await expect(field(page, "wrapped").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
      await expect(input(page, "fixed")).toHaveAttribute("rows", "4");
      await expect(input(page, "expanding")).toHaveAttribute("rows", "2");
    });

    /** Expanding text areas measure initial and edited content within declared row bounds. */
    await scenario("expanding text areas measure initial and edited content within declared row bounds", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        remountInspector({
          fields: [
            field("expanding", "text", { metadata: [{ name: "TextArea", values: { minimumLines: 2, maximumLines: 5 } }] }),
          ],
          values: { expanding: "First\nSecond\nThird\nFourth" },
        });
      });
      const geometry = () =>
        input(page, "expanding").evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            height: element.getBoundingClientRect().height,
            line: parseFloat(style.lineHeight),
            extra:
              parseFloat(style.paddingTop) +
              parseFloat(style.paddingBottom) +
              parseFloat(style.borderTopWidth) +
              parseFloat(style.borderBottomWidth),
            scroll: element.scrollHeight,
            client: element.clientHeight,
            overflow: style.overflowY,
          };
        });
      const initialStyle = await geometry();
      await expect.poll(async () => (await geometry()).height).toBeGreaterThan(initialStyle.line * 3.5 + initialStyle.extra);
      const initial = await geometry();
      assert.ok(initial.height <= initial.line * 4.5 + initial.extra, "initial four lines expand naturally");
      // Act.
      await input(page, "expanding").fill("Short");
      // Assert.
      await expect.poll(async () => (await geometry()).height).toBeLessThan(initial.line * 2.5 + initial.extra);
      const short = await geometry();
      assert.ok(short.height >= short.line * 2 + short.extra - 2, "minimum rows determine the short editor height");
      await input(page, "expanding").fill("First\nSecond\nThird");
      await expect.poll(async () => (await geometry()).height).toBeGreaterThan(short.height + short.line / 2);
      const medium = await geometry();
      assert.ok(
        medium.height < initial.height - initial.line / 2,
        "edited three-line content grows without reaching four-line height",
      );
      await input(page, "expanding").fill(Array.from({ length: 20 }, (_, index) => `Line ${index}`).join("\n"));
      await expect.poll(async () => (await geometry()).height).toBeGreaterThan(medium.line * 4.5 + medium.extra);
      const capped = await geometry();
      assert.ok(capped.height <= capped.line * 5 + capped.extra + 2, "maximum rows cap the textarea height");
      assert.ok(capped.scroll > capped.client, "overflowing content remains available through scrolling");
      assert.equal(capped.overflow, "auto");
      assert.equal((await values(page)).expanding.split("\n").length, 20);
    });

    for (const container of ["tab", "foldout"]) {
      /** Opening a the selected case measures loaded multiline content without typing. */
      await scenario(`opening a ${container} measures loaded multiline content without typing`, async (page) => {
        // Arrange.
        await page.evaluate((container) => {
          const { field } = inspectorFixture();
          const metadata = [{ name: "TextArea", values: { minimumLines: 2, maximumLines: 6 } }];
          const fields = [];
          if (container === "tab") {
            fields.push(
              field("short", "text", {
                metadata: [{ name: "TabGroup", values: { groupId: "pages", tabName: "General", useFixedHeight: false } }],
              }),
            );
            metadata.push({ name: "TabGroup", values: { groupId: "pages", tabName: "Details", useFixedHeight: false } });
          } else {
            metadata.push({ name: "FoldoutGroup", values: { groupId: "Advanced", expanded: false } });
          }
          fields.push(field("loaded", "text", { metadata }));
          remountInspector({ fields, values: { short: "Short value", loaded: "First\nSecond\nThird\nFourth" } });
        }, container);
        await expect(input(page, "loaded")).toBeHidden();
        // Act.
        if (container === "tab") {
          await page.locator("#one").getByRole("tab", { name: "Details", exact: true }).click();
        } else {
          await page.locator('#one details[data-inspector-group="Advanced"] summary').click();
        }
        // Assert.
        await expect(input(page, "loaded")).toBeVisible();
        const geometry = () =>
          input(page, "loaded").evaluate((element) => {
            const style = getComputedStyle(element);
            return {
              height: element.getBoundingClientRect().height,
              line: parseFloat(style.lineHeight),
              extra:
                parseFloat(style.paddingTop) +
                parseFloat(style.paddingBottom) +
                parseFloat(style.borderTopWidth) +
                parseFloat(style.borderBottomWidth),
            };
          });
        const metrics = await geometry();
        await expect.poll(async () => (await geometry()).height).toBeGreaterThan(metrics.line * 3.5 + metrics.extra);
        const opened = await geometry();
        assert.ok(
          opened.height <= opened.line * 4.5 + opened.extra,
          "the opened editor reflects its four loaded lines without reaching its maximum",
        );
        assert.equal((await values(page)).loaded, "First\nSecond\nThird\nFourth");
        assert.equal(await page.evaluate(() => first.model.canUndo), false);
      });
    }

    /** Same-selection edits preserve a scrolled inspector and keyboard text ownership. */
    await scenario("same-selection edits preserve a scrolled inspector and keyboard text ownership", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const { field } = inspectorFixture();
        remountInspector({
          fields: Array.from({ length: 35 }, (_, index) => field(`row${index}`)),
          values: Object.fromEntries(Array.from({ length: 35 }, (_, index) => [`row${index}`, `Value ${index}`])),
        });
      });
      await input(page, "row30").scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => first.panelBody("properties").scrollTop);
      assert.ok(before > 0);
      // Act.
      await input(page, "row30").fill("Edited lower field");
      const after = await page.evaluate(() => first.panelBody("properties").scrollTop);
      // Assert.
      assert.ok(Math.abs(after - before) < 3, `inspector scroll preserved (${before} -> ${after})`);
      await expect(input(page, "row30")).toBeFocused();
      await input(page, "row30").press("Control+z");
      assert.equal(await page.evaluate(() => first.model.canUndo), true, "text shortcut does not consume model history");
    });

    /** Unknown schemas expose read-only raw data without discarding content. */
    await scenario("unknown schemas expose read-only raw data without discarding content", async (page) => {
      // Arrange.
      const original = await page.evaluate(() => first.model.snapshot.document);
      await page.evaluate(() => selectInspector("node", "foreign"));
      // Act and assert.
      await expect(page.locator('#one [data-panel-id="properties"] [data-inspector-raw]')).toContainText('"preserve": true');
      await expect(page.locator('#one [data-panel-id="properties"] [data-inspector-field]')).toHaveCount(0);
      await page.evaluate(() => selectInspector("block", "unknown-part"));
      await expect(page.locator('#one [data-panel-id="properties"] [data-inspector-raw]')).toContainText('"opaque": "block"');
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), original);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Incompatible authored containers remain inspectable while invalid nested bindings suspend safely. */
    await scenario(
      "incompatible authored containers remain inspectable while invalid nested bindings suspend safely",
      async (page) => {
        // Arrange.
        await page.evaluate(() => {
          const fixture = inspectorFixture(),
            { field } = fixture;
          const nested = { source: "target", path: ["values", "details", "name"] };
          fixture.schema.nodes[0].fields = [
            field("Title"),
            field("nested", "text", { binding: ["values", "details", "name"] }),
            field("conditional", "text", { visibleWhen: { kind: "compare", input: nested, operator: "truthy" } }),
            optionField("remote", {
              options: {
                kind: "operation",
                operation: { operationId: "choices", request: nested },
                items: ["rows"],
                value: ["id"],
                label: ["label"],
              },
            }),
          ];
          fixture.schema.nodes[0].actions = [
            { id: "nested-action", label: "Nested action", operation: { operationId: "mutate", request: nested } },
          ];
          fixture.document.nodes[0].values = { Title: "Initial", details: [], conditional: "Preserved condition" };
          remountInspector(fixture);
        });
        await expect(input(page, "Title")).toHaveValue("Initial");
        await expect(input(page, "nested")).toHaveValue("");
        await expect(input(page, "nested")).toBeDisabled();
        await expect(field(page, "nested").locator("[data-inspector-error]:visible")).toContainText(
          "Authored data is preserved",
        );
        await expect(field(page, "conditional")).toBeHidden();
        await expect(input(page, "remote")).toBeDisabled();
        await expect(page.locator('#one [data-inspector-action="nested-action"]')).toBeDisabled();
        const properties = page.locator('#one [data-panel-id="properties"]');
        // Act.
        await properties.locator("summary").filter({ hasText: "Authored data" }).click();
        // Assert.
        await expect(properties.locator("[data-inspector-raw]")).toContainText('"details": []');
        assert.equal(await page.evaluate(() => first.model.canUndo), false);
        assert.equal(await page.evaluate(() => optionCalls.length), 0);
        assert.equal(await page.evaluate(() => actionCalls.length), 0);
        await input(page, "nested").evaluate((element) => {
          element.value = "Cannot replace the array";
          element.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await expect(field(page, "nested").locator("[data-inspector-error]:visible")).toContainText(
          "Authored data is preserved",
        );
        assert.deepEqual(await values(page), { Title: "Initial", details: [], conditional: "Preserved condition" });
        assert.equal(await page.evaluate(() => first.model.canUndo), false);
        await input(page, "Title").fill("Unrelated edit");
        assert.deepEqual(await values(page), { Title: "Unrelated edit", details: [], conditional: "Preserved condition" });
        assert.equal(await page.evaluate(() => optionCalls.length), 0);
        assert.equal(await page.evaluate(() => actionCalls.length), 0);
      },
    );

    /** Shares one pending raw request while independently projecting typed field options. */
    await scenario("shares one pending raw request while independently projecting typed field options", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        optionsMode = "deferred";
        const firstField = optionField("remote");
        const secondField = optionField("code", {
          options: { ...structuredClone(firstField.options), value: ["code"], label: ["code"] },
        });
        remountInspector({ fields: [firstField, secondField] });
      });
      await expect.poll(() => page.evaluate(() => pendingOptions.length)).toBe(1);
      await input(page, "remote").evaluate((control) => {
        window.retainedRemoteControl = control;
      });
      // Act.
      await page.evaluate(() => pendingOptions[0].resolve({ rows: optionRows }));
      // Assert.
      await expect(input(page, "remote").locator("option")).toContainText(["One", "Two"]);
      assert.equal(
        await input(page, "remote").evaluate((control) => control === window.retainedRemoteControl),
        true,
        "option arrival retains the select control",
      );
      await expect(input(page, "code").locator("option")).toContainText(["one", "two"]);
      await choose(input(page, "remote"), "Two");
      assert.equal((await values(page)).remote, 2);
      await expect.poll(() => page.evaluate(() => pendingOptions.length)).toBe(2);
      assert.notEqual(
        await page.evaluate(() => optionCalls[0].call.context.changeId),
        await page.evaluate(() => optionCalls[1].call.context.changeId),
        "a document edit changes the complete request context",
      );
      assert.deepEqual(
        await page.evaluate(() => optionCalls[0].call.request),
        await page.evaluate(() => optionCalls[1].call.request),
        "identical request inputs do not erase the editor change identity",
      );
      await page.evaluate(() => pendingOptions[1].resolve({ rows: optionRows }));
      await expect(input(page, "code").locator("option")).toContainText(["one", "two"]);
      await choose(input(page, "code"), "one");
      assert.equal((await values(page)).code, "one");
      assert.equal(await page.evaluate(() => optionCalls[0].call.context.selection.primary.id), "a");
    });

    /** Option failures disable controls, expose errors and allow explicit retry. */
    await scenario("option failures disable controls, expose errors and allow explicit retry", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        optionsMode = "error";
        remountInspector({ fields: [optionField("remote")] });
      });
      await expect(field(page, "remote").locator("[data-inspector-error]")).toContainText("Choice source unavailable");
      await expect(input(page, "remote")).toBeDisabled();
      await page.evaluate(() => {
        optionsMode = "auto";
      });
      // Act.
      await page.locator('#one [data-inspector-retry="remote"]').click();
      // Assert.
      await expect(input(page, "remote")).toBeEnabled();
      await choose(input(page, "remote"), "One");
      assert.equal((await values(page)).remote, 1);
    });

    /** Empty successful option responses remain distinct from failures. */
    await scenario("empty successful option responses remain distinct from failures", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        optionRows = [];
        remountInspector({ fields: [optionField("remote")] });
      });
      // Act and assert.
      await expect.poll(() => page.evaluate(() => optionCalls.length)).toBe(1);
      await expect(field(page, "remote").locator("[data-inspector-error]:visible")).toHaveCount(0);
      assert.equal(await input(page, "remote").locator("option").filter({ hasText: "One" }).count(), 0);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Missing required request paths suspend option loading while explicit null is supplied. */
    await scenario("missing required request paths suspend option loading while explicit null is supplied", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const remote = optionField("remote");
        remote.options.operation.request = { source: "target", path: ["values", "missing"] };
        remountInspector({ fields: [remote] });
      });
      // Act and assert.
      await expect(input(page, "remote")).toBeDisabled();
      assert.equal(await page.evaluate(() => optionCalls.length), 0);
      await page.evaluate(() => {
        const remote = optionField("remote");
        remote.options.operation.request = { source: "target", path: ["values", "nullable"] };
        remountInspector({ fields: [remote], values: { nullable: null } });
      });
      await expect.poll(() => page.evaluate(() => optionCalls.length)).toBe(1);
      assert.equal(await page.evaluate(() => optionCalls[0].call.request), null);
    });

    /** Command operations cannot load field options implicitly. */
    await scenario("command operations cannot load field options implicitly", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const remote = optionField("remote");
        remote.options.operation.operationId = "mutate";
        remountInspector({ fields: [remote] });
      });
      // Act and assert.
      await expect(field(page, "remote").locator("[data-inspector-error]:visible")).toContainText("read operation");
      await expect(input(page, "remote")).toBeDisabled();
      assert.equal(await page.evaluate(() => optionCalls.length), 0);
      assert.equal(await page.evaluate(() => actionCalls.length), 0);
    });

    /** Rapid selection retires older options and publishes only the current inspector. */
    await scenario("rapid selection retires older options and publishes only the current inspector", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        optionsMode = "deferred";
        remountInspector({ fields: [optionField("remote")] });
      });
      await expect.poll(() => page.evaluate(() => pendingOptions.length)).toBe(1);
      await page.evaluate(() => selectInspector("node", "b"));
      await expect.poll(() => page.evaluate(() => pendingOptions.length)).toBe(2);
      assert.equal(await page.evaluate(() => pendingOptions[0].signal.aborted), true);
      // Act.
      await page.evaluate(() => pendingOptions[1].resolve({ rows: [{ id: 8, label: "Current" }] }));
      // Assert.
      await expect(input(page, "remote").locator("option")).toContainText(["Current"]);
      await page.evaluate(() => pendingOptions[0].resolve({ rows: [{ id: 9, label: "Obsolete" }] }));
      await expect(input(page, "remote").locator("option").filter({ hasText: "Obsolete" })).toHaveCount(0);
      await expect(page.locator('#one [data-inspector-target="node:b"]')).toBeVisible();
    });

    /** Explicit actions use captured requests and apply graph results through history. */
    await scenario("explicit actions use captured requests and apply graph results through history", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = inspectorFixture();
        fixture.schema.nodes[0].actions = [inspectorAction()];
        remountInspector(fixture);
      });
      // Act.
      await page.locator('#one [data-inspector-action="apply"]').click();
      // Assert.
      await expect(input(page, "Title")).toHaveValue("Action result");
      assert.equal(await page.evaluate(() => actionCalls[0].request.request), "Initial");
      assert.equal(await page.evaluate(() => actionCalls[0].request.context.selection.primary.id), "a");
      await page.evaluate(() => {
        first.model.undo();
        first.refresh();
      });
      await expect(input(page, "Title")).toHaveValue("Initial");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Plain injected operations execute only after an explicit enabled action. */
    await scenario("plain injected operations execute only after an explicit enabled action", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => {
        window.operationCalls = [];
        const fixture = inspectorFixture();
        const action = inspectorAction();
        action.operation.operationId = "inspect";
        action.enabledWhen = { kind: "compare", input: { source: "target", path: ["values", "enabled"] }, operator: "truthy" };
        fixture.schema.nodes[0].actions = [action];
        fixture.document.nodes[0].values.enabled = false;
        remountInspector({
          ...fixture,
          actions: null,
          operations: {
            invoke(call) {
              operationCalls.push(call);
              return Promise.resolve({ result: "Inspected" });
            },
          },
        });
      });
      // Assert.
      await expect(page.locator('#one [data-inspector-action="apply"]')).toBeDisabled();
      assert.equal(await page.evaluate(() => operationCalls.length), 0);
      await input(page, "enabled").check();
      await page.locator('#one [data-inspector-action="apply"]').click();
      await expect(page.locator('#one [data-panel-id="properties"] [role="status"]:visible')).toContainText("Inspected");
      assert.equal(await page.evaluate(() => operationCalls.length), 1);
      assert.equal(await page.evaluate(() => operationCalls[0].request), "Initial");
      assert.equal((await values(page)).Title, "Initial");
    });

    /** Action failures and policy rejection keep the original graph and expose feedback. */
    await scenario("action failures and policy rejection keep the original graph and expose feedback", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        actionsMode = "error";
        const fixture = inspectorFixture();
        fixture.schema.nodes[0].actions = [inspectorAction()];
        remountInspector(fixture);
      });
      // Act.
      await page.locator('#one [data-inspector-action="apply"]').click();
      // Assert.
      await expect(page.locator("#one [data-inspector-error]:visible")).toContainText("Action unavailable");
      assert.equal((await values(page)).Title, "Initial");
      await page.evaluate(() => {
        actionsMode = "auto";
        const fixture = inspectorFixture();
        fixture.schema.nodes[0].actions = [inspectorAction()];
        remountInspector({
          ...fixture,
          policy: {
            evaluate: () => ({
              kind: "reject",
              diagnostics: [{ severity: "error", code: "locked", message: "Editing is locked" }],
            }),
          },
        });
      });
      await page.locator('#one [data-inspector-action="apply"]').click();
      await expect(page.locator("#one [data-inspector-error]:visible")).toContainText("Editing is locked");
      assert.equal((await values(page)).Title, "Initial");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Selection changes retire pending actions before they can replace a newer context. */
    await scenario("selection changes retire pending actions before they can replace a newer context", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        actionsMode = "deferred";
        const fixture = inspectorFixture();
        fixture.schema.nodes[0].actions = [inspectorAction()];
        remountInspector(fixture);
      });
      // Act.
      await page.locator('#one [data-inspector-action="apply"]').click();
      // Assert.
      await expect.poll(() => page.evaluate(() => pendingActions.length)).toBe(1);
      await page.evaluate(() => selectInspector("node", "b"));
      await page.evaluate(() => {
        const candidate = structuredClone(pendingActions[0].request.document);
        candidate.nodes[0].values.Title = "Stale action";
        pendingActions[0].resolve({ value: null, document: candidate });
      });
      await expect(input(page, "Title")).toHaveValue("Second");
      assert.equal((await values(page)).Title, "Initial");
      assert.equal(await page.evaluate(() => pendingActions[0].signal.aborted), true);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Intervening field edits retire pending graph actions for the same selected entity. */
    await scenario("intervening field edits retire pending graph actions for the same selected entity", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        actionsMode = "deferred";
        const fixture = inspectorFixture();
        fixture.schema.nodes[0].actions = [inspectorAction()];
        remountInspector(fixture);
      });
      // Act.
      await page.locator('#one [data-inspector-action="apply"]').click();
      // Assert.
      await expect.poll(() => page.evaluate(() => pendingActions.length)).toBe(1);
      await input(page, "Title").fill("Newer authored value");
      await page.evaluate(() => {
        const candidate = structuredClone(pendingActions[0].request.document);
        candidate.nodes[0].values.Title = "Obsolete action";
        pendingActions[0].resolve({ value: null, document: candidate });
      });
      await expect(input(page, "Title")).toHaveValue("Newer authored value");
      assert.equal(await page.evaluate(() => pendingActions[0].signal.aborted), true);
      await page.evaluate(() => {
        first.model.undo();
        first.refresh();
      });
      assert.equal((await values(page)).Title, "Initial");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Inspector instances isolate history and disposal retires pending work. */
    await scenario("inspector instances isolate history and disposal retires pending work", async (page) => {
      // Arrange.
      // Act.
      await input(page, "Title").fill("First only");
      // Assert.
      await expect(input(page, "Title", "two")).toHaveValue("Initial");
      assert.equal(await page.evaluate(() => second.model.canUndo), false);
      await page.evaluate(() => {
        optionsMode = "deferred";
        remountInspector({ fields: [optionField("remote")] });
      });
      await expect.poll(() => page.evaluate(() => pendingOptions.length)).toBe(1);
      await page.evaluate(() => {
        first.dispose();
        first.dispose();
        pendingOptions[0].resolve({ rows: optionRows });
      });
      assert.equal(await page.evaluate(() => pendingOptions[0].signal.aborted), true);
      await expect(page.locator("#one [data-flowgraph-workbench]")).toHaveCount(0);
      await expect(input(page, "Title", "two")).toHaveValue("Initial");
    });
  } finally {
    await browser.close();
    await server.close();
  }
}
