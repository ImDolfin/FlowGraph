import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { center, routingFixture, workbenchPage } from "./helpers/workbench-page.mjs";

/** Supplies independent generated panels with editable local inputs and explicit toolbar choices. */
function panelFixture(grouped = false) {
  const fixture = routingFixture();
  for (const [id, title, dock] of [
    ["alpha", "Notes", "left"],
    ["beta", "Checklist", "right"],
    ["gamma", "Summary", "bottom"],
  ]) {
    fixture.schema.panels.push({
      id,
      title,
      kind: "custom",
      dock,
      visible: id !== "gamma",
      showInToolbar: id === "alpha",
      ...(grouped && id !== "gamma" ? { tabGroup: { id: "__proto__", title: "Tools" } } : {}),
      initialValues: { text: `${title} input` },
      fields: [{ id: "text", label: `${title} text`, binding: ["values", "text"], control: "text", value: { type: "string" } }],
      reads: [],
      lists: [],
      actions: [],
    });
  }
  return fixture;
}

/** Finds a schema panel's visible or retained section. */
function panel(page, id) {
  return page.locator(`#editor [data-panel-id="${id}"]`);
}

/** Holds a header or tab at a destination with a real pointer gesture. */
async function holdDrag(page, source, destination) {
  const origin = await center(source);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(destination.x, destination.y, { steps: 12 });
}

/** Physically moves a header or tab to a destination and releases the pointer. */
async function drag(page, source, destination) {
  await holdDrag(page, source, destination);
  await page.mouse.up();
}

/** Mounts a persistent public consumer with a counted provider for declared reads. */
async function mountPersistent(page, fixture) {
  await page.evaluate(async (fixture) => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    window.workspace.dispose();
    window.panelReadCalls = 0;
    window.reopen = () =>
      mountWorkbench(document.getElementById("editor"), {
        ...fixture,
        storage: localStorage,
        storageKey: "window-layout",
        operations: {
          invoke: async () => {
            window.panelReadCalls++;
            return { loaded: true };
          },
        },
      });
    window.workspace = window.reopen();
  }, fixture);
}

/** Protects opt-in toolbar shortcuts and discovery of every panel through the Panels menu. */
test("schema toolbar choices leave other panel windows discoverable and independently closable", async (t) => {
  // Arrange: only Notes opts into the top bar; Summary starts hidden.
  const fixture = panelFixture();
  delete fixture.schema.panels.find((definition) => definition.id === "gamma").showInToolbar;
  const page = await workbenchPage(t, fixture);
  await expect(page.locator('[data-panel-toggle="alpha"]')).toBeVisible();
  await expect(page.locator('[data-panel-toggle="beta"], [data-panel-toggle="gamma"]')).toHaveCount(0);

  // Act: reveal a hidden window through the menu and edit its local input.
  await page.locator('summary[aria-label="Panels"]').click();
  const menu = page.locator('details:has(summary[aria-label="Panels"])');
  await menu.getByRole("button", { name: "Summary", exact: true }).focus();
  await menu.getByRole("button", { name: "Summary", exact: true }).press("Enter");
  await expect(panel(page, "gamma").getByRole("tab", { name: "Summary", exact: true })).toBeFocused();
  const input = panel(page, "gamma").getByRole("textbox", { name: "Summary text", exact: true });
  await input.fill("Retained summary");
  await input.blur();
  await panel(page, "gamma").getByRole("button", { name: "Hide Summary", exact: true }).click();

  // Assert: other windows stay open and reopening restores the local input without authoring a flow edit.
  await expect(panel(page, "alpha")).toBeVisible();
  await expect(panel(page, "beta")).toBeVisible();
  await expect(panel(page, "gamma")).toBeHidden();
  await page.locator('summary[aria-label="Panels"]').click();
  await menu.getByRole("button", { name: "Summary", exact: true }).click();
  await expect(input).toHaveValue("Retained summary");
  await page.locator('[data-action="collapse-toolbar"]').click();
  await panel(page, "gamma").getByRole("button", { name: "Hide Summary", exact: true }).click();
  await expect(page.getByRole("button", { name: "Expand toolbar", exact: true })).toBeFocused();
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects hosts that dispose the workbench synchronously from its public UI event. */
test("panel activation tolerates disposal by a UI event subscriber", async (t) => {
  // Arrange: the host closes the whole view when its next panel UI change is published.
  const page = await workbenchPage(t, panelFixture());
  await page.evaluate(() => window.workspace.on("ui", () => window.workspace.dispose()));

  // Act: open a panel through the public menu.
  await page.locator('summary[aria-label="Panels"]').click();
  await page.locator('details:has(summary[aria-label="Panels"])').getByRole("button", { name: "Summary", exact: true }).click();

  // Assert: disposal removes the root and leaves no delayed activation error.
  await expect(page.locator("[data-flowgraph-workbench]")).toHaveCount(0);
});

/** Protects pointer merging, accessible tab activation and retained generated-panel content. */
test("dropping a window on another header creates tabs without replacing panel inputs", async (t) => {
  // Arrange: each docked window starts with its own local state.
  const fixture = panelFixture();
  for (let index = 1; index <= 3; index++) {
    fixture.schema.panels.push({
      ...structuredClone(fixture.schema.panels.find((definition) => definition.id === "beta")),
      id: `extra-${index}`,
      title: `Additional panel ${index}`,
      visible: false,
    });
  }
  const page = await workbenchPage(t, fixture);
  const notes = panel(page, "alpha").getByRole("textbox", { name: "Notes text", exact: true });
  await notes.fill("Keep this note");
  await notes.blur();
  const retained = await notes.elementHandle();
  const before = await page.evaluate(() => window.workspace.model.document);

  // Act: drop Notes onto Checklist's window header.
  await drag(
    page,
    panel(page, "alpha").getByRole("tab", { name: "Notes", exact: true }),
    await center(panel(page, "beta").locator("header")),
  );

  // Assert: the source is selected in the merged window and keyboard tabs retain both bodies.
  await expect(page.getByRole("tab", { name: "Notes", exact: true })).toHaveAttribute("aria-selected", "true");
  const state = await page.evaluate(() => window.workspace.uiSnapshot.panels);
  assert.ok(state.alpha.tabGroupId);
  assert.equal(state.alpha.tabGroupId, state.beta.tabGroupId);
  assert.equal(state.alpha.layout.dockTo, "right");
  await page.getByRole("tab", { name: "Checklist", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Checklist", exact: true })).toBeFocused();
  await expect(panel(page, "beta")).toBeVisible();
  await page.locator('[data-panel-toggle="alpha"]').click();
  await expect(notes).toHaveValue("Keep this note");
  assert.equal(await retained.evaluate((element) => element.isConnected), true);
  assert.deepEqual(await page.evaluate(() => window.workspace.model.document), before);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);

  // An overflowed tab selected from Panels becomes visible without scrolling the host page.
  await page.evaluate(() => {
    for (let index = 1; index <= 3; index++) {
      window.workspace.mergePanels(`extra-${index}`, "beta");
    }
  });
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.locator('summary[aria-label="Panels"]').click();
  const last = page.locator('details:has(summary[aria-label="Panels"])').getByRole("button", { name: "Additional panel 3" });
  await last.focus();
  await last.press("Enter");
  const tab = page.getByRole("tab", { name: "Additional panel 3", exact: true });
  await expect(tab).toBeFocused();
  const visible = await tab.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const strip = element.closest('[role="tablist"]').getBoundingClientRect();
    return box.left >= strip.left - 1 && box.right <= strip.right + 1;
  });
  assert.equal(visible, true);
  assert.equal(await page.evaluate(() => window.scrollY), scrollY);
});

/** Protects tab tear-off, canceled previews and one-window geometry independent of authored history. */
test("a dragged tab becomes a floating window and Escape restores its complete previous layout", async (t) => {
  // Arrange: two panels begin in a schema-declared tab group.
  const page = await workbenchPage(t, panelFixture(true));
  await page.evaluate(() => window.workspace.setPanelVisible("beta", true));
  const before = await page.evaluate(() => window.workspace.uiSnapshot);
  const origin = await center(page.getByRole("tab", { name: "Checklist", exact: true }));
  const canvas = await page.locator("[data-graph-surface]").boundingBox();
  const destination = { x: canvas.x + canvas.width * 0.6, y: canvas.y + 250 };

  // Act: hold a tab away from its original strip, then cancel.
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(destination.x, destination.y, { steps: 12 });
  await expect(panel(page, "alpha")).toBeVisible();
  await expect(panel(page, "beta")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();

  // Assert: canceled group membership, selection and geometry match the public snapshot.
  assert.deepEqual(await page.evaluate(() => window.workspace.uiSnapshot), before);
  await expect(panel(page, "beta")).toBeVisible();
  await expect(panel(page, "alpha")).toBeHidden();

  // Act and assert: completing the same gesture separates that tab while keeping both windows usable.
  await drag(page, page.getByRole("tab", { name: "Checklist", exact: true }), destination);
  await expect(panel(page, "alpha")).toBeVisible();
  await expect(panel(page, "beta")).toBeVisible();
  const detached = await page.evaluate(() => window.workspace.uiSnapshot.panels.beta);
  assert.equal(detached.tabGroupId, null);
  assert.equal(detached.layout.dockTo, null);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects saved membership overrides, isolated mounts and removed-panel reconciliation. */
test("window tabs persist per mount and explicit detach survives schema grouping defaults", async (t) => {
  // Arrange: two instances share a schema but use separate storage scopes.
  const fixture = panelFixture(true);
  const page = await workbenchPage(t, fixture);
  await page.evaluate(async (fixture) => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    window.workspace.dispose();
    window.reopen = (schema = fixture.schema) =>
      mountWorkbench(document.getElementById("editor"), {
        schema,
        document: fixture.document,
        storage: localStorage,
        storageKey: "window-first",
      });
    window.workspace = window.reopen();
    const host = document.createElement("div");
    host.style.cssText = "width:1000px;height:600px";
    document.body.append(host);
    window.sibling = mountWorkbench(host, { ...fixture, storage: localStorage, storageKey: "window-second" });
  }, fixture);

  // Act: detach a declared tab, merge another window and reopen from saved UI state.
  await page.evaluate(() => {
    window.workspace.detachPanel("beta");
    window.workspace.setPanelVisible("gamma", true);
    window.workspace.mergePanels("alpha", "gamma");
    window.workspace.dispose();
    window.workspace = window.reopen();
  });

  // Assert: saved user grouping overrides defaults without affecting the sibling or authored history.
  const result = await page.evaluate(() => ({
    first: window.workspace.uiSnapshot,
    second: window.sibling.uiSnapshot,
    history: window.workspace.model.canUndo,
  }));
  assert.equal(result.first.panels.beta.tabGroupId, null);
  assert.ok(result.first.panels.alpha.tabGroupId);
  assert.equal(result.first.panels.alpha.tabGroupId, result.first.panels.gamma.tabGroupId);
  assert.equal(result.second.panels.alpha.tabGroupId, "__proto__");
  assert.equal(result.second.panels.beta.tabGroupId, "__proto__");
  assert.equal(result.history, false);

  // Removed schema panels cannot leave an invisible selected tab after reopening.
  await page.evaluate(() => {
    const schema = structuredClone(window.workspace.model.schema);
    schema.panels = schema.panels.filter((definition) => definition.id !== "gamma");
    window.workspace.dispose();
    window.workspace = window.reopen(schema);
    window.sibling.dispose();
  });
  await expect(panel(page, "alpha")).toBeVisible();
  await expect(panel(page, "gamma")).toHaveCount(0);
});

/** Protects the central canvas and existing layout when callers request invalid grouping operations. */
test("invalid window operations reject before changing panel state or authored history", async (t) => {
  // Arrange: independent windows surround the central graph canvas.
  const page = await workbenchPage(t, panelFixture());
  await page.evaluate(async () => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    const { schema, document } = window.workspace.model;
    const initialUi = window.workspace.uiSnapshot;
    initialUi.panels.canvas.tabGroupId = "imported";
    initialUi.panels.alpha.tabGroupId = "imported";
    initialUi.activeTabs.imported = "alpha";
    window.workspace.dispose();
    window.workspace = mountWorkbench(window.document.getElementById("editor"), { schema, document, initialUi });
  });
  await expect(page.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => window.workspace.uiSnapshot.panels.canvas.tabGroupId), null);

  // Act: attempt an unknown source and operations that would turn the central canvas into a tab.
  const rejected = await page.evaluate(() => {
    const errors = [];
    const before = window.workspace.uiSnapshot;
    for (const action of [
      () => window.workspace.mergePanels("missing", "alpha"),
      () => window.workspace.mergePanels("canvas", "alpha"),
      () => window.workspace.detachPanel("canvas"),
    ]) {
      try {
        action();
      } catch (error) {
        errors.push(error.name);
      }
    }
    return { errors, before, after: window.workspace.uiSnapshot };
  });

  // Assert: each failure preserves the complete detached layout snapshot and document history.
  assert.deepEqual(rejected.errors, ["RangeError", "TypeError", "TypeError"]);
  assert.deepEqual(rejected.after, rejected.before);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects destination and neighboring floating rectangles through merge, leader tear-off and remount. */
test("floating windows retain their positions when tabs merge and their leader separates", async (t) => {
  // Arrange: two floating windows have their automatically assigned initial rectangles.
  const fixture = panelFixture();
  for (const definition of fixture.schema.panels.filter((definition) => ["beta", "gamma"].includes(definition.id))) {
    definition.dock = "floating";
    definition.visible = true;
  }
  const page = await workbenchPage(t, fixture);
  await mountPersistent(page, fixture);
  const before = { target: await panel(page, "beta").boundingBox(), neighbor: await panel(page, "gamma").boundingBox() };

  // Act: merge a source window, reopen, then detach the original destination's leading tab.
  await page.evaluate(() => {
    window.workspace.mergePanels("alpha", "beta");
    window.workspace.dispose();
    window.workspace = window.reopen();
  });
  assert.deepEqual(await panel(page, "alpha").boundingBox(), before.target);
  await page.evaluate(() => window.workspace.detachPanel("beta"));

  // Assert: the remaining group and unrelated window retain their visible rectangles.
  assert.deepEqual(await panel(page, "alpha").boundingBox(), before.target);
  assert.deepEqual(await panel(page, "gamma").boundingBox(), before.neighbor);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects provider visibility lifecycle from temporary tab previews, even when model updates arrive. */
test("an inactive tab starts its open read only when tear-off commits", async (t) => {
  // Arrange: Checklist declares a read but begins behind Notes.
  const fixture = panelFixture(true);
  fixture.schema.operations.push({ id: "open-panel", effect: "read", request: { type: "any" }, response: { type: "any" } });
  fixture.schema.panels
    .find((definition) => definition.id === "beta")
    .reads.push({
      id: "load",
      operation: { operationId: "open-panel", request: { source: "literal", value: null } },
      refresh: ["open"],
    });
  const page = await workbenchPage(t, fixture);
  await mountPersistent(page, fixture);
  const canvas = await page.locator("[data-graph-surface]").boundingBox();
  const destination = { x: canvas.x + canvas.width * 0.6, y: canvas.y + 250 };

  // Act: hold the inactive tab outside its group and publish an unrelated model selection before canceling.
  await holdDrag(page, page.getByRole("tab", { name: "Checklist", exact: true }), destination);
  await page.evaluate(() => window.workspace.model.select({ targets: [{ kind: "node", id: "a" }] }));
  assert.equal(await page.evaluate(() => window.panelReadCalls), 0);
  await page.keyboard.press("Escape");
  await page.mouse.up();

  // Assert: cancellation leaves no read result; completing the gesture opens the panel exactly once.
  assert.equal(await page.evaluate(() => window.panelReadCalls), 0);
  assert.equal(await page.evaluate(() => window.workspace.panelSnapshot("beta").state.results.load), undefined);
  await drag(page, page.getByRole("tab", { name: "Checklist", exact: true }), destination);
  await expect.poll(() => page.evaluate(() => window.panelReadCalls)).toBe(1);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects stored membership when another UI setting changes during a held panel gesture. */
test("changing preferences during a tear-off saves the committed window layout", async (t) => {
  // Arrange: the workspace persists a declared tab group.
  const fixture = panelFixture(true);
  const page = await workbenchPage(t, fixture);
  await mountPersistent(page, fixture);
  const canvas = await page.locator("[data-graph-surface]").boundingBox();
  const destination = { x: canvas.x + canvas.width * 0.6, y: canvas.y + 250 };

  // Act: change a preference while a tab is held outside its original window, then reopen.
  await holdDrag(page, page.getByRole("tab", { name: "Checklist", exact: true }), destination);
  await page.evaluate(() => window.workspace.setPreferences({ reduceMotion: true }));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.evaluate(() => {
    window.workspace.dispose();
    window.workspace = window.reopen();
  });

  // Assert: the preference persists and the temporary detached membership does not.
  const state = await page.evaluate(() => window.workspace.uiSnapshot);
  assert.equal(state.panels.beta.tabGroupId, "__proto__");
  assert.equal(state.preferences.reduceMotion, true);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects schema-owned panel labels across selection changes, single tabs, tear-off and regrouping. */
test("panel tabs keep their schema titles in grouped and standalone windows", async (t) => {
  // Arrange: Inspector and Library start together with a separate group label.
  const fixture = routingFixture();
  const tabGroup = { id: "details", title: "Details" };
  fixture.schema.panels.push(
    { id: "inspector", kind: "builtin", role: "inspector", title: "Inspector", dock: "right", tabGroup },
    { id: "library", kind: "builtin", role: "catalog", title: "Library", dock: "right", tabGroup },
  );
  const page = await workbenchPage(t, fixture);
  const inspector = panel(page, "inspector");
  await expect(inspector.getByRole("tab", { name: "Inspector", exact: true })).toBeVisible();
  await expect(inspector.locator("header").getByRole("heading")).toHaveCount(0);

  // Act: select one node, detach the Inspector, then select another node.
  await page.evaluate(() => {
    window.workspace.model.select({ targets: [{ kind: "node", id: "a" }], primary: { kind: "node", id: "a" } });
    window.workspace.detachPanel("inspector");
  });
  await expect(inspector.getByRole("heading", { name: "Source", exact: true })).toBeVisible();
  await page.evaluate(() =>
    window.workspace.model.select({
      targets: [{ kind: "node", id: "b" }],
      primary: { kind: "node", id: "b" },
    }),
  );

  // Assert: single-panel windows retain their tabs; selection changes only the Inspector's content heading.
  await expect(inspector.getByRole("tab", { name: "Inspector", exact: true })).toBeVisible();
  await expect(inspector.getByRole("heading", { name: "Destination", exact: true })).toBeVisible();
  await expect(panel(page, "library").getByRole("tab", { name: "Library", exact: true })).toBeVisible();
  await expect(page.locator("[data-panel-header]").getByRole("heading")).toHaveCount(0);

  // Regrouping keeps the same labels and adds no authored edit.
  await page.evaluate(() => window.workspace.mergePanels("inspector", "library"));
  await expect(inspector.getByRole("tab", { name: "Inspector", exact: true })).toBeVisible();
  await expect(inspector.getByRole("tab", { name: "Library", exact: true })).toBeVisible();

  // The grip still moves the whole window when its header contains only tabs.
  const canvas = await page.locator("[data-graph-surface]").boundingBox();
  await drag(page, inspector.locator("[data-panel-drag-handle]"), { x: canvas.x + 120, y: canvas.y + 100 });
  const states = await page.evaluate(() => window.workspace.uiSnapshot.panels);
  assert.ok(states.inspector.tabGroupId);
  assert.equal(states.inspector.tabGroupId, states.library.tabGroupId);
  assert.equal(states.inspector.layout.dockTo, null);

  // A graph moved out of central placement also uses its schema-titled tab.
  await page.evaluate(() => window.workspace.dockPanel("canvas", "left"));
  await expect(panel(page, "canvas").getByRole("tab", { name: "Graph", exact: true })).toBeVisible();
  await expect(panel(page, "canvas").locator("header").getByRole("heading")).toHaveCount(0);

  // Compact windows keep their tabs and omit the desktop-only window drag grip.
  await page.locator("#editor").evaluate((element) => {
    element.style.width = "600px";
  });
  await expect(page.locator("[data-panel-drag-handle]:visible")).toHaveCount(0);
  await expect(inspector.getByRole("tab", { name: "Inspector", exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});
