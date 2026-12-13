import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { serveConsumer } from "./http-server.mjs";

const node = (page, id, host = "one") => page.locator(`#${host} [data-graph-node][data-node-id="${id}"]`);
const edge = (page, id, host = "one") => page.locator(`#${host} [data-graph-connection][data-connection-id="${id}"]`);
const port = (page, id, portId, host = "one") => node(page, id, host).locator(`[data-port-id="${portId}"]`);
const action = (page, name) => page.locator(`#one [data-graph-action="${name}"]`).first();
const menu = (page) => page.locator("#one [data-graph-menu]");
const position = async (page, id) =>
  page.evaluate((id) => first.model.snapshot.document.nodes.find((node) => node.id === id).position, id);
const camera = (page) => page.evaluate(() => first.graphSnapshot.viewport);

async function pointInBackground(page) {
  return page.evaluate(() => {
    const surface = first.root.shadowRoot.querySelector("[data-graph-surface]");
    const rect = surface.getBoundingClientRect();
    const shadow = first.root.shadowRoot;
    for (let y = rect.bottom - 24; y > rect.top + 20; y -= 36) {
      for (let x = rect.right - 24; x > rect.left + 20; x -= 36) {
        const target = shadow.elementFromPoint(x, y);
        if (
          target &&
          surface.contains(target) &&
          !target.closest("[data-node-id],[data-block-id],[data-connection-id],button,input,select")
        ) {
          return { x, y };
        }
      }
    }
    throw Error("No graph background point available.");
  });
}

async function drag(page, from, to, options = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down(options);
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up(options);
}

async function center(locator) {
  const box = await locator.boundingBox();
  assert.ok(box, "expected visible graph control");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function wheelCanvas(page, deltaY, count = 1, point) {
  await page.evaluate(
    async ({ deltaY, count, point }) => {
      const surface = first.root.shadowRoot.querySelector("[data-graph-surface]");
      const rect = surface.getBoundingClientRect();
      const clientX = point?.x ?? rect.left + rect.width / 2;
      const clientY = point?.y ?? rect.top + rect.height / 2;
      for (let index = 0; index < count; index++) {
        surface.dispatchEvent(new WheelEvent("wheel", { deltaY, clientX, clientY, cancelable: true }));
      }

      await new Promise((resolve) => requestAnimationFrame(resolve));
    },
    { deltaY, count, point },
  );
}

async function mountNavigationGraph(page, options, positions) {
  await page.evaluate(
    async ({ options, positions }) => {
      const graph = structuredClone(graphDocument);
      if (positions) {
        graph.nodes = positions.map((position, index) => ({
          id: `isolated-${index}`,
          type: "isolated",
          position,
          values: {},
          blocks: {},
        }));
        graph.connections = [];
      }

      first.dispose();
      window.first = mountWorkbench(document.getElementById("one"), { schema: graphSchema, document: graph, ...options });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    },
    { options, positions },
  );
}

// The marker is visual; its underlying wide route target receives the physical click.
async function clickEdgeMarker(page, id, options = {}) {
  const point = await center(edge(page, id).locator(".fg-connection-ring"));
  await page.mouse.click(point.x, point.y, options);
}

async function chooseDefinition(page, type, kind = "node") {
  const choice = menu(page).locator(`[data-definition-kind="${kind}"][data-definition-type="${type}"]`).first();
  await expect(choice).toBeVisible();
  await choice.click();
}

async function alignedEdges(page) {
  return page.evaluate(() => {
    const shadow = first.root.shadowRoot;
    const cards = [...shadow.querySelectorAll("[data-graph-node]")];
    return first.model.snapshot.document.connections.every((connection) => {
      const group = [...shadow.querySelectorAll("[data-graph-connection]")].find(
        (element) => element.dataset.connectionId === connection.id,
      );
      const path = group?.querySelector("[data-edge-path]");
      const source = cards.find((card) => card.dataset.nodeId === connection.source.nodeId);
      const target = cards.find((card) => card.dataset.nodeId === connection.target.nodeId);
      const sourcePort = [...(source?.querySelectorAll("[data-port-id]") ?? [])].find(
        (port) => port.dataset.portId === connection.source.portId,
      );
      const targetPort = [...(target?.querySelectorAll("[data-port-id]") ?? [])].find(
        (port) => port.dataset.portId === connection.target.portId,
      );
      if (!path || !sourcePort || !targetPort) {
        return false;
      }
      const matrix = path.getScreenCTM();
      const start = path.getPointAtLength(0).matrixTransform(matrix);
      const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix);
      const a = sourcePort.getBoundingClientRect(),
        b = targetPort.getBoundingClientRect();
      return (
        Math.hypot(start.x - a.right, start.y - a.y - a.height / 2) < 2 &&
        Math.hypot(end.x - b.left, end.y - b.y - b.height / 2) < 2
      );
    });
  });
}

/** Verifies graph features from the installed artifact, with no application bootstrap or routes. */
export async function verifyGraphBrowser(parent, consumer) {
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
          await page.goto(new URL("graph.html", server.url).href);
          await page.waitForFunction(() => graphReady && first.graphSnapshot !== null);
          await verify(page);
          assert.deepEqual(errors, [], "graph browser errors");
        } finally {
          await context.close();
        }
      });
    }

    for (const width of [600, 1440]) {
      /** Renders inline schema presentation, unknown content and initial port geometry at the selected casepx. */
      await scenario(
        `renders inline schema presentation, unknown content and initial port geometry at ${width}px`,
        async (page) => {
          // Arrange.
          // Act and assert.
          await expect(page.locator("#one [data-graph-node]")).toHaveCount(4);
          await expect(page.locator("#one [data-graph-connection]")).toHaveCount(3);
          await expect(node(page, "a").locator("[data-node-title]")).toHaveText("Review");
          await expect(node(page, "a").locator("[data-node-subtitle]")).toHaveText("Inspect the evidence");
          await expect(node(page, "a").locator("[data-node-badge]").first()).toHaveText("First");
          await expect(node(page, "b").locator("[data-node-badge]").first()).toHaveText("String one");
          await expect(edge(page, "edge-1").locator("[data-connection-caption]")).toContainText("Approved");
          await expect(node(page, "external")).toHaveAttribute("data-unsupported", "true");
          await expect(port(page, "external", "external-out")).toBeDisabled();
          assert.equal(await alignedEdges(page), true);
          assert.equal(await page.evaluate(() => first.model.canUndo), false, "rendering does not author positions/defaults");
          assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), await page.evaluate(() => graphDocument));
        },
        width,
      );
    }

    /** Retains 120 keyed cards and focused ports through twenty selection refreshes. */
    await scenario("retains 120 keyed cards and focused ports through twenty selection refreshes", async (page) => {
      // Arrange.
      // Act.
      const result = await page.evaluate(() => {
        const candidate = structuredClone(first.model.snapshot.document);
        for (let index = 0; index < 116; index++) {
          candidate.nodes.push({
            id: `large-${index}`,
            type: "isolated",
            position: { x: (index % 10) * 260, y: 700 + Math.floor(index / 10) * 170 },
            values: {},
            blocks: {},
          });
        }
        first.model.propose("Large graph", candidate);
        first.refresh();
        const shadow = first.root.shadowRoot;
        const layer = shadow.querySelector(".fg-nodes");
        const cards = [...layer.children];
        const focused = layer.querySelector("[data-port-id]");
        focused.focus();
        const observer = new MutationObserver(() => {});
        observer.observe(layer, { childList: true, subtree: true });
        for (let index = 0; index < 20; index++) {
          first.model.select({ targets: [{ kind: "node", id: candidate.nodes[index].id }] });
          first.refresh();
        }
        const changes = observer.takeRecords();
        observer.disconnect();
        return {
          retained: cards.filter((card) => card.parentElement === layer).length,
          focused: shadow.activeElement === focused,
          removed: changes.reduce((count, change) => count + change.removedNodes.length, 0),
        };
      });
      // Assert.
      assert.deepEqual(result, { retained: 120, focused: true, removed: 0 });
    });

    /** Reconciles accepted dynamic rules, node order, position changes and an empty document. */
    await scenario("reconciles accepted dynamic rules, node order, position changes and an empty document", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => {
        let nextSchema;
        remountFirst({
          policy: {
            evaluate: (proposal) => ({ kind: "accept", document: proposal.proposed, schema: nextSchema ?? proposal.schema }),
          },
        });
        nextSchema = structuredClone(graphSchema);
        nextSchema.instanceRules.nodes.a.ports = [
          { id: "in", label: "Input", direction: "input" },
          { id: "fresh", label: "Fresh route", direction: "output" },
        ];
        const candidate = structuredClone(first.model.snapshot.document);
        candidate.nodes[0].label = "";
        candidate.nodes[0].values["Asset.Name"] = "Changed title";
        candidate.nodes[0].position = { x: 100, y: 240 };
        candidate.nodes = [candidate.nodes[1], candidate.nodes[0], ...candidate.nodes.slice(2)];
        candidate.connections[0].source.portId = "fresh";
        first.model.propose("Replacement", candidate);
        first.refresh();
      });
      // Assert.
      await expect(node(page, "a").locator("[data-node-title]")).toHaveText("Changed title");
      await expect(port(page, "a", "fresh")).toBeVisible();
      await expect(port(page, "a", "alternate")).toHaveCount(0);
      assert.deepEqual(
        await page.locator("#one [data-graph-node]").evaluateAll((cards) => cards.map((card) => card.dataset.nodeId)),
        ["b", "a", "c", "external"],
      );
      assert.equal(await alignedEdges(page), true);
      await page.evaluate(() => {
        first.model.propose("Empty", { ...first.model.snapshot.document, nodes: [], connections: [] });
        first.refresh();
      });
      await expect(page.locator("#one [data-graph-node]")).toHaveCount(0);
      await expect(page.locator("#one [data-graph-connection]")).toHaveCount(0);
      await expect(page.locator("#one [data-graph-surface]")).toContainText("No nodes");
    });

    /** Group dragging previews positions then commits one undoable snapped transaction. */
    await scenario("group dragging previews positions then commits one undoable snapped transaction", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => first.setPreferences({ snapNodesToGrid: true, graphGridSize: 28 }));
      await node(page, "a").locator("[data-node-title]").click();
      await node(page, "b")
        .locator("[data-node-title]")
        .click({ modifiers: ["Control"] });
      // Assert.
      assert.equal(await page.evaluate(() => first.model.snapshot.selection.targets.length), 2);
      const beforeA = await position(page, "a"),
        beforeB = await position(page, "b");
      const from = await center(node(page, "a").locator("[data-node-title]"));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 57, from.y + 33, { steps: 6 });
      assert.deepEqual(await position(page, "a"), beforeA, "pointer preview remains outside document/history");
      await page.mouse.up();
      const afterA = await position(page, "a"),
        afterB = await position(page, "b");
      assert.notDeepEqual(afterA, beforeA);
      assert.equal(afterA.x % 28, 0);
      assert.equal(afterA.y % 28, 0);
      assert.equal(afterB.x - beforeB.x, afterA.x - beforeA.x);
      assert.equal(afterB.y - beforeB.y, afterA.y - beforeA.y);
      await page.keyboard.press("Control+z");
      assert.deepEqual(await position(page, "a"), beforeA);
      assert.deepEqual(await position(page, "b"), beforeB);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Dragging an explicit node does not move the owner of a selected block. */
    await scenario("dragging an explicit node does not move the owner of a selected block", async (page) => {
      // Arrange.
      // Act.
      await page
        .locator('#one [data-graph-block][data-block-id="note-a"]')
        .getByRole("button", { name: "Select block Note", exact: true })
        .click();
      await node(page, "b")
        .locator("[data-node-title]")
        .click({ modifiers: ["Control"] });
      // Assert.
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.selection.targets), [
        { kind: "block", id: "note-a" },
        { kind: "node", id: "b" },
      ]);
      const beforeA = await position(page, "a"),
        beforeB = await position(page, "b");
      const start = await center(node(page, "b").locator("[data-node-title]"));
      await drag(page, start, { x: start.x + 50, y: start.y + 20 });
      assert.deepEqual(await position(page, "a"), beforeA);
      assert.notDeepEqual(await position(page, "b"), beforeB);
      await page.keyboard.press("Control+z");
      assert.deepEqual(await position(page, "b"), beforeB);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Escape cancels node and named-connection previews without authored changes. */
    await scenario("Escape cancels node and named-connection previews without authored changes", async (page) => {
      // Arrange.
      const initial = await page.evaluate(() => first.model.snapshot.document);
      let start = await center(node(page, "a").locator("[data-node-title]"));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 75, start.y + 30, { steps: 5 });
      // Act.
      await page.keyboard.press("Escape");
      await page.mouse.up();
      // Assert.
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), initial);
      start = await center(port(page, "a", "alternate"));
      const destination = await center(port(page, "c", "in"));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(destination.x, destination.y, { steps: 6 });
      await expect(page.locator("#one [data-pending-connection]")).toBeVisible();
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(page.locator("#one [data-pending-connection]")).toBeHidden();
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), initial);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Background marquee selects multiple nodes while pan and cursor-anchored zoom remain UI-only. */
    await scenario(
      "background marquee selects multiple nodes while pan and cursor-anchored zoom remain UI-only",
      async (page) => {
        // Arrange.
        const a = await node(page, "a").boundingBox(),
          b = await node(page, "b").boundingBox();
        await drag(
          page,
          { x: Math.min(a.x, b.x) - 12, y: Math.min(a.y, b.y) - 12 },
          { x: Math.max(a.x + a.width, b.x + b.width) + 12, y: Math.max(a.y + a.height, b.y + b.height) + 12 },
        );
        const selected = await page.evaluate(() =>
          first.model.snapshot.selection.targets.filter((target) => target.kind === "node").map((target) => target.id),
        );
        // Act and assert.
        assert.ok(selected.includes("a") && selected.includes("b"));
        const background = await pointInBackground(page),
          before = await camera(page);
        await page.keyboard.down("Shift");
        await drag(page, background, { x: background.x - 55, y: background.y - 35 });
        await page.keyboard.up("Shift");
        const afterPan = await camera(page);
        assert.notEqual(afterPan.x, before.x);
        assert.deepEqual(
          await page.evaluate(() =>
            first.model.snapshot.selection.targets.filter((target) => target.kind === "node").map((target) => target.id),
          ),
          selected,
        );
        const wheelPoint = await pointInBackground(page);
        const surface = await page.locator("#one [data-graph-surface]").boundingBox();
        const beforeZoom = await camera(page);
        const world = {
          x: (wheelPoint.x - surface.x - beforeZoom.x) / beforeZoom.scale,
          y: (wheelPoint.y - surface.y - beforeZoom.y) / beforeZoom.scale,
        };
        await page.mouse.move(wheelPoint.x, wheelPoint.y);
        await page.mouse.wheel(0, -120);
        await expect.poll(async () => (await camera(page)).scale).toBeGreaterThan(beforeZoom.scale);
        const afterZoom = await camera(page);
        assert.ok(Math.abs((wheelPoint.x - surface.x - afterZoom.x) / afterZoom.scale - world.x) < 1);
        assert.ok(Math.abs((wheelPoint.y - surface.y - afterZoom.y) / afterZoom.scale - world.y) < 1);
        assert.equal(await page.evaluate(() => first.model.canUndo), false);
        assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), await page.evaluate(() => graphDocument));
      },
    );

    /** Named port connections enforce schema permissions and keep existing route identities. */
    await scenario("named port connections enforce schema permissions and keep existing route identities", async (page) => {
      // Arrange.
      const before = await page.evaluate(() => first.model.snapshot.document.connections.length);
      await drag(page, await center(port(page, "a", "alternate")), await center(port(page, "c", "in")));
      assert.equal(await page.evaluate(() => first.model.snapshot.document.connections.length), before + 1);
      const added = await page.evaluate(() => first.model.snapshot.document.connections.at(-1));
      assert.deepEqual(added.source, { nodeId: "a", portId: "alternate" });
      assert.deepEqual(added.target, { nodeId: "c", portId: "in" });
      assert.equal(await page.evaluate(() => first.model.snapshot.document.connections[0].id), "edge-1");
      await drag(page, await center(port(page, "a", "ok")), await center(port(page, "c", "in")));
      assert.equal(
        await page.evaluate(() => first.model.snapshot.document.connections.length),
        before + 1,
        "saturated port cannot silently replace another route",
      );
      await expect(page.locator("#one .fg-graph-status")).toContainText("maximum");
      await expect(port(page, "external", "external-out")).toBeDisabled();
      // Act.
      await page.keyboard.press("Control+z");
      // Assert.
      assert.equal(await page.evaluate(() => first.model.snapshot.document.connections.length), before);
    });

    /** Dropping an output on empty canvas creates a compatible node and route in one history entry. */
    await scenario(
      "dropping an output on empty canvas creates a compatible node and route in one history entry",
      async (page) => {
        // Arrange.
        const initial = await page.evaluate(() => first.model.snapshot.document);
        await drag(page, await center(port(page, "a", "alternate")), await pointInBackground(page));
        await expect(menu(page)).toBeVisible();
        await expect(menu(page).locator('[data-definition-type="isolated"]')).toHaveCount(0);
        await chooseDefinition(page, "station");
        assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes.length), initial.nodes.length + 1);
        assert.equal(
          await page.evaluate(() => first.model.snapshot.document.connections.length),
          initial.connections.length + 1,
        );
        const route = await page.evaluate(() => first.model.snapshot.document.connections.at(-1));
        assert.equal(route.source.portId, "alternate");
        assert.equal(route.target.nodeId, await page.evaluate(() => first.model.snapshot.document.nodes.at(-1).id));
        // Act.
        await page.keyboard.press("Control+z");
        // Assert.
        assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), initial);
        assert.equal(await page.evaluate(() => first.model.canUndo), false);
      },
    );

    /** Stable reconnection preserves authored values and connection-owned blocks. */
    await scenario("stable reconnection preserves authored values and connection-owned blocks", async (page) => {
      // Arrange.
      const initial = await page.evaluate(() => first.model.snapshot.document.connections.find((edge) => edge.id === "edge-2"));
      await clickEdgeMarker(page, "edge-2");
      // Act.
      await action(page, "reconnect").click();
      await drag(page, await center(port(page, "b", "retry")), await center(port(page, "a", "in")));
      const updated = await page.evaluate(() => first.model.snapshot.document.connections.find((edge) => edge.id === "edge-2"));
      // Assert.
      assert.equal(updated.id, initial.id);
      assert.deepEqual(updated.blocks, initial.blocks);
      assert.deepEqual(updated.values, initial.values);
      assert.deepEqual(updated.source, { nodeId: "b", portId: "retry" });
      assert.deepEqual(updated.target, { nodeId: "a", portId: "in" });
      await page.keyboard.press("Control+z");
      assert.deepEqual(
        await page.evaluate(() => first.model.snapshot.document.connections.find((edge) => edge.id === "edge-2")),
        initial,
      );
    });

    for (const retirement of ["Escape", "selection", "refresh"]) {
      /** Retiring reconnection through the selected case restores ordinary connection creation. */
      await scenario(`retiring reconnection through ${retirement} restores ordinary connection creation`, async (page) => {
        // Arrange.
        const initial = await page.evaluate(() => first.model.snapshot.document.connections);
        await clickEdgeMarker(page, "edge-1");
        // Act.
        await action(page, "reconnect").click();
        if (retirement === "Escape") {
          await page.keyboard.press("Escape");
        } else if (retirement === "selection") {
          await node(page, "b").locator("[data-node-title]").click();
        } else {
          await page.evaluate(() => first.refresh());
        }
        await drag(page, await center(port(page, "b", "retry")), await center(port(page, "c", "in")));
        const connections = await page.evaluate(() => first.model.snapshot.document.connections);
        // Assert.
        assert.equal(connections.length, initial.length + 1);
        assert.deepEqual(connections.slice(0, initial.length), initial);
        assert.deepEqual(connections.at(-1).source, { nodeId: "b", portId: "retry" });
        assert.deepEqual(connections.at(-1).target, { nodeId: "c", portId: "in" });
        await page.keyboard.press("Control+z");
        assert.deepEqual(await page.evaluate(() => first.model.snapshot.document.connections), initial);
      });
    }

    /** Connection captions appear on selection between endpoint cards. */
    await scenario("connection captions appear on selection between endpoint cards", async (page) => {
      // Arrange.
      // Act and assert.
      for (const id of ["edge-1", "edge-2"]) {
        await expect(edge(page, id).locator("[data-connection-caption]")).toBeHidden();
        await clickEdgeMarker(page, id);
        await expect(edge(page, id).locator("[data-connection-caption]")).toBeVisible();
        const caption = await edge(page, id).locator("[data-connection-caption]").boundingBox();
        assert.ok(caption && caption.width > 0 && caption.height > 0);
        for (const nodeId of ["a", "b", "c"]) {
          const card = await node(page, nodeId).boundingBox();
          assert.equal(
            caption.x < card.x + card.width &&
              caption.x + caption.width > card.x &&
              caption.y < card.y + card.height &&
              caption.y + caption.height > card.y,
            false,
            `${id} caption overlaps ${nodeId}`,
          );
        }
      }
    });

    /** Node and connection block controls obey slots, preserve authored order and share undo. */
    await scenario("node and connection block controls obey slots, preserve authored order and share undo", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => first.setPanelVisible("properties", true));
      await node(page, "a").locator("[data-node-title]").click();
      const nodeSlot = page.locator('#one [data-inspector-target="node:a"] [data-inspector-slot="notes"]');
      await nodeSlot.locator('[data-inspector-add-block="notes"]').click();
      // Assert.
      await expect(
        nodeSlot.locator(".fg-inspector-block-picker").getByRole("button", { name: "Audit", exact: true }),
      ).toHaveCount(0);
      await nodeSlot.locator(".fg-inspector-block-picker").getByRole("button", { name: "Check", exact: true }).click();
      const created = await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.notes.at(-1).id);
      const row = page.locator(`#one [data-inspector-block="${created}"]`);
      await row.getByRole("button", { name: "Move up Check", exact: true }).click();
      assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.notes[0].id), created);
      await row.getByRole("button", { name: "Remove Check", exact: true }).click();
      assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.notes.length), 1);
      await page.keyboard.press("Control+z");
      assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.notes[0].id), created);
      await clickEdgeMarker(page, "edge-2");
      const edgeSlot = page.locator('#one [data-inspector-target="connection:edge-2"] [data-inspector-slot="effects"]');
      await edgeSlot.locator('[data-inspector-add-block="effects"]').click();
      await expect(
        edgeSlot.locator(".fg-inspector-block-picker").getByRole("button", { name: "Note", exact: true }),
      ).toHaveCount(0);
      await edgeSlot.locator(".fg-inspector-block-picker").getByRole("button", { name: "Audit", exact: true }).click();
      assert.equal(
        await page.evaluate(
          () => first.model.snapshot.document.connections.find((edge) => edge.id === "edge-2").blocks.effects.length,
        ),
        2,
      );
    });

    /** Recent-only context menus filter compatible definitions and survive scoped reload. */
    await scenario("recent-only context menus filter compatible definitions and survive scoped reload", async (page) => {
      // Arrange.
      const background = await pointInBackground(page);
      // Act.
      await page.mouse.click(background.x, background.y, { button: "right" });
      // Assert.
      await expect(menu(page).locator("[data-definition-type]")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await action(page, "add-node").click();
      await chooseDefinition(page, "isolated");
      const fresh = await pointInBackground(page);
      await page.mouse.click(fresh.x, fresh.y, { button: "right" });
      assert.deepEqual(
        await menu(page)
          .locator("[data-definition-type]")
          .evaluateAll((buttons) => buttons.map((button) => button.dataset.definitionType)),
        ["isolated"],
      );
      await page.keyboard.press("Escape");
      await page.evaluate(() => first.setPanelVisible("properties", true));
      await node(page, "a").locator("[data-node-title]").click();
      const slot = page.locator('#one [data-inspector-target="node:a"] [data-inspector-slot="notes"]');
      await slot.locator('[data-inspector-add-block="notes"]').click();
      await slot.locator(".fg-inspector-block-picker").getByRole("button", { name: "Note", exact: true }).click();
      await node(page, "a").locator("[data-node-title]").click({ button: "right" });
      await expect(menu(page).locator('[data-definition-type="note"]')).toHaveCount(1);
      await page.keyboard.press("Escape");
      await clickEdgeMarker(page, "edge-2", { button: "right" });
      await expect(menu(page).locator('[data-definition-type="note"]')).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.reload();
      await page.waitForFunction(() => graphReady);
      const reloaded = await pointInBackground(page);
      await page.mouse.click(reloaded.x, reloaded.y, { button: "right" });
      assert.deepEqual(
        await menu(page)
          .locator("[data-definition-type]")
          .evaluateAll((buttons) => buttons.map((button) => button.dataset.definitionType)),
        ["isolated"],
      );
      const other = await pointInBackgroundForSecond(page);
      await page.mouse.click(other.x, other.y, { button: "right" });
      await expect(page.locator("#two [data-graph-menu] [data-definition-type]")).toHaveCount(0);
    });

    /** Full catalog panel creates through the same model commands and selection-specific permissions. */
    await scenario(
      "full catalog panel creates through the same model commands and selection-specific permissions",
      async (page) => {
        // Arrange.
        // Act.
        await page.evaluate(() => first.setPanelVisible("definitions", true));
        const catalog = page.locator("#one [data-graph-catalog]");
        // Assert.
        await expect(catalog.locator('[data-catalog-kind="node"]')).toHaveCount(3);
        await expect(catalog.locator('[data-catalog-kind="block"]:enabled')).toHaveCount(0);
        await node(page, "a").locator("[data-node-title]").click();
        await expect(catalog.locator('[data-catalog-kind="block"][data-catalog-type="note"]')).toBeEnabled();
        await expect(catalog.locator('[data-catalog-kind="block"][data-catalog-type="audit"]')).toBeDisabled();
        await catalog.locator('[data-catalog-kind="block"][data-catalog-type="note"]').click();
        assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.notes.length), 2);
        await catalog.locator('[data-catalog-kind="node"][data-catalog-type="station"]').click();
        assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes.length), 5);
        await page.keyboard.press("Delete");
        assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes.length), 4);
      },
    );

    /** Copy immediately enables the workbench paste command. */
    await scenario("copy immediately enables the workbench paste command", async (page) => {
      // Arrange.
      const paste = page.locator('#one [data-action="paste"]');
      await expect(paste).toBeDisabled();
      // Act.
      await node(page, "a").locator("[data-node-title]").click();
      await page.locator('#one [data-action="copy"]').click();
      // Assert.
      await expect(paste).toBeEnabled();
      await paste.click();
      assert.equal(await page.evaluate(() => first.model.document.nodes.length), 5);
    });

    /** Clipboard clones a selected subgraph including opaque data and deletion restores atomically. */
    await scenario(
      "clipboard clones a selected subgraph including opaque data and deletion restores atomically",
      async (page) => {
        // Arrange.
        // Act.
        await node(page, "a").locator("[data-node-title]").click();
        await node(page, "b")
          .locator("[data-node-title]")
          .click({ modifiers: ["Control"] });
        const initial = await page.evaluate(() => first.model.snapshot.document);
        await page.keyboard.press("Control+c");
        await page.keyboard.press("Control+v");
        const pasted = await page.evaluate(() => first.model.snapshot.document);
        // Assert.
        assert.equal(pasted.nodes.length, initial.nodes.length + 2);
        assert.equal(pasted.connections.length, initial.connections.length + 1);
        const firstCopy = pasted.nodes.find((node) => !initial.nodes.some((old) => old.id === node.id) && node.values.hidden);
        assert.deepEqual(firstCopy.values.hidden, initial.nodes[0].values.hidden);
        const ids = [...pasted.nodes, ...pasted.connections].flatMap((owner) => [
          owner.id,
          ...Object.values(owner.blocks)
            .flat()
            .map((block) => block.id),
        ]);
        assert.equal(new Set(ids).size, ids.length);
        await page.keyboard.press("Delete");
        assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), initial);
        await page.keyboard.press("Control+z");
        assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), pasted);
        await page.keyboard.press("Control+z");
        assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), initial);
        assert.equal(await page.evaluate(() => second.model.canUndo), false);
      },
    );

    /** Navigation filters visible names and restores selection plus viewport through back and forward. */
    await scenario(
      "navigation filters visible names and restores selection plus viewport through back and forward",
      async (page) => {
        // Arrange.
        const filter = page.locator('#one input[aria-label="Find node"]');
        const picker = page.locator('#one select[aria-label="Graph node"]');
        // Act.
        await filter.fill("review");
        // Assert.
        assert.deepEqual(await picker.locator("option").allTextContents(), ["Review"]);
        await filter.fill("a");
        assert.equal(await picker.locator('option[value="a"]').count(), 0, "node IDs are not implicit search text");
        await filter.fill("");
        await picker.selectOption("a");
        await action(page, "jump").click();
        const firstCamera = await camera(page);
        assert.equal(await page.evaluate(() => first.model.snapshot.selection.primary.id), "a");
        await picker.selectOption("c");
        await action(page, "jump").click();
        assert.equal(await page.evaluate(() => first.model.snapshot.selection.primary.id), "c");
        await action(page, "back").click();
        assert.equal(await page.evaluate(() => first.model.snapshot.selection.primary.id), "a");
        assert.deepEqual(await camera(page), firstCamera);
        await action(page, "forward").click();
        assert.equal(await page.evaluate(() => first.model.snapshot.selection.primary.id), "c");
        assert.equal(await page.evaluate(() => first.model.canUndo), false);
      },
    );

    /** Large graph fits on every edge and remains reachable after wheel zoom. */
    await scenario("large graph fits on every edge and remains reachable after wheel zoom", async (page) => {
      // Arrange.
      await mountNavigationGraph(page, {}, [
        { x: -5000, y: -5000 },
        { x: 5000, y: 5000 },
      ]);
      // Act.
      await page.evaluate(() => first.fitGraph());
      const fitted = await camera(page);
      // Assert.
      assert.ok(fitted.scale < 0.45);
      const gaps = await page.evaluate(() => {
        const shadow = first.root.shadowRoot;
        const { left, top, right, bottom } = shadow.querySelector("[data-graph-surface]").getBoundingClientRect();
        return [...shadow.querySelectorAll("[data-graph-node]")]
          .map((node) => {
            const card = node.getBoundingClientRect();
            return [card.left - left, card.top - top, right - card.right, bottom - card.bottom];
          })
          .flat();
      });
      assert.ok(
        gaps.every((gap) => gap >= 27),
        `fit respects all four padded edges: ${gaps}`,
      );
      assert.ok(
        gaps.some((gap) => gap < 29),
        "fit uses the available space on its limiting axis",
      );
      await wheelCanvas(page, -1, 4);
      assert.ok((await camera(page)).scale > fitted.scale);
      await wheelCanvas(page, 1, 20);
      assert.equal((await camera(page)).scale, fitted.scale);
      await page.evaluate(() => first.setGraphViewport({ x: 31, y: -19, scale: first.graphSnapshot.viewport.scale }));
      assert.deepEqual(await camera(page), { x: 31, y: -19, scale: fitted.scale });
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Custom fit padding applies to the whole graph and selected bounds. */
    await scenario("custom fit padding applies to the whole graph and selected bounds", async (page) => {
      // Arrange.
      const graphNavigation = { fitPadding: 42, fitSelectionPadding: 68 };
      await mountNavigationGraph(page, { graphNavigation }, [
        { x: 0, y: 0 },
        { x: 2000, y: 2000 },
      ]);
      // Act.
      const fitted = await page.evaluate(() => {
        first.fitGraph();
        const whole = first.graphSnapshot.viewport;
        const targets = first.model.document.nodes.map((node) => ({ kind: "node", id: node.id }));
        first.model.select({ targets });
        first.refresh();
        first.fitGraph(true);
        const selection = first.graphSnapshot.viewport;
        const shadow = first.root.shadowRoot;
        const surface = shadow.querySelector("[data-graph-surface]");
        const cards = [...shadow.querySelectorAll("[data-graph-node]")].map((card) => card.getBoundingClientRect());
        const height = Math.max(...cards.map((card) => card.bottom)) - Math.min(...cards.map((card) => card.top));
        const width = Math.max(...cards.map((card) => card.right)) - Math.min(...cards.map((card) => card.left));
        const inset = Math.min(surface.clientWidth - width, surface.clientHeight - height) / 2;
        return { whole, selection, inset };
      });
      // Assert.
      assert.ok(fitted.selection.scale < fitted.whole.scale);
      assert.ok(Math.abs(fitted.inset - graphNavigation.fitSelectionPadding) < 1);
      await wheelCanvas(page, -1, 3);
      await wheelCanvas(page, 1, 20);
      assert.ok(Math.abs((await camera(page)).scale - fitted.selection.scale) < 0.000001);
    });

    /** Fit skips a surface hidden before its resize notification. */
    await scenario("fit skips a surface hidden before its resize notification", async (page) => {
      // Arrange.
      await mountNavigationGraph(page, {}, [
        { x: 0, y: 0 },
        { x: 2000, y: 2000 },
      ]);
      // Act.
      const { before, hidden } = await page.evaluate(() => {
        first.setGraphViewport({ x: 13, y: -7, scale: 0.8 });
        const before = first.graphSnapshot;
        const host = document.getElementById("one");
        host.style.display = "none";
        first.fitGraph();
        const hidden = first.graphSnapshot;
        host.style.display = "";
        return { before, hidden };
      });
      // Assert.
      assert.deepEqual(hidden, before);
    });

    /** Hovered connection captions are included in zoom and fit bounds. */
    await scenario("hovered connection captions are included in zoom and fit bounds", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(async () => {
        const schema = structuredClone(graphSchema);
        const graph = structuredClone(graphDocument);
        graph.nodes = [graph.nodes[0], graph.nodes[2]];
        graph.nodes[0].position = { x: 140, y: 250 };
        graph.nodes[1].position = { x: 490, y: 250 };
        graph.connections = [
          {
            ...graph.connections[0],
            target: { nodeId: "c", portId: "in" },
            position: { x: 370, y: -3500 },
          },
        ];
        schema.connections[0].label = "Route with a long caption revealed when the pointer rests on its marker";
        first.dispose();
        window.first = mountWorkbench(document.getElementById("one"), {
          schema,
          document: graph,
          preferences: { connectionStyle: "orthogonal" },
        });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        first.fitGraph();
      });

      const caption = edge(page, "edge-1").locator("[data-connection-caption]");
      // Assert.
      await expect(caption).toHaveCSS("visibility", "hidden");
      await wheelCanvas(page, 1);
      const unhovered = await camera(page);
      const marker = await center(edge(page, "edge-1").locator(".fg-connection-ring"));
      await page.mouse.move(marker.x, marker.y);
      await expect(caption).toHaveCSS("visibility", "visible");
      await wheelCanvas(page, 1, 1, marker);
      assert.ok((await camera(page)).scale < unhovered.scale, "wheel zoom uses the hovered caption's bounds");
      await page.evaluate(() => first.fitGraph());
      const topPadding = await caption.evaluate((element) => {
        const surface = element.getRootNode().querySelector("[data-graph-surface]");
        return element.getBoundingClientRect().top - surface.getBoundingClientRect().top;
      });
      assert.ok(topPadding >= 27.5, `fit gives the hovered caption its top padding: ${topPadding}px`);

      await page.mouse.move(2, 2);
      const selectedFit = await page.evaluate(() => {
        const target = { kind: "connection", id: "edge-1" };
        first.model.select({ targets: [target], primary: target });
        first.refresh();
        first.fitGraph();
        return first.graphSnapshot.viewport;
      });
      assert.ok(selectedFit.scale < unhovered.scale);
      await page.locator('#one select[aria-label="Graph node"]').selectOption("a");
      await action(page, "jump").click();
      await expect(caption).toHaveCSS("visibility", "hidden");
      await action(page, "back").click();
      assert.deepEqual(await camera(page), selectedFit);
      assert.deepEqual(await page.evaluate(() => first.model.selection.primary), { kind: "connection", id: "edge-1" });
      await expect(caption).toHaveCSS("visibility", "visible");
    });

    /** Custom zoom and navigation history limits apply to installed workbenches. */
    await scenario("custom zoom and navigation history limits apply to installed workbenches", async (page) => {
      // Arrange.
      const graphNavigation = { minimumScale: 0.7, maximumScale: 1.2, historyLimit: 2 };
      await mountNavigationGraph(page, { graphNavigation, viewport: { x: 0, y: 0, scale: 2 } }, [{ x: 100, y: 100 }]);
      assert.equal((await camera(page)).scale, 1.2);
      await wheelCanvas(page, 1, 30);
      assert.equal((await camera(page)).scale, 0.7);
      await wheelCanvas(page, -1, 30);
      assert.equal((await camera(page)).scale, 1.2);
      // Act.
      await page.evaluate(() => {
        for (const x of [10, 20, 30]) {
          first.setGraphViewport({ x, y: 0, scale: 1 });
          first.fitGraph();
        }
      });
      await action(page, "back").click();
      // Assert.
      assert.deepEqual(await camera(page), { x: 30, y: 0, scale: 1 });
      await action(page, "back").click();
      assert.deepEqual(await camera(page), { x: 20, y: 0, scale: 1 });
      await expect(action(page, "back")).toBeDisabled();
      await action(page, "forward").click();
      assert.deepEqual(await camera(page), { x: 30, y: 0, scale: 1 });

      await mountNavigationGraph(page, { graphNavigation: { historyLimit: 0 } }, [{ x: 100, y: 100 }]);
      await page.evaluate(() => first.fitGraph());
      await expect(action(page, "back")).toBeDisabled();
      await expect(action(page, "forward")).toBeDisabled();
    });

    /** Unrepresentable transforms leave the current viewport usable. */
    await scenario("unrepresentable transforms leave the current viewport usable", async (page) => {
      // Arrange.
      await mountNavigationGraph(page, { graphNavigation: { maximumScale: Number.MAX_VALUE } }, [{ x: 100, y: 100 }]);
      const before = await camera(page);
      // Act.
      await page.evaluate(() => first.setGraphViewport({ x: 0, y: 0, scale: Number.MAX_VALUE }));
      // Assert.
      assert.deepEqual(await camera(page), before);
      await page.locator('#one select[aria-label="Graph node"]').selectOption("isolated-0");
      await action(page, "jump").click();
      assert.notDeepEqual(await camera(page), before);
      await page.evaluate(() => first.setGraphViewport({ x: 0, y: 0, scale: 1e10 }));
      assert.equal((await camera(page)).scale, 1e10);

      const invalid = await page.evaluate(() => {
        const host = document.createElement("div");
        host.hidden = true;
        document.body.append(host);
        try {
          mountWorkbench(host, {
            schema: graphSchema,
            document: graphDocument,
            graphNavigation: { minimumScale: 1e-306, maximumScale: 1e-306 },
          });
          return { error: null, children: host.children.length };
        } catch (error) {
          return { error: error.name, children: host.children.length };
        } finally {
          host.remove();
        }
      });
      assert.deepEqual(invalid, { error: "RangeError", children: 0 });
    });

    /** A resize repairs an active viewport that can no longer project the canvas. */
    await scenario("a resize repairs an active viewport that can no longer project the canvas", async (page) => {
      // Arrange.
      await mountNavigationGraph(page, { graphNavigation: { minimumScale: Number.MIN_VALUE } }, [{ x: 0, y: 0 }]);
      const scale = 200 / Number.MAX_VALUE;
      // Act.
      const before = await page.evaluate((scale) => {
        const surface = first.root.shadowRoot.querySelector("[data-graph-surface]");
        surface.style.width = "100px";
        surface.style.height = "100px";
        first.setGraphViewport({ x: 0, y: 0, scale });
        const before = first.graphSnapshot.viewport;
        surface.style.width = "800px";
        return before;
      }, scale);
      // Assert.
      assert.equal(before.scale, scale);
      await expect.poll(() => camera(page)).toEqual({ x: 0, y: 0, scale: 1 });
      const mask = page.locator("#one [data-graph-surface] mask").first();
      await expect(mask).toHaveAttribute("width", "800");
      await expect(mask).toHaveAttribute("height", "100");
    });

    /** An unrepresentable Back transform leaves the history cursor in place. */
    await scenario("an unrepresentable Back transform leaves the history cursor in place", async (page) => {
      // Arrange.
      await mountNavigationGraph(page, { graphNavigation: { minimumScale: Number.MIN_VALUE } }, [{ x: 0, y: 0 }]);
      // Act.
      const state = await page.evaluate(() => {
        const surface = first.root.shadowRoot.querySelector("[data-graph-surface]");
        surface.style.width = "100px";
        surface.style.height = "100px";
        const scale = 200 / Number.MAX_VALUE;
        first.setGraphViewport({ x: 0, y: 0, scale });
        const saved = first.graphSnapshot.viewport;
        first.fitGraph();
        surface.style.width = "600px";
        surface.style.height = "400px";
        return { saved, current: first.graphSnapshot.viewport };
      });
      // Assert.
      assert.equal(state.saved.scale, 200 / Number.MAX_VALUE);
      assert.notDeepEqual(state.current, state.saved);
      await action(page, "back").click();
      assert.deepEqual(await camera(page), state.current);
      await expect(action(page, "back")).toBeEnabled();
      await expect(action(page, "forward")).toBeDisabled();
    });

    /** Custom recent limits trim restored definitions and zero disables retention. */
    await scenario("custom recent limits trim restored definitions and zero disables retention", async (page) => {
      // Arrange.
      const key = "navigation-limit";
      // Act.
      await page.evaluate(
        ({ key }) => {
          const saved = { nodes: ["station", "sink", "isolated"], blocks: [] };
          localStorage.setItem(`flowgraph.graph.v1:${key}`, JSON.stringify(saved));
          window.mountWithRecents = (limit) => {
            first.dispose();
            window.first = mountWorkbench(document.getElementById("one"), {
              schema: graphSchema,
              document: graphDocument,
              graphNavigation: { recentDefinitionLimit: limit },
              storage: localStorage,
              storageKey: key,
            });
          };
          mountWithRecents(2);
        },
        { key },
      );
      const openRecents = async () => {
        const { x, y } = await pointInBackground(page);
        await page.mouse.click(x, y, { button: "right" });
        return menu(page)
          .locator('[data-definition-kind="node"]')
          .evaluateAll((buttons) => buttons.map((button) => button.dataset.definitionType));
      };
      // Assert.
      assert.deepEqual(await openRecents(), ["station", "sink"]);
      await page.keyboard.press("Escape");
      await action(page, "add-node").click();
      await chooseDefinition(page, "isolated");
      assert.deepEqual(await openRecents(), ["isolated", "station"]);

      await page.evaluate(() => mountWithRecents(0));
      assert.deepEqual(await openRecents(), []);
      await page.keyboard.press("Escape");
      await action(page, "add-node").click();
      await chooseDefinition(page, "sink");
      assert.deepEqual(await openRecents(), []);
    });

    /** Detached targeted annotations and diagnostics style identities without entering history. */
    await scenario("detached targeted annotations and diagnostics style identities without entering history", async (page) => {
      // Arrange.
      const initial = await page.evaluate(() => first.model.snapshot.document);
      await page.evaluate(() => {
        const annotations = [
          { target: { kind: "node", id: "a" }, tone: "success", label: "Reviewed" },
          { target: { kind: "connection", id: "edge-1" }, tone: "info", label: "Current route" },
          { target: { kind: "document" }, tone: "info", label: "Snapshot feedback" },
        ];
        first.setAnnotations(annotations);
        annotations[0].label = "MUTATED";
        first.setDiagnostics([
          { target: { kind: "block", id: "note-a" }, severity: "warning", code: "note", message: "Check note" },
        ]);
      });
      // Act and assert.
      await expect(node(page, "a")).toHaveAttribute("data-tone", "success");
      await expect(node(page, "a")).toContainText("Reviewed");
      await expect(edge(page, "edge-1")).toHaveAttribute("data-tone", "info");
      await expect(page.locator('#one [data-graph-block][data-block-id="note-a"]')).toHaveAttribute("data-tone", "warning");
      await expect(page.locator("#one [data-graph-surface]")).toContainText("Snapshot feedback");
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), initial);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      await page.evaluate(() => {
        first.setAnnotations([]);
        first.setDiagnostics([]);
      });
      await expect(node(page, "a")).toHaveAttribute("data-tone", "neutral");
      await expect(page.locator('#one [data-graph-block][data-block-id="note-a"]')).toHaveAttribute("data-tone", "neutral");
    });

    /** Arrow keys move a selected link nodule while keeping endpoint nodes unchanged. */
    await scenario("arrow keys move a selected link nodule while keeping endpoint nodes unchanged", async (page) => {
      // Arrange.
      const before = await page.evaluate(() => first.model.snapshot.document);
      await clickEdgeMarker(page, "edge-1");
      const marker = await edge(page, "edge-1")
        .locator(".fg-connection-ring")
        .evaluate((ring) => ({
          x: Number(ring.getAttribute("cx")),
          y: Number(ring.getAttribute("cy")),
        }));
      // Act.
      await page.keyboard.press("ArrowRight");
      const expected = structuredClone(before);
      expected.connections.find((connection) => connection.id === "edge-1").position = { x: marker.x + 8, y: marker.y };
      // Assert.
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), expected);
      assert.equal(await page.evaluate(() => first.model.canUndo), true);
      await page.evaluate(() => first.model.undo());
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), before);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Compact block lists retain all authored rows and allow native scrolling without zoom. */
    await scenario("compact block lists retain all authored rows and allow native scrolling without zoom", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const documentValue = structuredClone(graphDocument);
        documentValue.nodes[0].blocks.notes = Array.from({ length: 5 }, (_, index) => ({
          id: `many-${index}`,
          type: "note",
          values: { applicationPhase: 10 - index },
        }));
        remountFirst({ documentValue });
      });
      const list = node(page, "a").locator(".fg-block-slots");
      // Act and assert.
      await expect(node(page, "a").locator(".fg-node-block-overflow")).toHaveText("+3 more");
      await expect(node(page, "a").locator(".fg-node-block-overflow")).toBeVisible();
      assert.equal(await node(page, "a").locator("[data-graph-block]").count(), 5);
      assert.equal(await list.evaluate((element) => element.scrollHeight > element.clientHeight), true);
      const before = await camera(page);
      await list.hover();
      await page.mouse.wheel(0, 120);
      await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      assert.deepEqual(await camera(page), before);
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.document.nodes[0].blocks.notes.map((block) => block.id)), [
        "many-0",
        "many-1",
        "many-2",
        "many-3",
        "many-4",
      ]);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
    });

    /** Policy rejects edits without publishing routes, selections or stale interaction state. */
    await scenario("policy rejects edits without publishing routes, selections or stale interaction state", async (page) => {
      // Arrange.
      await page.evaluate(() =>
        remountFirst({
          policy: {
            evaluate: () => ({
              kind: "reject",
              diagnostics: [{ severity: "error", code: "blocked", message: "Creation blocked" }],
            }),
          },
        }),
      );
      const initial = await page.evaluate(() => first.model.snapshot.document);
      // Act.
      await action(page, "add-node").click();
      await chooseDefinition(page, "station");
      // Assert.
      assert.deepEqual(await page.evaluate(() => first.model.snapshot.document), initial);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      await expect(page.locator("#one .fg-graph-status")).toContainText("Creation blocked");
      assert.equal(
        await page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("flowgraph.graph.v1:"))),
        false,
        "rejected creations do not become recent",
      );
    });

    /** Null positions use display-only placement and a first drag remains undoable to null. */
    await scenario("null positions use display-only placement and a first drag remains undoable to null", async (page) => {
      // Arrange.
      await page.evaluate(() => {
        const documentValue = structuredClone(graphDocument);
        documentValue.nodes[0].position = null;
        remountFirst({ documentValue });
      });
      assert.equal(await position(page, "a"), null);
      assert.equal(await page.evaluate(() => first.model.canUndo), false);
      assert.equal(await alignedEdges(page), true);
      const start = await center(node(page, "a").locator("[data-node-title]"));
      await drag(page, start, { x: start.x + 40, y: start.y + 20 });
      assert.notEqual(await position(page, "a"), null);
      // Act.
      await page.keyboard.press("Control+z");
      // Assert.
      assert.equal(await position(page, "a"), null);
    });

    /** Arbitrary exact identities and an empty named port remain functional without selector or prototype collisions. */
    await scenario(
      "arbitrary exact identities and an empty named port remain functional without selector or prototype collisions",
      async (page) => {
        // Arrange.
        await page.evaluate(() => {
          const schemaValue = structuredClone(graphSchema),
            documentValue = structuredClone(graphDocument);
          documentValue.nodes[0].id = "__proto__";
          documentValue.nodes[0].blocks.notes[0].id = 'block"]';
          const rules = schemaValue.instanceRules.nodes.a;
          rules.ports.find((port) => port.id === "alternate").id = "";
          schemaValue.instanceRules.nodes = Object.fromEntries([["__proto__", rules]]);
          for (const edge of documentValue.connections) {
            for (const endpoint of [edge.source, edge.target]) {
              if (endpoint.nodeId === "a") {
                endpoint.nodeId = "__proto__";
              }
            }
          }
          remountFirst({ schemaValue, documentValue });
          first.setAnnotations([{ target: { kind: "node", id: "__proto__" }, tone: "warning", label: "Exact identity" }]);
        });
        const named = page.locator('#one [data-graph-node][data-node-id="__proto__"]');
        await expect(named).toHaveAttribute("data-tone", "warning");
        // Act.
        await named.locator("[data-node-title]").click();
        // Assert.
        assert.equal(await page.evaluate(() => first.model.snapshot.selection.primary.id), "__proto__");
        await drag(page, await center(named.locator('[data-port-id=""]')), await center(port(page, "c", "in")));
        const added = await page.evaluate(() => first.model.snapshot.document.connections.at(-1));
        assert.deepEqual(added.source, { nodeId: "__proto__", portId: "" });
        assert.equal(await page.evaluate(() => Object.prototype.retained), undefined);
        await expect(
          page
            .locator("#one [data-graph-block]")
            .filter({ has: page.getByRole("button", { name: "Select block Note", exact: true }) })
            .first(),
        ).toBeVisible();
      },
    );

    /** Refresh retires drag previews and detached stale menu actions. */
    await scenario("refresh retires drag previews and detached stale menu actions", async (page) => {
      // Arrange.
      const original = await position(page, "a");
      const start = await center(node(page, "a").locator("[data-node-title]"));
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 50, start.y + 25, { steps: 5 });
      // Act.
      await page.evaluate(() => {
        first.model.transact("External", (draft) => draft.set({ kind: "document" }, ["values", "external"], true));
        first.refresh();
      });
      await page.mouse.up();
      // Assert.
      assert.deepEqual(await position(page, "a"), original);
      assert.equal(await page.evaluate(() => first.model.snapshot.document.values.external), true);
      await action(page, "add-node").click();
      await page.evaluate(() => {
        const button = first.root.shadowRoot.querySelector('[data-graph-menu] [data-definition-type="station"]');
        first.refresh();
        button.click();
      });
      assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes.length), 4);
      await expect(menu(page)).toBeHidden();
    });

    /** Fit all includes a schema-allowed self-loop and visible connection-owned component cards. */
    await scenario("Fit all includes a schema-allowed self-loop and visible connection-owned component cards", async (page) => {
      // Arrange.
      // Act.
      await page.evaluate(() => {
        const schemaValue = structuredClone(graphSchema),
          documentValue = structuredClone(graphDocument);
        schemaValue.instanceRules.nodes.a.allowSelfConnections = true;
        documentValue.nodes = [documentValue.nodes[0]];
        documentValue.connections = [
          {
            id: "self",
            type: "link",
            source: { nodeId: "a", portId: "alternate" },
            target: { nodeId: "a", portId: "in" },
            values: {},
            blocks: { effects: [{ id: "loop-block", type: "audit", values: {} }] },
          },
        ];
        remountFirst({ schemaValue, documentValue });
        first.model.select({ targets: [{ kind: "connection", id: "self" }], primary: { kind: "connection", id: "self" } });
        first.refresh();
        first.fitGraph();
      });
      // Assert.
      assert.equal(await alignedEdges(page), true);
      const result = await page.evaluate(() => {
        const shadow = first.root.shadowRoot,
          surface = shadow.querySelector("[data-graph-surface]").getBoundingClientRect();
        const group = [...shadow.querySelectorAll("[data-graph-connection]")].find(
          (element) => element.dataset.connectionId === "self",
        );
        const bounds = [
          group.querySelector("[data-edge-path]"),
          group.querySelector("[data-connection-caption]"),
          group.querySelector("[data-graph-block]"),
        ].map((element) => element.getBoundingClientRect());
        return bounds.every(
          (rect) =>
            rect.width > 0 &&
            rect.height > 0 &&
            rect.left >= surface.left - 2 &&
            rect.right <= surface.right + 2 &&
            rect.top >= surface.top - 2 &&
            rect.bottom <= surface.bottom + 2,
        );
      });
      assert.equal(result, true);
    });

    /** Typed inputs keep native shortcuts and disposing a pointer gesture leaves the other graph active. */
    await scenario(
      "typed inputs keep native shortcuts and disposing a pointer gesture leaves the other graph active",
      async (page) => {
        // Arrange.
        const filter = page.locator('#one input[aria-label="Find node"]');
        // Act.
        await filter.fill("Review");
        await page.keyboard.press("Control+a");
        await page.keyboard.press("Delete");
        // Assert.
        await expect(filter).toHaveValue("");
        assert.equal(await page.evaluate(() => first.model.snapshot.document.nodes.length), 4);
        const start = await center(node(page, "a").locator("[data-node-title]"));
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + 50, start.y + 25, { steps: 5 });
        await page.evaluate(() => first.dispose());
        await page.mouse.up();
        await node(page, "b", "two").locator("[data-node-title]").click();
        await page.keyboard.press("ArrowRight");
        assert.equal(
          await page.evaluate(() => second.model.snapshot.document.nodes.find((node) => node.id === "b").position.x),
          388,
        );
        assert.equal(await page.evaluate(() => first.root.isConnected), false);
      },
    );
  } finally {
    await browser.close();
    await server.close();
  }
}

async function pointInBackgroundForSecond(page) {
  const surface = page.locator("#two [data-graph-surface]");
  await surface.scrollIntoViewIfNeeded();
  return page.evaluate(() => {
    const surface = second.root.shadowRoot.querySelector("[data-graph-surface]");
    const rect = surface.getBoundingClientRect();
    for (let y = rect.bottom - 24; y > rect.top + 10; y -= 36) {
      for (let x = rect.right - 24; x > rect.left + 10; x -= 36) {
        const target = second.root.shadowRoot.elementFromPoint(x, y);
        if (target && surface.contains(target) && !target.closest("[data-node-id],[data-block-id],[data-connection-id]")) {
          return { x, y };
        }
      }
    }
    throw Error("No second graph background point.");
  });
}
