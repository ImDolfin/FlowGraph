import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./http-server.mjs";
import { editingFixture } from "./regression-fixtures.mjs";

/** Returns a small authored graph with an obstructing card and named endpoint ports. */
export function routingFixture() {
  const { schema, document } = editingFixture();
  schema.panels = [{ id: "canvas", kind: "builtin", role: "graph", title: "Graph" }];
  schema.nodes[0].fields = [];
  document.nodes = [
    { id: "a", type: "station", label: "Source", position: { x: 120, y: 180 }, values: {}, blocks: {} },
    { id: "b", type: "station", label: "Destination", position: { x: 780, y: 180 }, values: {}, blocks: {} },
    { id: "blocker", type: "station", label: "Obstacle", position: { x: 450, y: 165 }, values: {}, blocks: {} },
  ];
  document.connections = [
    {
      id: "edge",
      type: "link",
      source: { nodeId: "a", portId: "out" },
      target: { nodeId: "b", portId: "in" },
      values: {},
      blocks: {},
    },
  ];
  return { schema, document };
}

/**
 * Mounts the supported browser entry in an isolated page and checks browser errors during cleanup.
 * @param {import("node:test").TestContext} t The owning test lifetime.
 * @param {object} fixture Detached schema and document inputs.
 * @param {object} options Serializable public workbench options.
 * @returns {Promise<import("@playwright/test").Page>} The mounted consumer page.
 */
export async function workbenchPage(t, fixture, options = {}) {
  const server = await serveConsumer(fileURLToPath(new URL("../../", import.meta.url)));
  const browser = await chromium.launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    await server.close();
    assert.deepEqual(errors, [], "the mounted consumer must not report browser errors");
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(new URL("package.json", server.url).href);
  await page.setContent('<style>body{margin:0}#editor{width:1360px;height:900px}</style><div id="editor"></div>');
  await page.evaluate(
    async ({ fixture, options, origin }) => {
      const { mountWorkbench } = await import(origin + "/dist/workbench.js");
      window.mountConsumer = (documentValue) => {
        window.workspace?.dispose();
        window.workspace = mountWorkbench(document.getElementById("editor"), {
          ...fixture,
          document: documentValue ?? fixture.document,
          preferences: { reduceMotion: true, ...options.preferences },
          ...options,
        });
      };
      window.mountConsumer();
    },
    { fixture, options, origin: new URL(server.url).origin },
  );
  await expect(page.locator("[data-graph-surface]")).toBeVisible();
  return page;
}

/** Returns the center of a visible browser control in client coordinates. */
export async function center(locator) {
  const bounds = await locator.boundingBox();
  assert.ok(bounds, "the control must have a visible hit target");
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

/** Measures painted routing against actual card bodies and port attachment targets. */
export async function routeMetrics(page, preview = false) {
  return page.evaluate((preview) => {
    const root = window.workspace.root.shadowRoot;
    const path = root.querySelector(preview ? "[data-pending-connection]" : '[data-connection-id="edge"] [data-edge-path]');
    const source = root.querySelector('[data-node-id="a"] [data-port-id="out"]').getBoundingClientRect();
    const target = root.querySelector('[data-node-id="b"] [data-port-id="in"]').getBoundingClientRect();
    const blocker = root.querySelector('[data-node-id="blocker"]').getBoundingClientRect();
    const matrix = path.getScreenCTM();
    const point = (distance) => path.getPointAtLength(distance).matrixTransform(matrix);
    const length = path.getTotalLength();
    const start = point(0);
    const end = point(length);
    let clear = true;
    for (let distance = 0; distance <= length; distance += 2) {
      const sample = point(distance);
      if (
        sample.x > blocker.left + 1 &&
        sample.x < blocker.right - 1 &&
        sample.y > blocker.top + 1 &&
        sample.y < blocker.bottom - 1
      ) {
        clear = false;
      }
    }
    return {
      clear,
      attached:
        Math.hypot(start.x - source.right, start.y - source.y - source.height / 2) < 2 &&
        (preview || Math.hypot(end.x - target.left, end.y - target.y - target.height / 2) < 2),
    };
  }, preview);
}

/** Measures the painted path's closest distance to its visible steering guide. */
export async function guideDistance(page) {
  return page.evaluate(() => {
    const root = window.workspace.root.shadowRoot;
    const path = root.querySelector('[data-connection-id="edge"] [data-edge-path]');
    const marker = root.querySelector('[data-connection-id="edge"] .fg-connection-ring').getBoundingClientRect();
    const center = { x: marker.x + marker.width / 2, y: marker.y + marker.height / 2 };
    const transform = path.getScreenCTM();
    let distance = Infinity;
    for (let length = 0; length <= path.getTotalLength(); length += 1) {
      const sample = path.getPointAtLength(length).matrixTransform(transform);
      distance = Math.min(distance, Math.hypot(sample.x - center.x, sample.y - center.y));
    }
    return distance;
  });
}
