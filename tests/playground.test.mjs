import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { DocumentModel } from "@flowgraph/editor";
import { samples } from "../examples/playground/samples.mjs";
import { draftKey, exportDocument, loadDraft, readDocument, saveDraft } from "../examples/playground/documents.mjs";
import { createPreviewServer } from "../scripts/preview.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

/** Playground samples edit through the public model and round-trip opaque authored content. */
test("playground samples edit through the public model and round-trip opaque authored content", () => {
  // Arrange.
  // Act and assert.
  for (const sample of samples) {
    const value = structuredClone(sample.document);
    value.extensions = { future: [true, null, { "literal.key": "keep" }] };
    value.nodes[0].values.unrecognized = { nested: [1, 2] };
    value.nodes[0].type = "future-node";
    const copy = readDocument(exportDocument(value), sample.schema);
    assert.deepEqual(copy, value);
    const model = new DocumentModel(sample.schema, copy);
    model.transact("Rename workflow", (draft) => draft.set({ kind: "document" }, ["values", "title"], "My workflow"));
    model.undo();
    assert.deepEqual(model.snapshot.document, value);
    const ids = new Set(copy.nodes.map((node) => node.id));
    for (const route of copy.connections) {
      assert.ok(ids.has(route.source.nodeId));
      assert.ok(ids.has(route.target.nodeId));
    }
  }
});

/** Sample route effects edit, attach and round-trip through public transactions and history. */
test("sample route effects edit, attach and round-trip through public transactions and history", () => {
  // Arrange.
  const effectTypes = ["record-transition", "send-notification"];
  const graphIdentities = (document) => ({
    nodes: document.nodes.map((node) => node.id),
    connections: document.connections.map((connection) => ({
      id: connection.id,
      source: connection.source,
      target: connection.target,
    })),
  });

  // Act and assert.
  for (const sample of samples) {
    const model = new DocumentModel(sample.schema, sample.document);
    const initial = model.document;
    const route = initial.connections.find((connection) => connection.blocks.effects?.length);
    assert.ok(route, `${sample.title} has an authored route effect to explore`);
    const effect = route.blocks.effects[0];
    assert.ok(effectTypes.includes(effect.type));
    assert.ok(typeof effect.values.message === "string" && effect.values.message.length > 0);
    const owner = { kind: "connection", id: route.id };
    const originalIdentities = graphIdentities(initial);

    const editedMessage = `Edited route effect for ${sample.title}`;
    assert.equal(
      model.transact("Edit route effect", (draft) => {
        draft.set({ kind: "block", id: effect.id }, ["values", "message"], editedMessage);
      }).kind,
      "accepted",
    );
    const edited = model.document;
    assert.equal(
      edited.connections.find((connection) => connection.id === route.id).blocks.effects[0].values.message,
      editedMessage,
    );

    const addedType = effectTypes.find((type) => type !== effect.type);
    let addedId;
    assert.equal(
      model.transact("Add route effect", (draft) => {
        addedId = draft.createBlock(owner, "effects", addedType);
        draft.set({ kind: "block", id: addedId }, ["values", "message"], "A second effect on this route");
      }).kind,
      "accepted",
    );
    const added = model.document;
    const effects = added.connections.find((connection) => connection.id === route.id).blocks.effects;
    assert.deepEqual(
      effects.map((block) => block.id),
      [effect.id, addedId],
    );
    assert.equal(effects[1].type, addedType);
    const imported = readDocument(exportDocument(added), sample.schema);
    assert.deepEqual(new DocumentModel(sample.schema, imported).document, added);

    assert.equal(
      model.transact("Remove route effect", (draft) => {
        draft.remove({ kind: "block", id: addedId });
      }).kind,
      "accepted",
    );
    const removed = model.document;
    assert.deepEqual(
      removed.connections.find((connection) => connection.id === route.id).blocks.effects.map((block) => block.id),
      [effect.id],
    );
    for (const expected of [added, edited, initial]) {
      assert.equal(model.undo(), true);
      assert.deepEqual(model.document, expected);
    }
    assert.equal(model.canUndo, false);
    for (const expected of [edited, added, removed]) {
      assert.equal(model.redo(), true);
      assert.deepEqual(model.document, expected);
    }
    for (const state of [edited, added, removed, imported]) {
      assert.deepEqual(graphIdentities(state), originalIdentities, `${sample.title} keeps node/route identities and endpoints`);
    }

    const beforeInvalidAttachment = model.snapshot;
    for (const type of effectTypes) {
      assert.throws(() =>
        model.transact("Reject node effect", (draft) => {
          draft.createBlock({ kind: "node", id: initial.nodes[0].id }, "checks", type);
        }),
      );
    }
    assert.throws(() =>
      model.transact("Reject annotation in effects", (draft) => {
        draft.createBlock(owner, "effects", "note");
      }),
    );
    assert.equal(model.snapshot, beforeInvalidAttachment, "incompatible attachments publish no document or history changes");

    for (const mode of ["missing", "empty"]) {
      const legacy = structuredClone(sample.document);
      for (const connection of legacy.connections) {
        if (mode === "missing") {
          delete connection.blocks.effects;
        } else {
          connection.blocks.effects = [];
        }
      }
      const restored = readDocument(exportDocument(legacy), sample.schema);
      assert.deepEqual(
        new DocumentModel(sample.schema, restored).document,
        legacy,
        "loading older drafts does not inject sample effects",
      );
    }
  }
});

/** Document imports reject incompatible or malformed data before replacing the graph. */
test("document imports reject incompatible or malformed data before replacing the graph", () => {
  // Arrange.
  const sample = samples[0];
  // Act and assert.
  for (const text of ["{", exportDocument(sample.schema), exportDocument(samples[1].document)]) {
    assert.throws(() => readDocument(text, sample.schema));
  }
  for (const mutate of [
    (value) => {
      value.formatVersion = "99";
    },
    (value) => {
      value.nodes[1].id = value.nodes[0].id;
    },
    (value) => {
      value.nodes[0].position = "invalid";
    },
    (value) => {
      value.connections = {};
    },
    (value) => {
      value.nodes[0].blocks.checks = {};
    },
  ]) {
    const value = structuredClone(sample.document);
    mutate(value);
    assert.throws(() => readDocument(JSON.stringify(value), sample.schema));
  }
});

/** Draft storage is per sample, validates reads, and propagates denied writes without losing data. */
test("draft storage is per sample, validates reads, and propagates denied writes without losing data", () => {
  // Arrange.
  const entries = new Map();
  const storage = { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
  // Act and assert.
  assert.equal(loadDraft(storage, samples[0]), null);
  assert.equal(loadDraft(undefined, samples[0]), null);
  saveDraft(storage, samples[0], samples[0].document);
  assert.deepEqual(loadDraft(storage, samples[0]), samples[0].document);
  assert.equal(loadDraft(storage, samples[1]), null);
  entries.set(draftKey(samples[1].id), "not json");
  assert.throws(() => loadDraft(storage, samples[1]));
  assert.equal(entries.get(draftKey(samples[1].id)), "not json");
  assert.throws(() => saveDraft(undefined, samples[0], samples[0].document));
  assert.throws(() =>
    saveDraft(
      {
        setItem() {
          throw new Error("Quota exceeded");
        },
      },
      samples[0],
      samples[0].document,
    ),
  );
});

const listen = async (server) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${server.address().port}`;
};
const close = async (server) => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
};
const importFile = (page, value) =>
  page.locator("#import-file").setInputFiles({
    name: "workflow.json",
    mimeType: "application/json",
    buffer: Buffer.from(typeof value === "string" ? value : JSON.stringify(value)),
  });
async function readJson(page) {
  await page.getByRole("button", { name: "View JSON", exact: true }).click();
  const value = JSON.parse(await page.locator("#json-content").textContent());
  await page.getByRole("button", { name: "Close JSON", exact: true }).click();
  return value;
}

/** Playground Component library edits and attaches effects to a physically selected route. */
test("playground Component library edits and attaches effects to a physically selected route", async () => {
  // Arrange.
  const server = createPreviewServer();
  const url = await listen(server);
  let browser;
  // Act and assert.
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Editorial review");
    await page.getByRole("button", { name: /Component library$/ }).click();
    const library = page.getByRole("region", { name: "Component library", exact: true });
    await expect(library).toBeVisible();
    await expect(library.getByRole("heading", { level: 3 })).toHaveText(["Nodes", "Actions", "Effects"]);
    const nodes = library.locator('[data-catalog-group="nodes"]');
    const actions = library.locator('[data-catalog-group="actions"]');
    const effects = library.locator('[data-catalog-group="effects"]');
    assert.equal(await nodes.locator('[data-catalog-kind="node"]').count(), samples[0].schema.nodes.length);
    assert.deepEqual(
      await actions.locator('[data-catalog-kind="block"]').evaluateAll((buttons) => {
        return buttons.map((button) => button.dataset.catalogType).sort();
      }),
      ["check", "note"],
    );
    assert.deepEqual(
      await effects.locator('[data-catalog-kind="block"]').evaluateAll((buttons) => {
        return buttons.map((button) => button.dataset.catalogType).sort();
      }),
      ["record-transition", "send-notification"],
    );
    const record = effects.locator('[data-catalog-type="record-transition"]');
    const notification = effects.locator('[data-catalog-type="send-notification"]');
    await expect(actions.locator('[data-catalog-type="check"]')).toBeEnabled();
    await expect(record).toBeDisabled();
    await expect(notification).toBeDisabled();
    await page.getByRole("button", { name: "Fit all", exact: true }).click();

    const route = page.locator('#workspace [data-graph-connection][data-connection-id="review-to-publish"]');
    const ring = await route.locator(".fg-connection-ring").boundingBox();
    assert.ok(ring, "the seeded route exposes a physical connection marker");
    await page.mouse.click(ring.x + ring.width / 2, ring.y + ring.height / 2);
    await expect(page.locator('[data-inspector-target="connection:review-to-publish"]')).toBeVisible();
    await expect(actions.locator('[data-catalog-type="check"]')).toBeDisabled();
    await expect(actions.locator('[data-catalog-type="note"]')).toBeDisabled();
    await expect(record).toBeEnabled();
    await expect(notification).toBeEnabled();
    assert.deepEqual(
      await library.locator('[data-catalog-kind="block"]').evaluateAll((buttons) => {
        return buttons
          .filter((button) => !button.disabled)
          .map((button) => button.dataset.catalogType)
          .sort();
      }),
      ["record-transition", "send-notification"],
    );

    const seededEditor = page.locator('[data-inspector-block="content-record-approval"]');
    const message = seededEditor.getByRole("textbox", { name: "Record message", exact: true });
    await expect(message).toHaveValue(
      samples[0].document.connections.find((connection) => connection.id === "review-to-publish").blocks.effects[0].values
        .message,
    );
    await expect(route.getByRole("button", { name: "Select block Record transition", exact: true })).toBeVisible();
    const editedMessage = "Record this reviewed story for the publishing team.";
    await message.fill(editedMessage);
    await message.press("Tab");
    const edited = await readJson(page);
    assert.equal(
      edited.connections.find((connection) => connection.id === "review-to-publish").blocks.effects[0].values.message,
      editedMessage,
    );

    await notification.click();
    const notificationEditor = page.locator('[data-inspector-target^="block:"]');
    await expect(notificationEditor.getByRole("textbox", { name: "Recipient", exact: true })).toHaveValue("Workflow team");
    const added = await readJson(page);
    const routeAfterAdd = added.connections.find((connection) => connection.id === "review-to-publish");
    assert.equal(routeAfterAdd.blocks.effects.length, 2);
    assert.equal(routeAfterAdd.blocks.effects[1].type, "send-notification");
    assert.deepEqual(added.nodes, samples[0].document.nodes);
    assert.deepEqual(
      added.connections.map((connection) => connection.id),
      samples[0].document.connections.map((connection) => connection.id),
    );

    await page.getByRole("button", { name: "Undo", exact: true }).click();
    assert.deepEqual(await readJson(page), edited);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    assert.deepEqual(await readJson(page), added);
    await page.locator('#workspace [data-graph-node][data-node-id="review"] [data-node-title]').click();
    await expect(actions.locator('[data-catalog-type="check"]')).toBeEnabled();
    await expect(record).toBeDisabled();
    await expect(notification).toBeDisabled();
    assert.deepEqual(await readJson(page), added, "selection and library availability do not edit the graph");
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await close(server);
  }
});

/** Playground descriptions stay editable and saved while badge-only cards retain their layout. */
test("Playground descriptions stay editable and saved while badge-only cards retain their layout", async () => {
  // Arrange.
  const server = createPreviewServer();
  const url = await listen(server);
  let browser;
  // Act and assert.
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    for (const sample of samples) {
      await page.goto(`${url}/?sample=${sample.id}`);
      await expect(page.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
      await expect(page.locator("#workspace [data-node-subtitle]:visible")).toHaveCount(0);
      const badgeOnly = sample.document.nodes.find((node) => Object.values(node.blocks).every((blocks) => blocks.length === 0));
      const withBlocks = sample.document.nodes.find((node) => Object.values(node.blocks).some((blocks) => blocks.length > 0));
      assert.ok(badgeOnly && withBlocks, `${sample.title} exercises both badge-only and block-bearing cards`);
      const card = page.locator(`#workspace [data-graph-node][data-node-id="${badgeOnly.id}"]`);
      await expect(card.locator("[data-node-badge]").first()).toBeVisible();
      const widths = await page.locator("#workspace [data-graph-node]").evaluateAll(
        (cards, ids) => {
          return ids.map((id) => Number.parseFloat(getComputedStyle(cards.find((card) => card.dataset.nodeId === id)).width));
        },
        [badgeOnly.id, withBlocks.id],
      );
      assert.deepEqual(widths, [144, 144], `${sample.title} keeps full card width for visible badges`);

      await card.locator("[data-node-title]").click();
      const description = page.getByRole("textbox", { name: "Description", exact: true });
      await expect(description).toHaveValue(badgeOnly.values.summary);
      const initial = await readJson(page);
      assert.deepEqual(initial, sample.document);
      const expected = structuredClone(initial);
      const editedSummary = `Private editing notes for ${sample.title}`;
      expected.nodes.find((node) => node.id === badgeOnly.id).values.summary = editedSummary;
      await description.fill(editedSummary);
      await description.press("Tab");
      assert.deepEqual(await readJson(page), expected);
      await expect(page.locator("#workspace [data-node-subtitle]:visible")).toHaveCount(0);
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await expect(description).toHaveValue(badgeOnly.values.summary);
      assert.deepEqual(await readJson(page), initial);
      await page.getByRole("button", { name: "Redo", exact: true }).click();
      await expect(description).toHaveValue(editedSummary);
      assert.deepEqual(await readJson(page), expected);

      const ports = await page.locator("#workspace [data-graph-node]").evaluateAll((cards) => {
        return cards.flatMap((card) => {
          const bounds = card.getBoundingClientRect();
          return [...card.querySelectorAll(".fg-port-row")].map((row) => {
            const circle = row.querySelector("[data-port-id]").getBoundingClientRect();
            const railRow = row.getBoundingClientRect();
            return {
              centered: Math.abs(circle.top + circle.height / 2 - railRow.top - railRow.height / 2) < 0.1,
              inside:
                circle.left >= bounds.left &&
                circle.right <= bounds.right &&
                circle.top >= bounds.top &&
                circle.bottom <= bounds.bottom,
            };
          });
        });
      });
      assert.ok(
        ports.length > 0 && ports.every((port) => port.centered && port.inside),
        `${sample.title} retains centered port icons inside its cards`,
      );

      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await expect(page.locator("#save-state")).toHaveText("Draft saved on this device");
      await page.reload();
      await expect(card.locator("[data-node-title]")).toBeVisible();
      await card.locator("[data-node-title]").click();
      await expect(description).toHaveValue(editedSummary);
      assert.deepEqual(await readJson(page), expected, "draft restoration keeps descriptions in authored values");
      await expect(page.locator("#workspace [data-node-subtitle]:visible")).toHaveCount(0);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await close(server);
  }
});

/** Playground browser editing, file boundaries, drafts, and responsive shell. */
test("playground browser editing, file boundaries, drafts, and responsive shell", async (context) => {
  // Arrange.
  const server = createPreviewServer();
  const url = await listen(server);
  let browser;
  // Act and assert.
  try {
    browser = await chromium.launch({ headless: true });
    const session = await browser.newContext({ viewport: { width: 1440, height: 1080 } });
    const page = await session.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await expect(page.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open Content review sample" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Editorial review");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("My editorial review");
    await page.getByRole("textbox", { name: "Name", exact: true }).press("Tab");
    await expect(page.locator("#save-state")).toHaveText("Unsaved changes");
    assert.equal((await readJson(page)).nodes.find((node) => node.id === "review").label, "My editorial review");

    await page.getByRole("button", { name: "Open Data pipeline sample" }).click();
    await expect(page.locator("#sample-title")).toHaveText("Data pipeline");
    await page.getByRole("button", { name: "Open Support triage sample" }).click();
    await expect(page.locator("#sample-title")).toHaveText("Support triage");
    await page.getByRole("button", { name: "Open Content review sample" }).click();
    assert.equal((await readJson(page)).nodes.find((node) => node.id === "review").label, "My editorial review");
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.locator("#save-state")).toHaveText("Draft saved on this device");
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("My editorial review");

    const imported = structuredClone(samples[0].document);
    imported.values.title = "Imported workflow";
    imported.unknownEnvelope = { keep: true };
    imported.nodes[0].values.extra = ["opaque", null];
    await importFile(page, imported);
    await expect(page.locator("#notice")).toContainText("Document imported");
    assert.deepEqual(await readJson(page), imported);
    await importFile(page, "{bad json");
    await expect(page.locator("#notice")).toContainText("Import failed");
    assert.deepEqual(await readJson(page), imported);
    await importFile(page, samples[1].document);
    await expect(page.locator("#notice")).toContainText("different schema");
    assert.deepEqual(await readJson(page), imported);

    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export JSON", exact: true }).click();
    const download = await downloadEvent;
    assert.equal(download.suggestedFilename(), "content-review.json");
    const chunks = [];
    for await (const chunk of await download.createReadStream()) {
      chunks.push(chunk);
    }
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString("utf8")), imported);

    await page.getByRole("button", { name: "Restore draft", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Replace this graph?" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.deepEqual(await readJson(page), imported);
    await page.getByRole("button", { name: "Restore draft", exact: true }).click();
    await page.getByRole("button", { name: "Replace graph", exact: true }).click();
    assert.equal((await readJson(page)).nodes.find((node) => node.id === "review").label, "My editorial review");
    await page.getByRole("button", { name: "Reset sample", exact: true }).click();
    await page.getByRole("button", { name: "Replace graph", exact: true }).click();
    assert.deepEqual(await readJson(page), samples[0].document);
    await page.getByRole("button", { name: "Restore draft", exact: true }).click();
    await page.getByRole("button", { name: "Replace graph", exact: true }).click();

    await page.getByRole("button", { name: "Quick guide", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "A few ways to find your flow." })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#guide-dialog")).not.toBeVisible();
    await session.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "View JSON", exact: true }).click();
    await page.getByRole("button", { name: "Schema", exact: true }).click();
    await page.getByRole("button", { name: "Copy JSON", exact: true }).click();
    await expect(page.locator("#json-feedback")).toHaveText("JSON copied to clipboard.");
    assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), samples[0].schema);
    await page.getByRole("button", { name: "Close JSON", exact: true }).click();
    await mkdir(path.join(root, "artifacts/playground-qa"), { recursive: true });
    const capture = { fullPage: true, animations: "disabled", style: ".notice{visibility:hidden}*{transition:none!important}" };
    await page.screenshot({ path: path.join(root, "artifacts/playground-qa/desktop.png"), ...capture });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(root, "artifacts/playground-qa/mobile.png"), ...capture });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1440, height: 1080 });
    await page.screenshot({ path: path.join(root, "artifacts/playground-qa/dark.png"), ...capture });
    assert.deepEqual(errors, []);
    await session.close();

    /** Reopening preserves a matching saved canvas transform. */
    await context.test("reopening preserves a matching saved canvas transform", async () => {
      // Arrange.
      const isolated = await browser.newContext();
      const viewport = { x: 113, y: 207, scale: 1.25 };
      await isolated.addInitScript(
        ({ documentId, viewport }) => {
          localStorage.setItem("flowgraph.viewport.v1:playground:content-review", JSON.stringify({ documentId, viewport }));
        },
        { documentId: samples[0].document.id, viewport },
      );
      const restored = await isolated.newPage();
      await restored.goto(url);
      // Act and assert.
      await expect(restored.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
      await restored.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))),
      );
      await expect(restored.locator(".fg-viewport")).toHaveCSS("transform", "matrix(1.25, 0, 0, 1.25, 113, 207)");
      await isolated.close();
    });

    /** Storage denied and corrupt drafts still leave a usable editor. */
    await context.test("storage denied and corrupt drafts still leave a usable editor", async () => {
      // Arrange.
      // Act and assert.
      for (const mode of ["denied", "corrupt"]) {
        const isolated = await browser.newContext();
        await isolated.addInitScript(
          ({ mode, key }) => {
            if (mode === "denied") {
              Object.defineProperty(window, "localStorage", {
                get() {
                  throw new Error("Storage denied");
                },
              });
            } else {
              localStorage.setItem(key, "broken draft");
            }
          },
          { mode, key: draftKey(samples[0].id) },
        );
        const fallback = await isolated.newPage();
        await fallback.goto(url);
        await expect(fallback.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
        if (mode === "denied") {
          await fallback.getByRole("button", { name: "Save draft", exact: true }).click();
          await expect(fallback.locator("#notice")).toContainText("could not be saved");
        } else {
          await expect(fallback.locator("#notice")).toContainText("stored data has been left intact");
          assert.equal(await fallback.evaluate((key) => localStorage.getItem(key), draftKey(samples[0].id)), "broken draft");
        }
        assert.deepEqual(await readJson(fallback), samples[0].document);
        await isolated.close();
      }
    });
  } finally {
    await browser?.close();
    await close(server);
  }
});

/** Static build and linked examples run beneath a hosting subpath. */
test("static build and linked examples run beneath a hosting subpath", async () => {
  // Arrange.
  const output = path.join(root, "artifacts/playground");
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, "removed-asset.txt"), "stale output");
  const removedDemo = path.join(output, "examples", "panels", "index.html");
  await mkdir(path.dirname(removedDemo), { recursive: true });
  await writeFile(removedDemo, "stale demo");
  execFileSync(process.execPath, ["scripts/build-playground.mjs"], { cwd: root });
  await assert.rejects(access(path.join(output, "removed-asset.txt")), { code: "ENOENT" });
  await assert.rejects(access(removedDemo), { code: "ENOENT" });
  const types = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".json": "application/json",
    ".svg": "image/svg+xml",
  };
  // Act.
  const server = createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url, "http://localhost").pathname;
      if (!pathname.startsWith("/project/")) {
        response.writeHead(404).end();
        return;
      }
      const file = path.resolve(output, pathname.slice("/project/".length) || "index.html");
      if (!file.startsWith(output + path.sep)) {
        response.writeHead(403).end();
        return;
      }
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream" }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  const url = await listen(server);
  let browser;
  // Assert.
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const errors = [];
    const violations = [];
    await page.exposeFunction("reportPolicyViolation", (violation) => violations.push(violation));
    await page.addInitScript(() =>
      document.addEventListener("securitypolicyviolation", (event) => {
        window.reportPolicyViolation({ directive: event.effectiveDirective, blocked: event.blockedURI });
      }),
    );
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400) {
        errors.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.goto(`${url}/project/?sample=data-pipeline`);
    await expect(page.locator("#sample-title")).toHaveText("Data pipeline");
    await expect(page.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
    // Theme assets work under the published CSP and keep the active choice across flows and reloads.
    await page.locator('summary[aria-label="Workspace Options"]').click();
    await page.getByLabel("Color theme", { exact: true }).selectOption("slate");
    await page.locator('summary[aria-label="Workspace Options"]').click();
    await page.getByRole("button", { name: "Open Support triage sample" }).click();
    await expect(page.getByLabel("Color theme", { exact: true })).toHaveValue("slate");
    await page.reload();
    await expect(page.getByLabel("Color theme", { exact: true })).toHaveValue("slate");
    await expect(page.getByRole("navigation", { name: "Explore examples", exact: true }).getByRole("link")).toHaveText([
      "Graph playground",
      "Multiple workspaces",
      "Control gallery",
    ]);
    await page.getByRole("link", { name: "Multiple workspaces" }).click();
    await expect(page.locator("[data-flowgraph-workbench]")).toHaveCount(2);
    await page.getByRole("link", { name: "Graph playground", exact: true }).click();
    await page.getByRole("link", { name: "Control gallery" }).click();
    await expect(page.locator("[data-flowgraph-workbench]")).toBeVisible();
    assert.deepEqual(errors, []);
    assert.deepEqual(violations, [], "ordinary navigation must work under the published CSP");

    await page.getByRole("link", { name: "Graph playground", exact: true }).click();
    await expect(page.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
    const hostile = structuredClone(samples[0].document);
    hostile.nodes[0].label = '<img src="https://outside.invalid/pixel" onerror="window.injected=true">';
    await importFile(page, hostile);
    await expect(page.locator("#notice")).toContainText("Document imported");
    assert.equal(await page.evaluate(() => window.injected), undefined);
    assert.equal(await page.locator('img[src="https://outside.invalid/pixel"]').count(), 0);
    assert.deepEqual(await readJson(page), hostile, "HTML-like values must remain literal authored data");

    const externalRequests = [];
    await page.route("https://outside.invalid/**", (route) => {
      externalRequests.push(route.request().url());
      return route.abort();
    });
    const blocked = await page.evaluate(async () => {
      const script = document.createElement("script");
      script.textContent = "window.inlineScriptRan = true";
      document.body.append(script);
      const button = document.createElement("button");
      button.setAttribute("onclick", "window.inlineHandlerRan = true");
      document.body.append(button);
      button.click();
      let requestBlocked = false;
      try {
        await fetch("https://outside.invalid/collect");
      } catch {
        requestBlocked = true;
      }
      return { scriptRan: !!window.inlineScriptRan, handlerRan: !!window.inlineHandlerRan, requestBlocked };
    });
    assert.deepEqual(blocked, { scriptRan: false, handlerRan: false, requestBlocked: true });
    await expect.poll(() => new Set(violations.map((item) => item.directive)).size).toBe(3);
    assert.deepEqual(
      new Set(violations.map((item) => item.directive)),
      new Set(["script-src-elem", "script-src-attr", "connect-src"]),
    );
    assert.deepEqual(externalRequests, [], "CSP blocks external requests before any network access");
  } finally {
    await browser?.close();
    await close(server);
  }
});
