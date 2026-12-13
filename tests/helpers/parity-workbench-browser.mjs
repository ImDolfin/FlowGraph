import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./http-server.mjs";

/** Checks reusable shell behavior and edits through its public browser boundary. */
export async function verifyParityWorkbenchBrowser() {
  const server = await serveConsumer(fileURLToPath(new URL("../../", import.meta.url)));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1100 }, colorScheme: "light" });
    await page.goto(new URL("package.json", server.url).href);
    await page.setContent('<style>html,body{margin:0}#one{width:1200px;height:800px}#two{width:640px;height:700px}.host-brand{color:rgb(12,34,56)}</style><div id="one"></div><div id="two"></div>');
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    await page.evaluate(async origin => {
      const { mountWorkbench } = await import(origin + "/dist/workbench.js");
      const group = (id, title) => ({ id, title });
      const schema = {
        kind: "schema", formatVersion: "1.0", id: "parity", operations: [], connections: [],
        fields: [
          { id: "id", label: "Flow ID", control: "text", value: { type: "string" }, binding: ["id"] },
          { id: "version", label: "Version", control: "number", value: { type: "number" }, binding: ["values", "version"] },
          { id: "metadata", label: "Metadata", control: "string-map", value: { type: "any" }, binding: ["values", "metadata"] }
        ],
        nodes: [{ type: "note", label: "Note", appearance: { identity: ["values", "businessId"] }, fields: [{ id: "label", label: "Label", control: "text", value: { type: "string" }, binding: ["label"] }, { id: "businessId", label: "Business ID", control: "text", value: { type: "string" }, binding: ["values", "businessId"] }], rules: { ports: [], blockSlots: [{ id: "effects", label: "Effects", allowedTypes: ["text"], minItems: 1 }] } }],
        blocks: [{ type: "text", label: "Note block", fields: [{ id: "body", label: "Body", control: "text", value: { type: "string" }, binding: ["values", "body"], defaultValue: "Hello" }] }],
        panels: [
          { id: "canvas", kind: "builtin", role: "graph", title: "Graph" },
          { id: "header", kind: "builtin", role: "document", fields: ["id", "version"], title: "Header", dock: "left", visible: false, tabGroup: group("flow", "Flow") },
          { id: "navigation", kind: "builtin", role: "navigation", title: "Navigate", dock: "left", visible: false, tabGroup: group("flow", "Flow") },
          { id: "metadata", kind: "builtin", role: "document", fields: ["metadata"], title: "Meta", dock: "left", visible: false, tabGroup: group("flow", "Flow") },
          { id: "catalog", kind: "builtin", role: "catalog", title: "Library", dock: "left", visible: false },
          { id: "properties", kind: "builtin", role: "inspector", title: "Inspector", dock: "right" },
          { id: "log", kind: "builtin", role: "console", title: "Console", dock: "bottom", tabGroup: group("output", "Output") },
          { id: "issues", kind: "builtin", role: "validation", title: "Validation", dock: "bottom", tabGroup: group("output", "Output") },
          { id: "execution", kind: "custom", title: "Execution", dock: "bottom", tabGroup: group("output", "Output"), fields: [], lists: [], reads: [], actions: [] },
          { id: "json", kind: "builtin", role: "json", title: "Flow JSON", dock: "bottom", tabGroup: group("output", "Output") }
        ]
      };
      const document = { kind: "document", formatVersion: "1.0", id: "original", schemaId: "parity", values: { version: 1, metadata: JSON.parse('{"__proto__":"preserved","keep":"yes","opaque":{"future":true}}') }, nodes: [{ id: "one", type: "note", label: "First", position: { x: 100, y: 100 }, values: { businessId: "public-id" }, blocks: { effects: [] } }], connections: [] };
      const brand = window.document.createElement("span"); brand.id = "host-brand"; brand.className = "host-brand"; brand.textContent = "Brand";
      window.first = mountWorkbench(window.document.querySelector("#one"), { schema, document, toolbarStart: brand, storage: localStorage, storageKey: "parity-one", documentOptions: { policy: { evaluate: proposal => ({ kind: "accept", document: proposal.proposed, schema: window.replacementSchema ?? proposal.schema }) } } });
      window.second = mountWorkbench(window.document.querySelector("#two"), { schema, document });
      first.model.select({ targets: [{ kind: "node", id: "one" }], primary: { kind: "node", id: "one" } }); first.refresh();
    }, new URL(server.url).origin);
    const one = page.locator("#one");
    await expect(one.locator('[data-panel-id="log"]')).toBeVisible();
    await expect(one.locator('[data-panel-id="execution"]')).toBeHidden();
    await expect(one.locator('[data-panel-toggle="header"]')).toHaveText("[ ] Flow");
    const geometry = await page.evaluate(() => {
      const root = first.root.shadowRoot, rect = selector => { const { x, y, width, height } = root.querySelector(selector).getBoundingClientRect(); return { x, y, width, height }; };
      return { graph: rect('[data-panel-id="canvas"]'), inspector: rect('[data-panel-id="properties"]'), output: rect('[data-panel-id="log"]'), toolbar: rect('[data-toolbar]'), brandColor: getComputedStyle(document.querySelector("#host-brand")).color, isSlotted: Boolean(document.querySelector("#host-brand").assignedSlot), theme: getComputedStyle(first.root).getPropertyValue("--bg").trim() };
    });
    assert.deepEqual(geometry.graph, { x: 0, y: 32, width: 898, height: 518 });
    assert.equal(geometry.inspector.width, 302); assert.equal(geometry.inspector.x, 898);
    assert.equal(geometry.output.height, 250); assert.equal(geometry.output.width, 898);
    assert.equal(geometry.toolbar.height, 32); assert.equal(geometry.brandColor, "rgb(12, 34, 56)"); assert.equal(geometry.isSlotted, true); assert.equal(geometry.theme, "#fff6fc");
    const failedMount = await page.evaluate(async origin => {
      const { mountWorkbench } = await import(origin + "/dist/workbench.js");
      const brand = document.querySelector("#host-brand"), parent = brand.parentNode, slot = brand.getAttribute("slot");
      let rejected = false;
      try { mountWorkbench(document.querySelector("#two"), { schema: first.model.snapshot.schema, document: first.model.snapshot.document, toolbarStart: brand, viewport: { x: 0, y: 0, scale: 0 } }); }
      catch { rejected = true; }
      return { rejected, sameParent: brand.parentNode === parent, sameSlot: brand.getAttribute("slot") === slot, roots: document.querySelectorAll("[data-flowgraph-workbench]").length };
    }, new URL(server.url).origin);
    assert.deepEqual(failedMount, { rejected: true, sameParent: true, sameSlot: true, roots: 2 });
    await one.locator('[data-panel-id="properties"]').getByRole("textbox", { name: "Business ID", exact: true }).fill("edited-public-id");
    assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].id), "one");
    assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].values.businessId), "edited-public-id");
    await one.locator('[data-panel-id="properties"]').getByRole("button", { name: "Reset Business ID", exact: true }).click();
    assert.equal(await page.evaluate(() => Object.hasOwn(first.model.snapshot.document.nodes[0].values, "businessId")), false);
    await one.locator('[data-action="undo"]').click();
    assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].values.businessId), "edited-public-id");
    await page.evaluate(() => first.setPanelVisible("execution", true));
    await expect(one.locator('[data-panel-id="execution"]')).toBeVisible();
    await expect(one.locator('[data-panel-id="log"]')).toBeHidden();
    assert.equal(await page.evaluate(() => first.uiSnapshot.activeTabs.output), "execution");
    assert.equal(await page.evaluate(() => second.uiSnapshot.activeTabs.output), "log");
    await one.locator('[data-panel-toggle="log"]').click(); await one.locator('[data-panel-toggle="log"]').click();
    await expect(one.locator('[data-panel-id="execution"]')).toBeVisible();
    await page.evaluate(() => first.setPanelVisible("header", true));
    await expect(one.locator('[data-panel-id="header"] [data-inspector-field="id"]')).toBeVisible();
    await expect(one.locator('[data-panel-id="header"] [data-inspector-field="metadata"]')).toHaveCount(0);
    await expect(one.locator('[data-panel-id="header"] [data-inspector-reset="id"]')).toHaveCount(0);
    await page.evaluate(() => first.setPanelVisible("metadata", true));
    const metadata = one.locator('[data-panel-id="metadata"]');
    await metadata.getByRole("textbox", { name: "Metadata value __proto__", exact: true }).fill("Edited");
    const edited = await page.evaluate(() => ({ own: Object.hasOwn(first.model.snapshot.document.values.metadata, "__proto__"), value: first.model.snapshot.document.values.metadata.__proto__, opaque: first.model.snapshot.document.values.metadata.opaque, polluted: ({}).future }));
    assert.deepEqual(edited, { own: true, value: "Edited", opaque: { future: true }, polluted: undefined });
    await metadata.getByRole("button", { name: "Add Metadata", exact: true }).click();
    await expect(metadata.getByRole("textbox", { name: "Metadata key key", exact: true })).toBeVisible();
    await one.locator('[data-action="undo"]').click();
    await expect(metadata.getByRole("textbox", { name: "Metadata key key", exact: true })).toHaveCount(0);
    await page.evaluate(() => {
      window.replacementSchema = structuredClone(first.model.snapshot.schema);
      replacementSchema.panels.find(panel => panel.id === "header").fields = ["metadata"];
      first.model.transact("Refresh panel fields", draft => draft.set({ kind: "document" }, ["values", "version"], 2));
      first.refresh(); first.setPanelVisible("header", true);
    });
    await expect(one.locator('[data-panel-id="header"] [data-inspector-field="metadata"]')).toBeVisible();
    await expect(one.locator('[data-panel-id="header"] [data-inspector-field="id"]')).toHaveCount(0);
    const inspector = one.locator('[data-panel-id="properties"]');
    await inspector.getByRole("button", { name: "Add Effects", exact: true }).click();
    await inspector.getByRole("button", { name: "Note block", exact: true }).click();
    await expect(inspector.locator("[data-inspector-block]")).toHaveCount(1);
    await inspector.getByRole("textbox", { name: "Body", exact: true }).fill("Changed block");
    assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.effects[0].values.body), "Changed block");
    await inspector.getByRole("button", { name: "Remove Note block", exact: true }).click();
    assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.effects.length), 0);
    await page.keyboard.press("Control+z");
    assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.effects[0].values.body), "Changed block");
    const toggleOrder = await one.locator("[data-panel-toggle]").evaluateAll(elements => elements.map(element => element.textContent));
    await page.evaluate(() => { first.dockPanel("catalog", "left", "header", "before"); first.refresh(); });
    assert.deepEqual(await one.locator("[data-panel-toggle]").evaluateAll(elements => elements.map(element => element.textContent)), toggleOrder);
    await page.evaluate(() => { first.dispose(); second.dispose(); });
    await expect(page.locator("[data-flowgraph-workbench]")).toHaveCount(0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
}

/** Verifies real navigation and reload without storing authored content or leaking transforms between documents. */
export async function verifyViewportPersistenceBrowser() {
  const server = await serveConsumer(fileURLToPath(new URL("../../", import.meta.url)));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    await page.goto(new URL("package.json", server.url).href);
    const mount = async (id, viewport) => page.evaluate(async ({ origin, id, viewport }) => {
      window.first?.dispose();
      document.body.innerHTML = '<div id="mount" style="width:1000px;height:700px"></div>';
      const { mountWorkbench } = await import(origin + "/dist/workbench.js");
      const schema = { kind: "schema", formatVersion: "1.0", id: "navigation", fields: [], nodes: [], blocks: [], connections: [], panels: [{ id: "canvas", kind: "builtin", role: "graph", title: "Graph" }], operations: [] };
      const source = { kind: "document", formatVersion: "1.0", id, schemaId: "navigation", values: { privateAuthoring: "kept outside UI storage" }, nodes: [], connections: [] };
      window.first = mountWorkbench(document.querySelector("#mount"), { schema, document: source, storage: localStorage, storageKey: "navigation", viewport });
      return { document: first.model.snapshot.document, canUndo: first.model.canUndo, viewport: first.graphSnapshot.viewport };
    }, { origin: new URL(server.url).origin, id, viewport });
    const original = await mount("original", { x: 10, y: -20, scale: 1 });
    const surface = await page.locator("[data-graph-surface]").boundingBox();
    await page.mouse.move(surface.x + 400, surface.y + 300);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(surface.x + 440, surface.y + 275);
    await page.mouse.up({ button: "middle" });
    await page.mouse.wheel(0, -100);
    await expect.poll(() => page.evaluate(() => first.graphSnapshot.viewport.scale)).toBeGreaterThan(1);
    const navigated = await page.evaluate(() => first.graphSnapshot.viewport);
    await page.reload();
    const restored = await mount("original", { x: 0, y: 0, scale: 1 });
    assert.deepEqual(restored.viewport, navigated);
    assert.deepEqual(restored.document, original.document); assert.equal(restored.canUndo, false);
    await page.evaluate(() => { first.model.transact("Rename document", draft => draft.renameDocument("renamed")); first.refresh(); });
    await page.reload();
    const renamed = await mount("renamed");
    assert.deepEqual(renamed.viewport, navigated); assert.equal(renamed.canUndo, false);
    const other = await mount("other");
    assert.deepEqual(other.viewport, { x: 0, y: 0, scale: 1 }); assert.equal(other.canUndo, false);
    const returned = await mount("renamed");
    assert.deepEqual(returned.viewport, navigated);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("flowgraph.viewport.v1:navigation")));
    assert.deepEqual(stored, { documentId: "renamed", viewport: navigated });
    assert.equal(JSON.stringify(stored).includes("privateAuthoring"), false);
    await page.evaluate(() => first.dispose());
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
}

/** Verifies fitted navigation restoration and detached host configuration through the public entry. */
export async function verifyConfiguredViewportPersistenceBrowser() {
  const server = await serveConsumer(fileURLToPath(new URL("../../", import.meta.url)));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(new URL("package.json", server.url).href);
    const origin = new URL(server.url).origin;
    const original = await mountConfiguredGraph(page, origin);
    await page.evaluate(() => {
      inputNavigation.minimumScale = 0.8;
      inputNavigation.maximumScale = 0.9;
      first.setGraphViewport({ x: 10, y: -20, scale: 3.5 });
    });
    assert.equal(await page.evaluate(() => first.graphSnapshot.viewport.scale), 3.5);
    await page.evaluate(() => first.fitGraph());
    await expect.poll(() => page.evaluate(() => first.graphSnapshot.viewport.scale)).toBeLessThan(0.3);
    const fitted = await page.evaluate(() => first.graphSnapshot.viewport);
    await page.reload();
    const restored = await mountConfiguredGraph(page, origin);
    assert.deepEqual(restored.viewport, fitted);
    assert.deepEqual(restored.document, original.document);
    await page.evaluate(() => first.setGraphViewport({ x: 10, y: -20, scale: 100 }));
    assert.equal(await page.evaluate(() => first.graphSnapshot.viewport.scale), 4);
    assert.equal(await page.evaluate(() => first.model.canUndo), false);
    const stored = await page.evaluate(() => localStorage.getItem("flowgraph.viewport.v1:configured"));
    assert.equal(stored.includes("authoredOnly"), false);
    await assertInvalidNavigationMounts(page, origin);
    await assertMalformedViewportPreserved(page, origin);
    await assertHiddenRenamePreservesViewport(page, origin);
    await page.evaluate(() => first.dispose());
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
}

async function mountConfiguredGraph(page, origin) {
  return page.evaluate(async origin => {
    window.first?.dispose();
    document.body.innerHTML = '<div id="configured" style="width:1000px;height:700px"></div>';
    const { mountWorkbench } = await import(origin + "/dist/workbench.js");
    const schema = {
      kind: "schema", formatVersion: "1.0", id: "configured-schema", fields: [], blocks: [], connections: [], operations: [],
      nodes: [{ type: "task", label: "Task", fields: [], rules: { ports: [], blockSlots: [] } }],
      panels: [{ id: "canvas", kind: "builtin", role: "graph", title: "Graph" }],
    };
    const source = {
      kind: "document", formatVersion: "1.0", id: "configured-document", schemaId: schema.id,
      values: { authoredOnly: true }, connections: [],
      nodes: [
        { id: "a", type: "task", position: { x: 100, y: 100 }, values: {}, blocks: {} },
        { id: "b", type: "task", position: { x: 10100, y: 10100 }, values: {}, blocks: {} },
      ],
    };
    window.inputNavigation = {
      minimumScale: 0.3, maximumScale: 4, fitPadding: 40, fitSelectionPadding: 60,
      historyLimit: 2, recentDefinitionLimit: 0,
    };
    window.first = mountWorkbench(document.querySelector("#configured"), {
      schema, document: source, graphNavigation: inputNavigation, storage: localStorage, storageKey: "configured",
    });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { viewport: first.graphSnapshot.viewport, document: first.model.document };
  }, origin);
}

async function assertInvalidNavigationMounts(page, origin) {
  const results = await page.evaluate(async origin => {
    const { mountWorkbench } = await import(origin + "/dist/workbench.js");
    const host = document.createElement("div");
    host.innerHTML = "<span>Keep</span>";
    document.body.append(host);
    const { schema, document: source } = first.model.snapshot;
    const results = [];
    for (const configuration of [
      { graphNavigation: { minimumScale: 0 } },
      { graphNavigation: { minimumScale: 2, maximumScale: 1 } },
      { graphNavigation: { historyLimit: -1 } },
      { preferencePresets: { listVisibleRows: [0] } },
    ]) {
      let rejected = false;
      try {
        mountWorkbench(host, { schema, document: source, ...configuration });
      } catch (error) {
        rejected = error instanceof RangeError;
      }
      results.push({ rejected, preserved: host.innerHTML === "<span>Keep</span>" });
    }
    host.remove();
    return results;
  }, origin);
  assert.ok(results.every(result => result.rejected && result.preserved));
}

async function assertMalformedViewportPreserved(page, origin) {
  const result = await page.evaluate(async origin => {
    const { mountWorkbench } = await import(origin + "/dist/workbench.js");
    const host = document.createElement("div");
    host.style.cssText = "width:1000px;height:700px";
    document.body.append(host);
    const entries = new Map([["flowgraph.viewport.v1:malformed", "{broken"]]);
    const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
    const { schema, document: source } = first.model.snapshot;
    const mounted = mountWorkbench(host, {
      schema, document: source, storage, storageKey: "malformed", graphNavigation: { maximumScale: 0.8 },
    });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const preserved = entries.get("flowgraph.viewport.v1:malformed") === "{broken";
    mounted.setGraphViewport({ x: 0, y: 0, scale: 0.6 });
    const saved = JSON.parse(entries.get("flowgraph.viewport.v1:malformed"));
    mounted.dispose();
    host.remove();
    return { preserved, scale: saved.viewport.scale };
  }, origin);
  assert.deepEqual(result, { preserved: true, scale: 0.6 });
}

async function assertHiddenRenamePreservesViewport(page, origin) {
  const result = await page.evaluate(async origin => {
    const { mountWorkbench } = await import(origin + "/dist/workbench.js");
    const host = document.createElement("div");
    host.style.cssText = "width:1000px;height:700px;display:none";
    document.body.append(host);
    const { schema, document: source } = first.model.snapshot;
    const viewport = { x: 30, y: 20, scale: 0.8 };
    const key = "flowgraph.viewport.v1:hidden-rename";
    const entries = new Map([[key, JSON.stringify({ documentId: source.id, viewport })]]);
    const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
    const mounted = mountWorkbench(host, { schema, document: source, storage, storageKey: "hidden-rename" });
    const initial = mounted.graphSnapshot.viewport;
    mounted.model.transact("Rename hidden graph", draft => draft.renameDocument("hidden-renamed"));
    mounted.refresh();
    const renamed = JSON.parse(entries.get(key));
    host.style.display = "";
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const restored = mounted.graphSnapshot.viewport;
    mounted.dispose();
    host.remove();
    return { initial, renamed, restored };
  }, origin);
  const viewport = { x: 30, y: 20, scale: 0.8 };
  assert.deepEqual(result, {
    initial: viewport,
    renamed: { documentId: "hidden-renamed", viewport },
    restored: viewport,
  });
}
