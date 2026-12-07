import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { DocumentModel } from "../dist/index.js";
import { samples } from "../examples/playground/samples.mjs";
import { draftKey, exportDocument, loadDraft, readDocument, saveDraft } from "../examples/playground/documents.mjs";
import { createPreviewServer } from "../scripts/preview.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

test("playground samples edit through the public model and round-trip opaque authored content", () => {
  for (const sample of samples) {
    const value = structuredClone(sample.document);
    value.extensions = { future: [true, null, { "literal.key": "keep" }] };
    value.nodes[0].values.unrecognized = { nested: [1, 2] };
    value.nodes[0].type = "future-node";
    const copy = readDocument(exportDocument(value), sample.schema);
    assert.deepEqual(copy, value);
    const model = new DocumentModel(sample.schema, copy);
    model.transact("Rename workflow", draft => draft.set({ kind: "document" }, ["values", "title"], "My workflow"));
    model.undo();
    assert.deepEqual(model.snapshot.document, value);
    const ids = new Set(copy.nodes.map(node => node.id));
    for (const route of copy.connections) {
      assert.ok(ids.has(route.source.nodeId));
      assert.ok(ids.has(route.target.nodeId));
    }
  }
});

test("document imports reject incompatible or malformed data before replacing the graph", () => {
  const sample = samples[0];
  for (const text of ["{", exportDocument(sample.schema), exportDocument(samples[1].document)]) {
    assert.throws(() => readDocument(text, sample.schema));
  }
  for (const mutate of [
    value => { value.formatVersion = "99"; },
    value => { value.nodes[1].id = value.nodes[0].id; },
    value => { value.nodes[0].position = "invalid"; },
    value => { value.connections = {}; },
    value => { value.nodes[0].blocks.checks = {}; }
  ]) {
    const value = structuredClone(sample.document);
    mutate(value);
    assert.throws(() => readDocument(JSON.stringify(value), sample.schema));
  }
});

test("draft storage is per sample, validates reads, and propagates denied writes without losing data", () => {
  const entries = new Map();
  const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
  assert.equal(loadDraft(storage, samples[0]), null);
  assert.equal(loadDraft(undefined, samples[0]), null);
  saveDraft(storage, samples[0], samples[0].document);
  assert.deepEqual(loadDraft(storage, samples[0]), samples[0].document);
  assert.equal(loadDraft(storage, samples[1]), null);
  entries.set(draftKey(samples[1].id), "not json");
  assert.throws(() => loadDraft(storage, samples[1]));
  assert.equal(entries.get(draftKey(samples[1].id)), "not json");
  assert.throws(() => saveDraft(undefined, samples[0], samples[0].document));
  assert.throws(() => saveDraft({ setItem() { throw new Error("Quota exceeded"); } }, samples[0], samples[0].document));
});

const listen = async server => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${server.address().port}`;
};
const close = async server => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
};
const importFile = (page, value) => page.locator("#import-file").setInputFiles({
  name: "workflow.json", mimeType: "application/json", buffer: Buffer.from(typeof value === "string" ? value : JSON.stringify(value))
});
async function readJson(page) {
  await page.getByRole("button", { name: "View JSON", exact: true }).click();
  const value = JSON.parse(await page.locator("#json-content").textContent());
  await page.getByRole("button", { name: "Close JSON", exact: true }).click();
  return value;
}

test("playground browser editing, file boundaries, drafts, and responsive shell", async context => {
  const server = createPreviewServer();
  const url = await listen(server);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const session = await browser.newContext({ viewport: { width: 1440, height: 1080 } });
    const page = await session.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(url);
    await expect(page.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open Content review sample" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Editorial review");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("My editorial review");
    await page.getByRole("textbox", { name: "Name", exact: true }).press("Tab");
    await expect(page.locator("#save-state")).toHaveText("Unsaved changes");
    assert.equal((await readJson(page)).nodes.find(node => node.id === "review").label, "My editorial review");

    await page.getByRole("button", { name: "Open Data pipeline sample" }).click();
    await expect(page.locator("#sample-title")).toHaveText("Data pipeline");
    await page.getByRole("button", { name: "Open Support triage sample" }).click();
    await expect(page.locator("#sample-title")).toHaveText("Support triage");
    await page.getByRole("button", { name: "Open Content review sample" }).click();
    assert.equal((await readJson(page)).nodes.find(node => node.id === "review").label, "My editorial review");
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
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString("utf8")), imported);

    await page.getByRole("button", { name: "Restore draft", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Replace this graph?" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.deepEqual(await readJson(page), imported);
    await page.getByRole("button", { name: "Restore draft", exact: true }).click();
    await page.getByRole("button", { name: "Replace graph", exact: true }).click();
    assert.equal((await readJson(page)).nodes.find(node => node.id === "review").label, "My editorial review");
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

    await context.test("reopening preserves a matching saved canvas transform", async () => {
      const isolated = await browser.newContext();
      const viewport = { x: 113, y: 207, scale: 1.25 };
      await isolated.addInitScript(({ documentId, viewport }) => {
        localStorage.setItem("flowgraph.viewport.v1:playground:content-review", JSON.stringify({ documentId, viewport }));
      }, { documentId: samples[0].document.id, viewport });
      const restored = await isolated.newPage();
      await restored.goto(url);
      await expect(restored.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
      await restored.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
      await expect(restored.locator(".fg-viewport")).toHaveCSS("transform", "matrix(1.25, 0, 0, 1.25, 113, 207)");
      await isolated.close();
    });

    await context.test("storage denied and corrupt drafts still leave a usable editor", async () => {
      for (const mode of ["denied", "corrupt"]) {
        const isolated = await browser.newContext();
        await isolated.addInitScript(({ mode, key }) => {
          if (mode === "denied") Object.defineProperty(window, "localStorage", { get() { throw new Error("Storage denied"); } });
          else localStorage.setItem(key, "broken draft");
        }, { mode, key: draftKey(samples[0].id) });
        const fallback = await isolated.newPage();
        await fallback.goto(url);
        await expect(fallback.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
        if (mode === "denied") {
          await fallback.getByRole("button", { name: "Save draft", exact: true }).click();
          await expect(fallback.locator("#notice")).toContainText("could not be saved");
        } else {
          await expect(fallback.locator("#notice")).toContainText("stored data has been left intact");
          assert.equal(await fallback.evaluate(key => localStorage.getItem(key), draftKey(samples[0].id)), "broken draft");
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

test("static build and linked examples run beneath a hosting subpath", async () => {
  const output = path.join(root, "artifacts/playground");
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, "removed-asset.txt"), "stale output");
  execFileSync(process.execPath, ["scripts/build-playground.mjs"], { cwd: root });
  await assert.rejects(access(path.join(output, "removed-asset.txt")), { code: "ENOENT" });
  const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
  const server = createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url, "http://localhost").pathname;
      if (!pathname.startsWith("/project/")) { response.writeHead(404).end(); return; }
      const file = path.resolve(output, pathname.slice("/project/".length) || "index.html");
      if (!file.startsWith(output + path.sep)) { response.writeHead(403).end(); return; }
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream" }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  const url = await listen(server);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const errors = [];
    const violations = [];
    await page.exposeFunction("reportPolicyViolation", violation => violations.push(violation));
    await page.addInitScript(() => document.addEventListener("securitypolicyviolation", event => {
      window.reportPolicyViolation({ directive: event.effectiveDirective, blocked: event.blockedURI });
    }));
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    await page.goto(`${url}/project/?sample=data-pipeline`);
    await expect(page.locator("#sample-title")).toHaveText("Data pipeline");
    await expect(page.getByRole("region", { name: "Graph canvas", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Panels & callbacks" }).click();
    await expect(page.locator("[data-flowgraph-workbench]")).toBeVisible();
    await page.getByRole("link", { name: "Graph playground", exact: true }).click();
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
    await page.route("https://outside.invalid/**", route => { externalRequests.push(route.request().url()); return route.abort(); });
    const blocked = await page.evaluate(async () => {
      const script = document.createElement("script");
      script.textContent = "window.inlineScriptRan = true";
      document.body.append(script);
      const button = document.createElement("button");
      button.setAttribute("onclick", "window.inlineHandlerRan = true");
      document.body.append(button);
      button.click();
      let requestBlocked = false;
      try { await fetch("https://outside.invalid/collect"); } catch { requestBlocked = true; }
      return { scriptRan: !!window.inlineScriptRan, handlerRan: !!window.inlineHandlerRan, requestBlocked };
    });
    assert.deepEqual(blocked, { scriptRan: false, handlerRan: false, requestBlocked: true });
    await expect.poll(() => new Set(violations.map(item => item.directive)).size).toBe(3);
    assert.deepEqual(new Set(violations.map(item => item.directive)), new Set(["script-src-elem", "script-src-attr", "connect-src"]));
    assert.deepEqual(externalRequests, [], "CSP blocks external requests before any network access");
  } finally {
    await browser?.close();
    await close(server);
  }
});
