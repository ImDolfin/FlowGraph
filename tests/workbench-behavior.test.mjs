import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { center, guideDistance, routeMetrics, routingFixture, workbenchPage } from "./helpers/workbench-page.mjs";

const marker = (page) => page.locator('[data-connection-id="edge"] .fg-connection-ring');
const authored = (page) => page.evaluate(() => window.workspace.model.document);

/** Protects saved link guides through physical dragging, history, serialization and remounting. */
test("dragging a link guide saves one undoable position and survives a document round trip", async (t) => {
  for (const connectionStyle of ["curved", "orthogonal"]) {
    // Arrange: use the same authored route in both supported styles.
    const page = await workbenchPage(t, routingFixture(), { preferences: { connectionStyle } });
    const before = await authored(page);
    const origin = await center(marker(page));
    const destination = { x: origin.x + 30, y: origin.y + 140 };
    const expected = await page.locator("[data-graph-surface]").evaluate((surface, point) => {
      const bounds = surface.getBoundingClientRect();
      const viewport = window.workspace.graphSnapshot.viewport;
      return {
        x: (point.x - bounds.x - viewport.x) / viewport.scale,
        y: (point.y - bounds.y - viewport.y) / viewport.scale,
      };
    }, destination);
    // Act: hold the guide away from its original route.
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(destination.x, destination.y, { steps: 12 });
    // Assert: the preview follows the guide before any authored edit exists.
    await expect.poll(() => guideDistance(page)).toBeLessThan(2);
    assert.deepEqual(await authored(page), before, "a held drag is still a preview");
    // Act: releasing the pointer saves its final canvas position.
    await page.mouse.up();
    await expect.poll(async () => (await authored(page)).connections[0].position).toBeTruthy();
    // Assert: the pointer position is saved while endpoint nodes stay unchanged.
    const saved = await authored(page);
    assert.ok(Math.abs(saved.connections[0].position.x - expected.x) < 0.1);
    assert.ok(Math.abs(saved.connections[0].position.y - expected.y) < 0.1);
    assert.deepEqual(saved.nodes, before.nodes);
    // Act and assert: undo removes one edit and redo restores the same visible guide.
    await page.evaluate(() => window.workspace.model.undo());
    assert.deepEqual(await authored(page), before);
    assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false, "one drag creates one authored edit");
    await page.evaluate(() => window.workspace.model.redo());
    assert.deepEqual(await authored(page), saved);
    await expect.poll(() => guideDistance(page)).toBeLessThan(2);
    // Act: remount from serialized authored data.
    await page.evaluate(async () => {
      const { parseContract, serializeContract } = await import("/dist/index.js");
      window.mountConsumer(parseContract(serializeContract(window.workspace.model.document)));
    });
    // Assert: the restored route still passes through its saved guide.
    assert.deepEqual(await authored(page), saved);
    await expect.poll(() => guideDistance(page)).toBeLessThan(2);
    // Act and assert: reset restores automatic placement and remains undoable.
    const restored = await center(marker(page));
    await page.mouse.click(restored.x, restored.y);
    await page.getByRole("button", { name: "Reset link position", exact: true }).click();
    assert.equal(Object.hasOwn((await authored(page)).connections[0], "position"), false);
    await page.evaluate(() => window.workspace.model.undo());
    assert.deepEqual((await authored(page)).connections[0].position, saved.connections[0].position);
  }
});

/** Protects visible connection previews without authoring a tentative route. */
test("a connection preview clears obstacles and Escape leaves the authored graph unchanged", async (t) => {
  // Arrange: the target remains beyond an intervening card.
  const page = await workbenchPage(t, routingFixture());
  const before = await authored(page);
  const source = await center(page.locator('[data-node-id="a"] [data-port-id="out"]'));
  const target = await center(page.locator('[data-node-id="b"] [data-port-id="in"]'));

  // Act: hold a new connection above empty canvas near its destination.
  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  await page.mouse.move(target.x - 25, target.y + 80, { steps: 10 });

  // Assert: the preview avoids the card and has not become authored content.
  await expect(page.locator("[data-pending-connection]")).toBeVisible();
  await expect.poll(() => routeMetrics(page, true)).toEqual({ clear: true, attached: true });
  assert.deepEqual(await authored(page), before);

  // Act and assert: cancellation removes the tentative route without an undo entry.
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator("[data-pending-connection]")).toBeHidden();
  assert.deepEqual(await authored(page), before);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects route clearance and exact attachments when an unrelated authored card moves into the corridor. */
test("painted routes clear an intervening card before and after the obstacle moves", async (t) => {
  for (const connectionStyle of ["curved", "orthogonal"]) {
    // Arrange: the initial route clears an unrelated card in either style.
    const page = await workbenchPage(t, routingFixture(), { preferences: { connectionStyle } });
    await expect.poll(() => routeMetrics(page)).toEqual({ clear: true, attached: true });
    // Act: move the blocker into the previous corridor.
    await page.evaluate(() =>
      window.workspace.model.transact("Move obstacle", (draft) => {
        draft.set({ kind: "node", id: "blocker" }, ["position"], { x: 450, y: 235 });
      }),
    );
    // Assert: rerouting keeps the line clear and attached to its named ports.
    await expect.poll(() => routeMetrics(page)).toEqual({ clear: true, attached: true });
    // Act and assert: undo returns to the original obstacle position and clear route.
    await page.evaluate(() => window.workspace.model.undo());
    await expect.poll(() => routeMetrics(page)).toEqual({ clear: true, attached: true });
    assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
  }
});

/** Protects readable port labels without moving their hit targets or authoring graph changes. */
test("port labels disclose on hover and focus while icons stay in their side rails", async (t) => {
  // Arrange.
  const fixture = routingFixture();
  fixture.schema.nodes[0].rules.ports[0].label = "Inbound review result";
  fixture.schema.nodes[0].rules.ports[1].label = "Approved review result";
  fixture.document.nodes[0].blocks.notes = [{ id: "port-note", type: "note", values: {} }];
  const page = await workbenchPage(t, fixture);
  const card = page.locator('[data-graph-node][data-node-id="a"]');
  const input = card.locator('[data-port-id="in"]');
  const label = card.locator('[data-port-label="in"] .fg-port-label-full');
  const before = await input.boundingBox();
  await input.hover();
  await expect(label).toBeVisible();
  assert.deepEqual(await input.boundingBox(), before);
  await page.mouse.move(10, 10);
  await input.focus();
  await expect(label).toBeVisible();
  assert.deepEqual(await input.boundingBox(), before);
  // Act.
  await card.locator("[data-node-port-toggle]").click();
  // Assert.
  for (const full of await card.locator(".fg-port-label-full").all()) {
    await expect(full).toBeVisible();
  }
  const rails = await card.evaluate((element) => {
    const main = element.querySelector(".fg-node-main").getBoundingClientRect();
    return [...element.querySelectorAll("[data-port-id]")].every((port) => {
      const icon = port.getBoundingClientRect();
      return port.dataset.portDirection === "input" ? icon.right <= main.left : icon.left >= main.right;
    });
  });
  assert.equal(rails, true);
  await expect.poll(async () => (await routeMetrics(page)).attached).toBe(true);
  assert.deepEqual(await authored(page), fixture.document);
});

/** Protects the final pointer release and cancellation outcomes without counting internal paints or measurements. */
test("pointer bursts commit the final released coordinates and Escape cancels an uncommitted move", async (t) => {
  // Arrange.
  const page = await workbenchPage(t, routingFixture());
  // Act.
  const result = await page.locator('[data-node-id="a"] [data-node-title]').evaluate((title) => {
    const bounds = title.getBoundingClientRect();
    const origin = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const pointer = (type, dx, dy) =>
      new PointerEvent(type, {
        pointerId: 31,
        button: 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: origin.x + dx,
        clientY: origin.y + dy,
        bubbles: true,
      });
    const before = structuredClone(window.workspace.model.document);
    title.dispatchEvent(pointer("pointerdown", 0, 0));
    for (let step = 1; step <= 20; step++) {
      document.dispatchEvent(pointer("pointermove", step, step));
    }
    const previewUnchanged = JSON.stringify(window.workspace.model.document) === JSON.stringify(before);
    document.dispatchEvent(pointer("pointerup", 60, 75));
    return { before, previewUnchanged, after: window.workspace.model.document };
  });
  // Assert.
  assert.equal(result.previewUnchanged, true);
  assert.deepEqual(result.after.nodes[0].position, { x: 180, y: 255 });
  await page.evaluate(() => window.workspace.model.undo());
  assert.deepEqual(await authored(page), result.before);
  const origin = await center(page.locator('[data-node-id="a"] [data-node-title]'));
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + 80, origin.y + 80);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual(await authored(page), result.before);
  assert.equal(await page.evaluate(() => window.workspace.model.canUndo), false);
});

/** Protects invalid public mount options and preference updates before they can alter a consumer's DOM or current settings. */
test("invalid mount configuration preserves host content and invalid preference updates preserve current values", async (t) => {
  // Arrange.
  const page = await workbenchPage(t, routingFixture());
  // Act.
  const result = await page.evaluate(async () => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    const host = document.createElement("div");
    host.append(document.createElement("span"));
    document.body.append(host);
    const failures = [];
    for (const options of [
      { graphNavigation: { minimumScale: 0 } },
      { graphNavigation: { minimumScale: 2, maximumScale: 1 } },
      { preferencePresets: { graphGridSizes: [0] } },
    ]) {
      try {
        mountWorkbench(host, { schema: window.workspace.model.schema, document: window.workspace.model.document, ...options });
        failures.push("accepted");
      } catch (error) {
        failures.push(error.name);
      }
    }
    const before = window.workspace.uiSnapshot.preferences;
    window.workspace.setPreferences({ graphGridSize: 0, listVisibleRows: 0 });
    return { failures, children: host.children.length, before, after: window.workspace.uiSnapshot.preferences };
  });
  // Assert.
  assert.deepEqual(result.failures, ["RangeError", "RangeError", "RangeError"]);
  assert.equal(result.children, 1);
  assert.deepEqual(result.after, result.before);
});

/** Protects effect eligibility in consumer controls while retaining editable, previously authored effects. */
test("schema effect opt-in changes attachment controls while loaded effects remain editable", async (t) => {
  // Arrange.
  const fixture = routingFixture();
  fixture.schema.panels.push(
    { id: "definitions", kind: "builtin", role: "catalog", title: "Components", dock: "left" },
    { id: "properties", kind: "builtin", role: "inspector", title: "Properties", dock: "right" },
  );
  fixture.schema.blocks[0].allowAsEffect = false;
  fixture.schema.blocks[0].fields = [
    {
      id: "message",
      label: "Legacy message",
      binding: ["values", "message"],
      control: "text",
      value: { type: "string" },
    },
  ];
  fixture.document.connections[0].blocks.effects = [
    {
      id: "legacy-effect",
      type: "note",
      values: { message: "Loaded before effect opt-in" },
    },
  ];
  const page = await workbenchPage(t, fixture);
  // Act.
  await page.evaluate(async () => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    const { schema, document } = window.workspace.model.snapshot;
    window.workspace.dispose();
    window.effectsAllowed = false;
    window.workspace = mountWorkbench(window.document.getElementById("editor"), {
      schema,
      document,
      documentOptions: {
        policy: {
          evaluate(proposal) {
            const updated = structuredClone(proposal.schema);
            updated.blocks[0].allowAsEffect = window.effectsAllowed;
            return { kind: "accept", document: proposal.proposed, schema: updated };
          },
        },
      },
    });
    const selected = { kind: "connection", id: "edge" };
    window.workspace.model.select({ targets: [selected], primary: selected });
  });
  const note = page.locator('[data-panel-id="definitions"] [data-catalog-type="note"]');
  const add = page.locator('[data-panel-id="properties"] [data-inspector-add-block="effects"]');
  // Assert.
  await expect(note).toBeDisabled();
  await expect(add).toBeDisabled();
  await page.evaluate(() => {
    window.effectsAllowed = true;
    window.workspace.model.transact("Allow effects", (draft) => draft.set({ kind: "document" }, ["values", "permission"], true));
  });
  await expect(note).toBeEnabled();
  await expect(add).toBeEnabled();
  await page.evaluate(() => {
    window.effectsAllowed = false;
    window.workspace.model.transact("Disable effects", (draft) =>
      draft.set({ kind: "document" }, ["values", "permission"], false),
    );
  });
  await expect(note).toBeDisabled();
  await expect(add).toBeDisabled();
  const message = page.getByRole("textbox", { name: "Legacy message", exact: true });
  await expect(message).toHaveValue("Loaded before effect opt-in");
  await message.fill("Still editable");
  await message.blur();
  assert.equal((await authored(page)).connections[0].blocks.effects[0].values.message, "Still editable");
  await page.evaluate(() => window.workspace.model.undo());
  assert.equal((await authored(page)).connections[0].blocks.effects[0].values.message, "Loaded before effect opt-in");
});
