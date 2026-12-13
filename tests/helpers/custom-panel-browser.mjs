import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./http-server.mjs";

const panel = (page, id = "lookup", host = "one") => page.locator(`#${host} [data-custom-panel=${JSON.stringify(id)}]`);
const field = (page, id, panelId = "lookup", host = "one") =>
  panel(page, panelId, host).locator(`[data-panel-field=${JSON.stringify(id)}]`);
const input = (page, id, panelId = "lookup", host = "one") =>
  field(page, id, panelId, host).locator("input,textarea,select").first();
const action = (page, id, panelId = "form") => panel(page, panelId).locator(`[data-panel-action=${JSON.stringify(id)}]`);
const row = (page, label, panelId = "lookup") =>
  panel(page, panelId).locator('[data-panel-list="assets"]').getByRole("row").filter({ hasText: label });
const current = (page) => page.evaluate(() => first.model.snapshot.document);

/** Verifies generated panels from the installed artifact with focused in-memory providers. */
export async function verifyCustomPanelBrowser(parent, consumer) {
  const server = await serveConsumer(consumer);
  const browser = await chromium.launch();
  try {
    async function scenario(name, verify, width = 1440) {
      await parent.test(name, async () => {
        const context = await browser.newContext({ viewport: { width, height: 1200 } });
        const page = await context.newPage(),
          errors = [],
          requests = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("request", (request) => requests.push({ method: request.method(), url: request.url() }));
        try {
          await page.goto(new URL("custom-panel.html", server.url).href);
          await page.waitForFunction(() => window.customReady);
          await expect(input(page, "query")).toHaveValue("initial");
          await expect(row(page, "Numeric asset")).toBeVisible();
          await verify(page);
          assert.deepEqual(errors, [], "custom-panel browser errors");
          assert.ok(
            requests.every((request) => request.method === "GET" && new URL(request.url).origin === new URL(server.url).origin),
            "providers do not require backend requests",
          );
        } finally {
          await context.close();
        }
      });
    }

    for (const width of [600, 1440])
    /** Generates panel fields, lists, groups and actions at the selected casepx. */
    {
      await scenario(
        `generates panel fields, lists, groups and actions at ${width}px`,
        async (page) => {
          // Arrange.
          // Act and assert.
          await expect(panel(page).getByText("Search inputs", { exact: true })).toBeVisible();
          await expect(input(page, "total")).toHaveValue("3");
          await expect(input(page, "total")).toBeDisabled();
          await expect(action(page, "inspect", "lookup")).toBeDisabled();
          await expect(action(page, "apply")).toBeEnabled();
          assert.equal(await page.evaluate(() => firstActions().length), 0, "commands require explicit activation");
          assert.equal(await page.evaluate(() => first.model.canUndo), false);
          assert.deepEqual(await current(page), await page.evaluate(() => customDocument));
          const rect = await input(page, "query").boundingBox();
          assert.ok(rect && rect.width > 100 && rect.x >= 0 && rect.x + rect.width <= width);
        },
        width,
      );
    }

    /** Retains local input identity and caret while detached observations update. */
    await scenario("retains local input identity and caret while detached observations update", async (page) => {
      // Arrange.
      await input(page, "query").evaluate((control) => {
        window.retainedQueryControl = control;
      });
      // Act.
      await input(page, "query").fill("Retained query");
      await input(page, "query").evaluate((control) => {
        control.focus();
        control.setSelectionRange(4, 4);
      });
      await page.evaluate(() => publishFirst({ sequence: 2, panels: { lookup: { status: "Updated" } } }));
      // Assert.
      assert.deepEqual(
        await input(page, "query").evaluate((control) => ({
          same: control === window.retainedQueryControl,
          focused: control.getRootNode().activeElement === control,
          caret: control.selectionStart,
          value: control.value,
        })),
        { same: true, focused: true, caret: 4, value: "Retained query" },
      );
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    for (const width of [600, 1440])
    /** Dense horizontal controls keep spacing and events visible at the selected casepx. */
    {
      await scenario(
        `dense horizontal controls keep spacing and events visible at ${width}px`,
        async (page) => {
          // Arrange.
          await page.evaluate(() => {
            const fixture = customPanelFixture(),
              lookup = fixture.schema.panels.find((panel) => panel.id === "lookup");
            lookup.dock = "bottom";
            lookup.initialValues = { query: "preview", cadence: 50, context: {} };
            lookup.fields = [
              fixture.field("query", ["values", "query"], {
                label: "Run in",
                control: "select",
                showReset: false,
                options: {
                  kind: "static",
                  items: [
                    { value: "preview", label: "Service preview" },
                    { value: "host", label: "Connected application" },
                  ],
                },
              }),
              fixture.field("cadence", ["values", "cadence"], {
                label: "Tick interval (ms)",
                control: "number",
                value: { type: "number" },
                showReset: false,
              }),
              fixture.field("context", ["values", "context"], {
                label: "Runtime context",
                control: "json",
                value: { type: "object" },
                showReset: false,
                metadata: [{ name: "MultiLineProperty", values: { lines: 1 } }],
              }),
              fixture.field("observed", ["observation", "status"], {
                label: "Status",
                metadata: [{ name: "DisplayAsString", values: {} }],
              }),
              fixture.field("warning", ["observation", "warning"], {
                label: "Warning",
                metadata: [{ name: "DisplayAsString", values: {} }],
                visibleWhen: {
                  kind: "compare",
                  input: { source: "panel", path: ["observation", "warning"] },
                  operator: "truthy",
                },
              }),
            ];
            lookup.reads = [];
            lookup.lists = [
              {
                id: "events",
                label: "Events",
                selectable: false,
                rowKey: ["id"],
                items: { source: "panel", path: ["observation", "events"] },
                columns: [{ id: "message", label: "Message", value: ["message"] }],
              },
            ];
            lookup.actions = ["Run", "Pause", "Resume", "Terminate"].map((label) => ({
              id: label.toLowerCase(),
              label,
              operation: { operationId: "assets.inspect", request: { source: "literal", value: {} } },
            }));
            lookup.layout = [
              {
                kind: "group",
                orientation: "horizontal",
                items: [
                  { kind: "field", id: "query" },
                  { kind: "field", id: "cadence" },
                  { kind: "field", id: "context" },
                  ...lookup.actions.map((action) => ({ kind: "action", id: action.id })),
                  { kind: "field", id: "observed" },
                  { kind: "field", id: "warning" },
                ],
              },
              { kind: "list", id: "events" },
            ];
            fixture.schema.panels = fixture.schema.panels.filter((panel) => panel.id !== "form");
            fixture.schema.panels.find((panel) => panel.id === "canvas").visible = true;
            remountCustom({ ...fixture, providers: { ...firstProviders, actions: undefined } });
            publishFirst({
              sequence: 2,
              panels: { lookup: { status: "Idle", events: [{ id: "event-1", message: "Execution started" }] } },
            });
          });
          const controls = panel(page).locator(":scope > .fg-panel-layout-row");
          const assertLayout = async () => {
            const geometry = await controls.evaluate((element) => {
              const rect = (value) => {
                const box = value.getBoundingClientRect();
                return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
              };
              return {
                bounds: rect(element),
                boxes: [
                  ...element.querySelectorAll(
                    "input,textarea,select,.fg-panel-action>button,.fg-inspector-display,.fg-inspector-label",
                  ),
                ]
                  .filter((value) => value.checkVisibility())
                  .map((value) => ({ text: value.textContent, ...rect(value) })),
              };
            });
            for (const box of geometry.boxes) {
              assert.ok(
                box.x >= geometry.bounds.x - 1 && box.right <= geometry.bounds.right + 1,
                `control stays inside row: ${box.text}`,
              );
              for (const other of geometry.boxes) {
                if (other !== box) {
                  assert.ok(
                    Math.min(box.right, other.right) - Math.max(box.x, other.x) <= 0.5 ||
                      Math.min(box.bottom, other.bottom) - Math.max(box.y, other.y) <= 0.5,
                    `controls do not overlap: ${box.text}/${other.text}`,
                  );
                }
              }
            }
            const events = await panel(page).locator('[data-panel-list="events"]').boundingBox();
            assert.ok(events.y >= geometry.bounds.bottom + 8, "wrapped controls retain clear separation before events");
            const buttons = await controls.locator(".fg-panel-action>button").all();
            for (const button of buttons) {
              assert.ok((await button.boundingBox()).height >= 32, "action height remains usable");
            }
          };
          await expect(panel(page).getByText("Execution started", { exact: true })).toBeVisible();
          await assertLayout();
          await expect(input(page, "cadence")).toHaveValue("50");
          await expect(input(page, "context")).toHaveAttribute("rows", "1");
          assert.notEqual(
            await input(page, "context").evaluate((control) => getComputedStyle(control).resize),
            "none",
            "context remains manually resizable",
          );
          if (width === 1440) {
            const content = await panel(page).boundingBox(),
              event = await panel(page).getByText("Execution started", { exact: true }).boundingBox();
            assert.ok(
              event.y >= content.y && event.y + event.height <= content.y + content.height,
              "first event row fits the default dock",
            );
            const boxes = await controls
              .locator("input,textarea,select,.fg-panel-action>button,.fg-inspector-display:visible")
              .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().bottom));
            assert.ok(Math.max(...boxes) - Math.min(...boxes) <= 1, "desktop controls share the same bottom edge");
          }
          // Act.
          await action(page, "run", "lookup").click();
          // Assert.
          await expect(panel(page).locator('[data-panel-action-status="run"]')).toHaveAttribute("data-status", "success");
          const success = await panel(page).locator('[data-panel-action-status="run"]').boundingBox();
          assert.ok(
            success.width <= 1 && success.height <= 1,
            "success feedback stays accessible without changing row geometry",
          );
          await assertLayout();
          await page.screenshot({ path: `artifacts/output-fix/dense-controls-${width}.png` });
          await page.evaluate(() => {
            readMode = "error";
          });
          await action(page, "pause", "lookup").click();
          await expect(panel(page).locator('[data-panel-action-status="pause"]')).toHaveText("Lookup unavailable");
          await expect(panel(page).locator('[data-panel-action-status="pause"]')).toBeVisible();
          await assertLayout();
          assert.equal(await page.evaluate(() => first.model.canUndo), false);
        },
        width,
      );
    }

    /** Panel disclosures retain open state and keyboard focus across observations. */
    await scenario("panel disclosures retain open state and keyboard focus across observations", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          lookup = fixture.schema.panels.find((panel) => panel.id === "lookup");
        lookup.layout = [
          { kind: "field", id: "query" },
          { kind: "list", id: "assets" },
          {
            kind: "group",
            title: "Advanced",
            collapsible: true,
            expanded: false,
            items: [
              { kind: "read", id: "search" },
              { kind: "field", id: "observed" },
            ],
          },
          { kind: "group", title: "Initially open", collapsible: true, items: [] },
        ];
        lookup.fields.find((field) => field.id === "query").showReset = false;
        lookup.lists.find((list) => list.id === "assets").selectable = false;
        remountCustom(fixture);
      });
      const advanced = panel(page)
        .locator("details")
        .filter({ has: page.getByText("Advanced", { exact: true }) });
      const summary = advanced.locator(":scope > summary");
      await expect(summary).toBeVisible();
      await expect(advanced).not.toHaveAttribute("open");
      await expect(panel(page).locator('[data-panel-read="search"]')).toBeHidden();
      await expect(
        panel(page)
          .locator("details")
          .filter({ has: page.getByText("Initially open", { exact: true }) }),
      ).toHaveAttribute("open", "");
      await expect(panel(page).locator("[data-panel-reset]")).toHaveCount(0);
      await expect(panel(page).locator('[data-panel-list="assets"]').getByRole("checkbox")).toHaveCount(0);
      await expect(row(page, "Numeric asset")).toBeVisible();
      // Act.
      await summary.click();
      // Assert.
      await expect(panel(page).locator('[data-panel-refresh="search"]')).toBeVisible();
      await page.evaluate(() => publishFirst({ sequence: 4, panels: { lookup: { status: "Running" } } }));
      await expect(advanced).toHaveAttribute("open", "");
      await expect(summary).toBeFocused();
      await expect(input(page, "observed")).toHaveValue("Running");
      await summary.press("Enter");
      await expect(advanced).not.toHaveAttribute("open");
      await page.evaluate(() => publishFirst({ sequence: 5, panels: { lookup: { status: "Completed" } } }));
      await expect(advanced).not.toHaveAttribute("open");
      await expect(summary).toBeFocused();
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      assert.deepEqual(await page.evaluate(() => snapshot().state.selection.assets), []);
    });

    /** Unreferenced reads retain their top-level feedback with an explicit layout. */
    await scenario("unreferenced reads retain their top-level feedback with an explicit layout", async (page) => {
      // Arrange.
      // Act and assert.
      await expect(panel(page).locator(':scope > [data-panel-read="search"]')).toBeVisible();
      await expect(panel(page).locator('[data-panel-refresh="search"]')).toBeVisible();
      await expect(panel(page).locator('[data-panel-reset="query"]')).toBeVisible();
      await expect(row(page, "Numeric asset").getByRole("checkbox")).toBeVisible();
    });

    /** Local panel input and returned read data stay outside authored history. */
    await scenario("local panel input and returned read data stay outside authored history", async (page) => {
      // Arrange.
      // Act.
      await input(page, "query").fill("Updated query");
      // Assert.
      await expect.poll(() => page.evaluate(() => snapshot().state.values.query)).toBe("Updated query");
      await expect.poll(() => page.evaluate(() => firstReadCalls().at(-1).call.request.query)).toBe("Updated query");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      assert.deepEqual(await current(page), await page.evaluate(() => customDocument));
      assert.equal(await page.evaluate(() => snapshot().state.results.search.total), 3);
    });

    /** Selection-bound reads capture the current primary entity and context. */
    await scenario("selection-bound reads capture the current primary entity and context", async (page) => {
      // Arrange.
      const initial = await page.evaluate(() => firstReadCalls().at(-1).call);
      // Act and assert.
      assert.deepEqual(initial.request, { nodeId: "a", query: "initial" });
      assert.equal(initial.context.selection.primary.id, "a");
      await page.evaluate(() => selectCustom("node", "b"));
      await expect.poll(() => page.evaluate(() => firstReadCalls().at(-1).call.request.nodeId)).toBe("b");
      assert.equal(await page.evaluate(() => firstReadCalls().at(-1).call.context.selection.primary.id), "b");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** A nonprimary selection cannot supply the custom panel target. */
    await scenario("a nonprimary selection cannot supply the custom panel target", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        operationCalls = [];
        remountCustom({ select: false });
        first.model.select({ targets: [{ kind: "node", id: "a" }] });
        first.refresh();
      });
      // Act and assert.
      await expect(row(page, "Numeric asset")).toHaveCount(0);
      assert.equal(await page.evaluate(() => firstReadCalls().length), 0);
      await expect(action(page, "apply")).toBeDisabled();
      await page.evaluate(() => selectCustom());
      await expect(row(page, "Numeric asset")).toBeVisible();
    });

    /** List selections preserve numeric and string row-key identities. */
    await scenario("list selections preserve numeric and string row-key identities", async (page) => {
      // Arrange.
      // Act.
      await row(page, "Numeric asset").getByRole("checkbox").check();
      await row(page, "Text asset").getByRole("checkbox").check();
      // Assert.
      assert.deepEqual(await page.evaluate(() => snapshot().state.selection.assets), [1, "1"]);
      await row(page, "Numeric asset").getByRole("checkbox").uncheck();
      assert.deepEqual(await page.evaluate(() => snapshot().state.selection.assets), ["1"]);
      await expect(action(page, "inspect", "lookup")).toBeEnabled();
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Refresh prunes selected keys no longer present in accepted list rows. */
    await scenario("refresh prunes selected keys no longer present in accepted list rows", async (page) => {
      // Arrange.
      // Act.
      await row(page, "Numeric asset").getByRole("checkbox").check();
      await page.evaluate(() => {
        rows = [{ id: "1", name: "Text asset" }];
      });
      await panel(page).locator('[data-panel-refresh="search"]').click();
      // Assert.
      await expect(row(page, "Numeric asset")).toHaveCount(0);
      assert.deepEqual(await page.evaluate(() => snapshot().state.selection.assets), []);
      await expect(action(page, "inspect", "lookup")).toBeDisabled();
    });

    /** Read refresh shows loading and retires an earlier response. */
    await scenario("read refresh shows loading and retires an earlier response", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        readMode = "deferred";
      });
      // Act.
      await panel(page).locator('[data-panel-refresh="search"]').click();
      // Assert.
      await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(1);
      await expect(panel(page).locator('[data-panel-read="search"]')).toHaveAttribute("data-status", "loading");
      await panel(page).locator('[data-panel-refresh="search"]').click();
      await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(2);
      await page.evaluate(() => pendingReads[1].resolve({ rows: [{ id: "new", name: "Current response" }], total: 1 }));
      await expect(row(page, "Current response")).toBeVisible();
      await page.evaluate(() => pendingReads[0].resolve({ rows: [{ id: "old", name: "Obsolete response" }], total: 99 }));
      await expect(row(page, "Obsolete response")).toHaveCount(0);
      await expect(input(page, "total")).toHaveValue("1");
      assert.equal(await page.evaluate(() => pendingReads[0].signal.aborted), true);
    });

    /** Read failures expose retry and empty success is distinct from an error. */
    await scenario("read failures expose retry and empty success is distinct from an error", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        readMode = "error";
      });
      // Act.
      await panel(page).locator('[data-panel-refresh="search"]').click();
      // Assert.
      await expect(panel(page).locator('[data-panel-read="search"]')).toContainText("Lookup unavailable");
      await expect(panel(page).locator('[data-panel-retry="search"]')).toBeVisible();
      await page.evaluate(() => {
        readMode = "auto";
        rows = [];
      });
      await panel(page).locator('[data-panel-retry="search"]').click();
      await expect(input(page, "total")).toHaveValue("0");
      await expect(panel(page).locator('[data-panel-list="assets"]')).toContainText(/empty|no (items|rows|results|assets)/i);
      await expect(panel(page).locator('[data-panel-retry="search"]')).toBeHidden();
    });

    /** Selection changes retire pending reads before publication. */
    await scenario("selection changes retire pending reads before publication", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        readMode = "deferred";
      });
      // Act.
      await panel(page).locator('[data-panel-refresh="search"]').click();
      // Assert.
      await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(1);
      await page.evaluate(() => selectCustom("node", "b"));
      await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(2);
      await page.evaluate(() => pendingReads[1].resolve({ rows: [{ id: "b", name: "Second selection" }], total: 2 }));
      await expect(row(page, "Second selection")).toBeVisible();
      await page.evaluate(() => pendingReads[0].resolve({ rows: [{ id: "a", name: "Old selection" }], total: 1 }));
      await expect(row(page, "Old selection")).toHaveCount(0);
      await expect(input(page, "total")).toHaveValue("2");
      assert.equal(await page.evaluate(() => pendingReads[0].signal.aborted), true);
    });

    /** Input changes retire pending reads while retaining local form state. */
    await scenario("input changes retire pending reads while retaining local form state", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        readMode = "deferred";
      });
      // Act.
      await panel(page).locator('[data-panel-refresh="search"]').click();
      // Assert.
      await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(1);
      await input(page, "query").fill("New input");
      await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(2);
      await page.evaluate(() => pendingReads[1].resolve({ rows: [{ id: "fresh", name: "Fresh input" }], total: 1 }));
      await page.evaluate(() => pendingReads[0].resolve({ rows: [{ id: "old", name: "Old input" }], total: 8 }));
      await expect(row(page, "Fresh input")).toBeVisible();
      await expect(row(page, "Old input")).toHaveCount(0);
      await expect(input(page, "query")).toHaveValue("New input");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Command declarations never execute through automatic panel reads. */
    await scenario("command declarations never execute through automatic panel reads", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture();
        fixture.schema.panels.find((panel) => panel.id === "lookup").reads[0].operation.operationId = "assets.assign";
        operationCalls = [];
        remountCustom(fixture);
      });
      // Act and assert.
      await expect(panel(page).locator('[data-panel-read="search"]')).toContainText(/read|command/i);
      assert.equal(await page.evaluate(() => operationCalls.filter((entry) => entry.owner === "one").length), 0);
      assert.equal(await page.evaluate(() => firstActions().length), 0);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Missing request bindings suspend reads and explicit null remains supplied. */
    await scenario("missing request bindings suspend reads and explicit null remains supplied", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          lookup = fixture.schema.panels.find((panel) => panel.id === "lookup");
        lookup.reads[0].operation.request = { source: "panel", path: ["values", "missing"] };
        operationCalls = [];
        remountCustom(fixture);
      });
      // Act and assert.
      assert.equal(await page.evaluate(() => firstReadCalls().length), 0);
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          lookup = fixture.schema.panels.find((panel) => panel.id === "lookup");
        lookup.initialValues.supplied = null;
        lookup.reads[0].operation.request = { source: "panel", path: ["values", "supplied"] };
        remountCustom(fixture);
      });
      await expect.poll(() => page.evaluate(() => firstReadCalls().length)).toBeGreaterThan(0);
      assert.equal(await page.evaluate(() => firstReadCalls().at(-1).call.request), null);
    });

    /** Explicit actions capture panel inputs and return undoable authored changes. */
    await scenario("explicit actions capture panel inputs and return undoable authored changes", async (page) => {
      // Arrange.
      // Act.
      await input(page, "note", "form").fill("Assigned from panel");
      await action(page, "apply").click();
      await expect
        .poll(() => page.evaluate(() => first.model.snapshot.document.nodes[0].values.assignment))
        .toBe("Assigned from panel");
      // Assert.
      assert.equal(await page.evaluate(() => firstActions().length), 1);
      assert.deepEqual(await page.evaluate(() => firstActions()[0].request.request), {
        nodeId: "a",
        note: "Assigned from panel",
      });
      await expect(input(page, "outcome", "form")).toHaveValue("Assigned");
      await page.evaluate(() => {
        first.model.undo();
        first.refresh();
      });
      assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].values.assignment), undefined);
      await expect(input(page, "note", "form")).toHaveValue("Assigned from panel");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Action enablement follows panel conditions without automatic command replay. */
    await scenario("action enablement follows panel conditions without automatic command replay", async (page) => {
      // Arrange.
      // Act.
      await input(page, "enabled", "form").uncheck();
      // Assert.
      await expect(action(page, "apply")).toBeDisabled();
      assert.equal(await page.evaluate(() => firstActions().length), 0);
      await input(page, "enabled", "form").check();
      await expect(action(page, "apply")).toBeEnabled();
      assert.equal(await page.evaluate(() => firstActions().length), 0);
    });

    /** Action failures and policy rejection leave the authored graph unchanged. */
    await scenario("action failures and policy rejection leave the authored graph unchanged", async (page) => {
      // Arrange.
      const initial = await current(page);
      await page.evaluate(() => {
        actionMode = "error";
      });
      // Act.
      await action(page, "apply").click();
      // Assert.
      await expect(panel(page, "form")).toContainText("Assignment unavailable");
      assert.deepEqual(await current(page), initial);
      assert.equal(await page.evaluate(() => firstActions().length), 1);
      await page.evaluate(() => {
        actionMode = "auto";
        remountCustom({
          policy: {
            evaluate: () => ({
              kind: "reject",
              diagnostics: [{ severity: "error", code: "rejected", message: "Assignment rejected" }],
            }),
          },
        });
      });
      await action(page, "apply").click();
      await expect(panel(page, "form")).toContainText("Assignment rejected");
      assert.deepEqual(await current(page), initial);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Selection changes retire pending action graph results. */
    await scenario("selection changes retire pending action graph results", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        actionMode = "deferred";
      });
      // Act.
      await action(page, "apply").click();
      // Assert.
      await expect.poll(() => page.evaluate(() => pendingActions.length)).toBe(1);
      await page.evaluate(() => {
        selectCustom("node", "b");
        const candidate = structuredClone(pendingActions[0].request.document);
        candidate.nodes[0].values.assignment = "Old action";
        pendingActions[0].resolve({ value: { message: "Old completion" }, document: candidate });
      });
      assert.equal(await page.evaluate(() => pendingActions[0].signal.aborted), true);
      assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].values.assignment), undefined);
      await expect(input(page, "outcome", "form")).not.toHaveValue("Old completion");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Intervening local form input retires pending command results without replay. */
    await scenario("intervening local form input retires pending command results without replay", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        actionMode = "deferred";
      });
      // Act.
      await action(page, "apply").click();
      // Assert.
      await expect.poll(() => page.evaluate(() => pendingActions.length)).toBe(1);
      await input(page, "note", "form").fill("New note");
      await page.evaluate(() => {
        const candidate = structuredClone(pendingActions[0].request.document);
        candidate.nodes[0].values.assignment = "Stale note";
        pendingActions[0].resolve({ value: null, document: candidate });
      });
      assert.equal(await page.evaluate(() => pendingActions[0].signal.aborted), true);
      assert.equal(await page.evaluate(() => firstActions().length), 1);
      assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].values.assignment), undefined);
      await expect(input(page, "note", "form")).toHaveValue("New note");
    });

    /** Operation-provider fallback runs only through an explicitly activated action. */
    await scenario("operation-provider fallback runs only through an explicitly activated action", async (page) => {
      // Arrange.
      await page.evaluate(() => remountCustom({ providers: { ...firstProviders, actions: undefined } }));
      const before = await current(page);
      assert.equal(
        await page.evaluate(
          () => operationCalls.filter((entry) => entry.owner === "one" && entry.call.operationId === "assets.assign").length,
        ),
        0,
      );
      // Act.
      await action(page, "apply").click();
      // Assert.
      await expect(input(page, "outcome", "form")).toHaveValue("Operation complete");
      assert.equal(
        await page.evaluate(
          () => operationCalls.filter((entry) => entry.owner === "one" && entry.call.operationId === "assets.assign").length,
        ),
        1,
      );
      assert.deepEqual(await current(page), before);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Result and observation fields remain read-only despite editable declarations. */
    await scenario("result and observation fields remain read-only despite editable declarations", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          lookup = fixture.schema.panels.find((panel) => panel.id === "lookup");
        lookup.fields.find((field) => field.id === "total").readOnly = false;
        lookup.fields.find((field) => field.id === "observed").readOnly = false;
        remountCustom(fixture);
        publishFirst({ sequence: 2, panels: { lookup: { status: "Observed state" } } });
      });
      await expect(input(page, "total")).toBeDisabled();
      await expect(input(page, "observed")).toHaveValue("Observed state");
      await expect(input(page, "observed")).toBeDisabled();
      // Act.
      await input(page, "total").evaluate((control) => {
        control.value = "99";
        control.dispatchEvent(new Event("input", { bubbles: true }));
      });
      // Assert.
      assert.equal(await page.evaluate(() => snapshot().state.results.search.total), 3);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Observation frames use sequence, document identity and full-snapshot clearing. */
    await scenario("observation frames use sequence, document identity and full-snapshot clearing", async (page) => {
      // Arrange.
      // Act.
      await input(page, "query").fill("Keep query");
      await row(page, "Numeric asset").getByRole("checkbox").check();
      await page.evaluate(() => publishFirst({ sequence: 4, panels: { lookup: { status: "Current observation" } } }));
      // Assert.
      await expect(input(page, "observed")).toHaveValue("Current observation");
      await page.evaluate(() => {
        publishFirst({ sequence: 3, panels: { lookup: { status: "Old sequence" } } });
        publishFirst({ documentId: "other", sequence: 8, panels: { lookup: { status: "Wrong document" } } });
      });
      await expect(input(page, "observed")).toHaveValue("Current observation");
      await page.evaluate(() => publishFirst({ sequence: 5, panels: { form: { status: "Other panel" } } }));
      await expect(input(page, "observed")).toHaveValue("");
      assert.deepEqual(await page.evaluate(() => snapshot().state.observation), {});
      await expect(input(page, "query")).toHaveValue("Keep query");
      assert.deepEqual(await page.evaluate(() => snapshot().state.selection.assets), [1]);
      assert.equal(await page.evaluate(() => snapshot().state.results.search.total), 3);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      assert.equal(await page.evaluate(() => firstActions().length), 0);
    });

    /** Retired observation subscriptions cannot publish into a new mount. */
    await scenario("retired observation subscriptions cannot publish into a new mount", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => {
        window.oldSubscription = firstSubscription();
        remountCustom();
        oldSubscription.publish({
          documentId: oldSubscription.documentId,
          sequence: 99,
          annotations: [],
          panels: { lookup: { status: "Retired subscription" } },
        });
      });
      // Assert.
      await expect(input(page, "observed")).toHaveValue("");
      assert.equal(await page.evaluate(() => oldSubscription.signal.aborted), true);
      assert.equal(await page.evaluate(() => oldSubscription.cleaned), true);
      await page.evaluate(() => publishFirst({ sequence: 1, panels: { lookup: { status: "Fresh subscription" } } }));
      await expect(input(page, "observed")).toHaveValue("Fresh subscription");
    });

    /** Hide and reopen preserves local values and invokes only the declared open refresh. */
    await scenario("hide and reopen preserves local values and invokes only the declared open refresh", async (page) => {
      // Arrange.
      // Act.
      await input(page, "query").fill("Retained query");
      const before = await page.evaluate(() => firstReadCalls().length);
      await page.evaluate(() => {
        first.setPanelVisible("lookup", false);
        first.dockPanel("form", "left");
        first.setPreferences({ reduceMotion: true });
      });
      // Assert.
      await expect(panel(page)).toBeHidden();
      assert.equal(await page.evaluate(() => firstReadCalls().length), before);
      await page.evaluate(() => first.setPanelVisible("lookup", true));
      await expect(input(page, "query")).toHaveValue("Retained query");
      await expect.poll(() => page.evaluate(() => firstReadCalls().length)).toBe(before + 1);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Schema removal disposes pending reads and preserves other panel instances. */
    await scenario("schema removal disposes pending reads and preserves other panel instances", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture();
        window.acceptedSchema = fixture.schema;
        remountCustom({
          ...fixture,
          policy: { evaluate: (proposal) => ({ kind: "accept", document: proposal.proposed, schema: acceptedSchema }) },
        });
      });
      await expect(row(page, "Numeric asset")).toBeVisible();
      await page.evaluate(() => {
        readMode = "deferred";
      });
      // Act.
      await panel(page).locator('[data-panel-refresh="search"]').click();
      // Assert.
      await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(1);
      await page.evaluate(() => {
        acceptedSchema = structuredClone(customSchema);
        acceptedSchema.panels = acceptedSchema.panels.filter((panel) => panel.id !== "lookup");
        first.model.transact("Update schema", (draft) => draft.set({ kind: "document" }, ["values", "trigger"], 1));
        first.refresh();
        pendingReads[0].resolve({ rows: [{ id: "late", name: "Disposed result" }], total: 1 });
      });
      await expect(panel(page)).toHaveCount(0);
      await expect(input(page, "note", "form")).toHaveValue("Keep");
      await expect(input(page, "query", "lookup", "two")).toHaveValue("initial");
      assert.equal(await page.evaluate(() => pendingReads[0].signal.aborted), true);
    });

    /** Panel snapshots detach mutable inputs, result data and list selections. */
    await scenario("panel snapshots detach mutable inputs, result data and list selections", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const copy = snapshot();
        copy.state.values.query = "Leaked";
        copy.state.results.search.rows.push({ id: "extra", name: "Leaked result" });
        copy.state.selection.assets.push("extra");
      });
      // Act and assert.
      await expect(input(page, "query")).toHaveValue("initial");
      await expect(row(page, "Leaked result")).toHaveCount(0);
      assert.deepEqual(await page.evaluate(() => snapshot().state.selection.assets), []);
      assert.equal(await page.evaluate(() => snapshot().state.results.search.rows.length), 3);
    });

    /** Manual-only declarations do not fetch on opening, selection or local input. */
    await scenario("manual-only declarations do not fetch on opening, selection or local input", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture();
        fixture.schema.panels.find((panel) => panel.id === "lookup").reads[0].refresh = ["manual"];
        operationCalls = [];
        remountCustom(fixture);
      });
      assert.equal(await page.evaluate(() => firstReadCalls().length), 0);
      // Act.
      await input(page, "query").fill("Manual input");
      await page.evaluate(() => {
        selectCustom("node", "b");
        first.setPanelVisible("lookup", false);
        first.setPanelVisible("lookup", true);
      });
      // Assert.
      assert.equal(await page.evaluate(() => firstReadCalls().length), 0);
      await panel(page).locator('[data-panel-refresh="search"]').click();
      await expect(row(page, "Numeric asset")).toBeVisible();
      assert.deepEqual(await page.evaluate(() => firstReadCalls().at(-1).call.request), { nodeId: "b", query: "Manual input" });
    });

    /** Independent concurrent reads accept both responses without retiring each other. */
    await scenario("independent concurrent reads accept both responses without retiring each other", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          lookup = fixture.schema.panels.find((panel) => panel.id === "lookup");
        lookup.reads.push({
          id: "summary",
          operation: { operationId: "assets.inspect", request: { source: "target", path: ["id"] } },
          refresh: ["selection", "manual"],
        });
        lookup.fields.push(fixture.field("summary", ["results", "summary", "message"], { readOnly: true }));
        lookup.layout.push({ kind: "field", id: "summary" });
        readMode = "deferred";
        remountCustom(fixture);
      });
      await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(2);
      // Act.
      await page.evaluate(() =>
        pendingReads.find((entry) => entry.call.operationId === "assets.inspect").resolve({ message: "Independent summary" }),
      );
      // Assert.
      await expect(input(page, "summary")).toHaveValue("Independent summary");
      assert.equal(
        await page.evaluate(() => pendingReads.find((entry) => entry.call.operationId === "assets.list").signal.aborted),
        false,
      );
      await page.evaluate(() =>
        pendingReads
          .find((entry) => entry.call.operationId === "assets.list")
          .resolve({ rows: [{ id: "first", name: "Independent list" }], total: 1 }),
      );
      await expect(row(page, "Independent list")).toBeVisible();
      await expect(input(page, "summary")).toHaveValue("Independent summary");
    });

    /** Option fields share raw reads while preserving field-specific typed projection. */
    await scenario("option fields share raw reads while preserving field-specific typed projection", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          form = fixture.schema.panels.find((panel) => panel.id === "form");
        const options = {
          kind: "operation",
          operation: { operationId: "remote.options", request: { source: "panel", path: ["values", "note"] } },
          items: ["rows"],
          value: ["id"],
          label: ["name"],
        };
        form.fields.push(fixture.field("asset", ["values", "asset"], { control: "select", value: { type: "any" }, options }));
        form.fields.push(
          fixture.field("name", ["values", "name"], { control: "select", options: { ...options, value: ["name"] } }),
        );
        optionCalls = [];
        optionsMode = "deferred";
        remountCustom(fixture);
      });
      await expect.poll(() => page.evaluate(() => pendingOptions.length)).toBe(1);
      // Act.
      await page.evaluate(() => pendingOptions[0].resolve({ rows }));
      const asset = input(page, "asset", "form"),
        name = input(page, "name", "form");
      // Assert.
      await expect(asset.locator("option")).toContainText(["Numeric asset", "Text asset", "Other asset"]);
      await expect(name.locator("option")).toContainText(["Numeric asset", "Text asset", "Other asset"]);
      assert.equal(await page.evaluate(() => optionCalls.filter((entry) => entry.owner === "one").length), 1);
      await asset.evaluate((control) => {
        window.retainedAssetControl = control;
        control.focus();
      });
      await page.evaluate(() => publishFirst({ sequence: 2, panels: { form: { status: "Updated" } } }));
      assert.deepEqual(
        await asset.evaluate((control) => ({
          same: control === window.retainedAssetControl,
          focused: control.getRootNode().activeElement === control,
        })),
        { same: true, focused: true },
        "cached options retain their control and native focus across observations",
      );
      const choice = await asset.locator("option").filter({ hasText: "Numeric asset" }).getAttribute("value");
      await asset.selectOption(choice);
      assert.equal(await page.evaluate(() => snapshot("form").state.values.asset), 1);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Normalized panel conditions use local values while retaining graph target bindings. */
    await scenario("normalized panel conditions use local values while retaining graph target bindings", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          form = fixture.schema.panels.find((panel) => panel.id === "form");
        form.fields.find((field) => field.id === "note").visibleWhen = {
          kind: "compare",
          input: { source: "panel", path: ["values", "enabled"] },
          operator: "truthy",
        };
        form.fields.push(
          fixture.field("selected", ["values", "selected"], {
            enabledWhen: {
              kind: "compare",
              input: { source: "target", path: ["values", "Title"] },
              operator: "equals",
              value: "First",
            },
            metadata: [
              { name: "PropertyTooltip", values: { tooltip: "Selected target governs editing" } },
              { name: "InfoBox", values: { message: "Panel field guidance" } },
            ],
          }),
        );
        remountCustom(fixture);
      });
      await expect(input(page, "selected", "form")).toBeEnabled();
      await expect(field(page, "selected", "form")).toHaveAttribute("title", "Selected target governs editing");
      await expect(field(page, "selected", "form")).toContainText("Panel field guidance");
      // Act.
      await input(page, "enabled", "form").uncheck();
      // Assert.
      await expect(field(page, "note", "form")).toBeHidden();
      assert.equal(await page.evaluate(() => snapshot("form").state.values.note), "Keep");
      await page.evaluate(() => selectCustom("node", "b"));
      await expect(input(page, "selected", "form")).toBeDisabled();
    });

    /** Local edits retain scroll, focus and native text shortcuts. */
    await scenario("local edits retain scroll, focus and native text shortcuts", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          form = fixture.schema.panels.find((panel) => panel.id === "form");
        for (let index = 0; index < 30; index++) {
          form.fields.push(fixture.field("row" + index));
        }
        remountCustom(fixture);
      });
      const target = input(page, "row25", "form");
      // Act.
      await target.fill("Focused local input");
      // Assert.
      await expect(target).toBeFocused();
      const before = await panel(page, "form").evaluate((body) => body.scrollTop);
      await target.press("End");
      await target.press("!");
      await expect(target).toBeFocused();
      const after = await panel(page, "form").evaluate((body) => body.scrollTop);
      assert.ok(Math.abs(after - before) < 4);
      await target.press("Control+z");
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      assert.equal(await page.evaluate(() => firstActions().length), 0);
    });

    /** Panel defaults and direct dependent resets remain local and nonrecursive. */
    await scenario("panel defaults and direct dependent resets remain local and nonrecursive", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture(),
          form = fixture.schema.panels.find((panel) => panel.id === "form");
        form.fields.find((field) => field.id === "note").defaultValue = "Default note";
        form.fields.push(
          fixture.field("dependent", ["values", "dependent"], {
            control: "json",
            value: { type: "any" },
            defaultValue: { nested: [1, null] },
            dependsOn: ["note"],
          }),
        );
        form.fields.push(fixture.field("tail", ["values", "tail"], { defaultValue: "Reset tail", dependsOn: ["dependent"] }));
        form.initialValues.dependent = { nested: [9] };
        form.initialValues.tail = "Retained tail";
        remountCustom(fixture);
      });
      // Act.
      await input(page, "note", "form").fill("Changed note");
      // Assert.
      assert.deepEqual(await page.evaluate(() => snapshot("form").state.values.dependent), { nested: [1, null] });
      await expect(input(page, "tail", "form")).toHaveValue("Retained tail");
      await panel(page, "form").locator('[data-panel-reset="note"]').click();
      await expect(input(page, "note", "form")).toHaveValue("Default note");
      await page.evaluate(() => {
        const copy = snapshot("form");
        copy.state.values.dependent.nested.push("Changed clone");
      });
      assert.deepEqual(await page.evaluate(() => snapshot("form").state.values.dependent), { nested: [1, null] });
      assert.deepEqual(
        await page.evaluate(
          () =>
            first.model.snapshot.schema.panels
              .find((panel) => panel.id === "form")
              .fields.find((field) => field.id === "dependent").defaultValue,
        ),
        { nested: [1, null] },
      );
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      assert.deepEqual(await current(page), await page.evaluate(() => customDocument));
    });

    /** Retries a delayed panel input after its dependent binding becomes writable. */
    await scenario("retries a delayed panel input after its dependent binding becomes writable", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const fixture = customPanelFixture();
        const form = fixture.schema.panels.find((panel) => panel.id === "form");
        form.fields.find((field) => field.id === "note").metadata = [{ name: "DelayedProperty", values: {} }];
        form.fields.push(
          fixture.field("details", ["values", "details"], { control: "json", value: { type: "any" } }),
          fixture.field("dependent", ["values", "details", "label"], { defaultValue: "Reset", dependsOn: ["note"] }),
        );
        form.initialValues.details = "Incompatible";
        remountCustom(fixture);
      });

      const note = input(page, "note", "form");
      // Act.
      await note.fill("Changed note");
      await note.blur();
      // Assert.
      assert.equal(await page.evaluate(() => snapshot("form").state.values.note), "Keep");
      assert.ok(await page.evaluate(() => snapshot("form").error));
      await expect(note).toHaveValue("Changed note");

      const details = input(page, "details", "form");
      await details.fill('{"label":"Writable"}');
      await details.blur();
      await expect(note).toHaveValue("Changed note");
      await note.press("Enter");
      assert.deepEqual(await page.evaluate(() => snapshot("form").state.values), {
        note: "Changed note",
        enabled: true,
        details: { label: "Reset" },
      });
      assert.equal(await page.evaluate(() => snapshot("form").error), undefined);
    });

    /** List rows reject malformed and duplicate typed identities without losing valid rows. */
    await scenario("list rows reject malformed and duplicate typed identities without losing valid rows", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        rows = [
          { id: 1, name: "Valid numeric" },
          { id: "1", name: "Valid text" },
          { name: "Missing key" },
          { id: true, name: "Boolean key" },
          { id: 1, name: "Duplicate numeric" },
        ];
      });
      // Act.
      await panel(page).locator('[data-panel-refresh="search"]').click();
      // Assert.
      await expect(row(page, "Valid numeric")).toBeVisible();
      await expect(row(page, "Valid text")).toBeVisible();
      await expect(row(page, "Missing key")).toHaveCount(0);
      await expect(row(page, "Boolean key")).toHaveCount(0);
      await expect(row(page, "Duplicate numeric")).toHaveCount(0);
      assert.ok(await page.evaluate(() => snapshot().error), "invalid row identities expose a diagnostic");
      await row(page, "Valid numeric").getByRole("checkbox").check();
      await row(page, "Valid text").getByRole("checkbox").check();
      assert.deepEqual(await page.evaluate(() => snapshot().state.selection.assets), [1, "1"]);
    });

    /** Missing provider capabilities and undeclared operations remain unavailable. */
    await scenario("missing provider capabilities and undeclared operations remain unavailable", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        operationCalls = [];
        actionCalls = [];
        remountCustom({ providers: { dataOptions: firstProviders.dataOptions, observations: firstProviders.observations } });
      });
      await expect(panel(page).locator('[data-panel-read="search"]')).toContainText(/provider|unavailable/i);
      await expect(action(page, "apply")).toBeDisabled();
      // Act.
      await input(page, "note", "form").fill("Usable local form");
      // Assert.
      assert.equal(await page.evaluate(() => snapshot("form").state.values.note), "Usable local form");
      assert.equal(await page.evaluate(() => firstReadCalls().length), 0);
      assert.equal(await page.evaluate(() => firstActions().length), 0);
      await page.evaluate(() => {
        const fixture = customPanelFixture();
        fixture.schema.panels.find((panel) => panel.id === "lookup").reads[0].operation.operationId = "undeclared.read";
        fixture.schema.panels.find((panel) => panel.id === "form").actions[0].operation.operationId = "undeclared.command";
        remountCustom(fixture);
      });
      await expect(panel(page).locator('[data-panel-read="search"]')).toContainText(/declared|unavailable/i);
      await expect(action(page, "apply")).toBeDisabled();
      assert.equal(await page.evaluate(() => firstReadCalls().length), 0);
      assert.equal(await page.evaluate(() => firstActions().length), 0);
    });

    /** Surviving panel identities retire old owners before switching custom, inspector and graph content. */
    await scenario(
      "surviving panel identities retire old owners before switching custom, inspector and graph content",
      async (page) => {
        // Arrange.
        await page.evaluate(() => {
          const fixture = customPanelFixture();
          window.transitionSchema = fixture.schema;
          remountCustom({
            ...fixture,
            policy: { evaluate: (proposal) => ({ kind: "accept", document: proposal.proposed, schema: transitionSchema }) },
          });
          window.survivingBody = first.panelBody("lookup");
        });
        await expect(row(page, "Numeric asset")).toBeVisible();
        // Act.
        await input(page, "note", "form").fill("Retain other panel");
        await page.evaluate(() => {
          readMode = "deferred";
        });
        await panel(page).locator('[data-panel-refresh="search"]').click();
        // Assert.
        await expect.poll(() => page.evaluate(() => pendingReads.length)).toBe(1);
        await page.evaluate(() => {
          transitionSchema = structuredClone(customSchema);
          transitionSchema.panels = transitionSchema.panels.map((panel) =>
            panel.id === "lookup"
              ? { kind: "builtin", id: "lookup", role: "inspector", title: "Selected item", dock: "left" }
              : panel,
          );
          first.model.transact("Use inspector", (draft) => draft.set({ kind: "document" }, ["values", "transition"], 1));
          first.refresh();
        });
        const inspectorTitle = page.locator('#one [data-panel-id="lookup"] [data-inspector-field="Title"] input');
        await expect(inspectorTitle).toBeVisible();
        await expect(inspectorTitle).toHaveValue("First");
        await expect(panel(page)).toHaveCount(0);
        assert.equal(await page.evaluate(() => pendingReads[0].signal.aborted), true);
        assert.equal(await page.evaluate(() => first.panelBody("lookup") === survivingBody), true);
        await page.evaluate(() => pendingReads[0].resolve({ rows: [{ id: "retired", name: "Retired owner" }], total: 99 }));
        await expect(inspectorTitle).toHaveValue("First");
        await inspectorTitle.fill("Edited by inspector");
        assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].values.Title), "Edited by inspector");
        await expect(input(page, "note", "form")).toHaveValue("Retain other panel");
        await page.evaluate(() => {
          readMode = "auto";
          transitionSchema = structuredClone(customSchema);
          first.model.transact("Restore generated panel", (draft) =>
            draft.set({ kind: "document" }, ["values", "transition"], 2),
          );
          first.refresh();
        });
        await expect(row(page, "Numeric asset")).toBeVisible();
        await expect(page.locator('#one [data-panel-id="lookup"] [data-inspector-field="Title"]')).toHaveCount(0);
        await input(page, "query").fill("Restored generated content");
        assert.equal(await page.evaluate(() => snapshot().state.values.query), "Restored generated content");
        await page.evaluate(() => {
          transitionSchema = structuredClone(customSchema);
          transitionSchema.panels = transitionSchema.panels
            .filter((panel) => panel.id !== "canvas")
            .map((panel) =>
              panel.id === "lookup"
                ? { kind: "builtin", id: "lookup", role: "graph", title: "Item graph", dock: "left" }
                : panel,
            );
          first.model.transact("Use graph", (draft) => draft.set({ kind: "document" }, ["values", "transition"], 3));
          first.refresh();
          first.fitGraph();
        });
        const graph = page.locator('#one [data-panel-id="lookup"] [data-graph-surface]');
        await expect(graph).toBeVisible();
        await expect(graph.locator("[data-graph-node]")).toHaveCount(2);
        await graph.locator('[data-graph-node][data-node-id="b"] [data-node-title]').click();
        assert.equal(await page.evaluate(() => first.model.snapshot.selection.primary.id), "b");
        await expect(input(page, "note", "form")).toHaveValue("Retain other panel");
        await page.evaluate(() => {
          transitionSchema = structuredClone(customSchema);
          first.model.transact("Restore generated content again", (draft) =>
            draft.set({ kind: "document" }, ["values", "transition"], 4),
          );
          first.refresh();
        });
        await expect(row(page, "Numeric asset")).toBeVisible();
        await expect(graph).toHaveCount(0);
        await input(page, "query").fill("Usable after graph");
        assert.equal(await page.evaluate(() => snapshot().state.values.query), "Usable after graph");
        assert.equal(await page.evaluate(() => first.panelBody("lookup") === survivingBody), true);
        await expect(input(page, "note", "form")).toHaveValue("Retain other panel");
      },
    );

    /** Explicit action results resume an already armed dependent read without a second activation. */
    await scenario(
      "explicit action results resume an already armed dependent read without a second activation",
      async (page) => {
        // Arrange.
        await page.evaluate(() => {
          const fixture = customPanelFixture(),
            form = fixture.schema.panels.find((panel) => panel.id === "form");
          form.reads.push({
            id: "confirmation",
            operation: { operationId: "assets.inspect", request: { source: "panel", path: ["results", "apply", "message"] } },
            refresh: ["open", "selection", "manual"],
          });
          form.fields.push(fixture.field("confirmation", ["results", "confirmation", "message"], { readOnly: true }));
          remountCustom(fixture);
          operationCalls = [];
        });
        await expect(panel(page, "form").locator('[data-panel-read="confirmation"]')).toHaveAttribute("data-status", "waiting");
        assert.equal(
          await page.evaluate(
            () => operationCalls.filter((entry) => entry.owner === "one" && entry.call.operationId === "assets.inspect").length,
          ),
          0,
        );
        // Act.
        await action(page, "apply").click();
        // Assert.
        await expect(input(page, "confirmation", "form")).toHaveValue("Operation complete");
        assert.equal(await page.evaluate(() => firstActions().length), 1);
        assert.equal(
          await page.evaluate(
            () => operationCalls.filter((entry) => entry.owner === "one" && entry.call.operationId === "assets.inspect").length,
          ),
          1,
        );
        assert.equal(
          await page.evaluate(
            () =>
              operationCalls.find((entry) => entry.owner === "one" && entry.call.operationId === "assets.inspect").call.request,
          ),
          "Assigned",
        );
        assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].values.assignment), "Keep");
      },
    );

    /** Multiple mounts isolate panel state, authored history and pending cleanup. */
    await scenario("multiple mounts isolate panel state, authored history and pending cleanup", async (page) => {
      // Arrange.
      // Act.
      await input(page, "note", "form").fill("Only first");
      // Assert.
      await expect(input(page, "note", "form", "two")).toHaveValue("Keep");
      await action(page, "apply").click();
      await expect.poll(() => page.evaluate(() => first.model.snapshot.document.nodes[0].values.assignment)).toBe("Only first");
      assert.equal(await page.evaluate(() => second.model.snapshot.document.nodes[0].values.assignment), undefined);
      assert.equal(await page.evaluate(() => second.model.canUndo), false);
      await page.evaluate(() => {
        window.sub = firstSubscription();
        first.dispose();
        first.dispose();
      });
      await expect(page.locator("#one [data-flowgraph-workbench]")).toHaveCount(0);
      assert.equal(await page.evaluate(() => sub.signal.aborted && sub.cleaned), true);
      await expect(input(page, "note", "form", "two")).toHaveValue("Keep");
    });
  } finally {
    await browser.close();
    await server.close();
  }
}
