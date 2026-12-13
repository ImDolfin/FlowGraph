import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { routingFixture, workbenchPage } from "./helpers/workbench-page.mjs";

/** Protects browser metadata extensions as view behavior while preserving their authored declarations. */
test("custom metadata layout stays local to its workbench and preserves schema conditions", async (t) => {
  // Arrange: two consumers share metadata but only one registers its host meanings.
  const page = await workbenchPage(t, routingFixture());
  await page.evaluate(async () => {
    const { mountWorkbench, createMetadataHintRegistry } = await import("/dist/workbench.js");
    const field = (id, metadata, extra = {}) => ({
      id,
      label: id,
      binding: ["values", id],
      control: "text",
      value: { type: "string" },
      metadata,
      ...extra,
    });
    const schema = structuredClone(window.workspace.model.schema);
    schema.panels = [{ id: "properties", kind: "builtin", role: "inspector", title: "Properties" }];
    schema.fields = [
      field("Hinted", [{ name: "HostSection", values: { section: "Details" } }]),
      field("Blocked", [{ name: "HostAvailable", values: { allowed: false } }]),
      field("Explicit", [{ name: "HostAvailable", values: { allowed: false } }], {
        enabledWhen: { kind: "all", conditions: [] },
      }),
    ];
    const registry = createMetadataHintRegistry([
      {
        name: "HostSection",
        scopes: ["layout"],
        layout: (entry) => [{ name: "FoldoutGroup", values: { groupId: entry.values.section, expanded: false } }],
      },
      { name: "HostAvailable", scopes: ["field"], enabled: (entry) => entry.values.allowed === true },
    ]);
    window.hintConsumers = [];
    for (const id of ["custom-hints", "ordinary-hints"]) {
      const host = document.createElement("div");
      host.id = id;
      host.style.cssText = "height:400px;width:650px;display:inline-block";
      document.body.prepend(host);
      window.hintConsumers.push(
        mountWorkbench(host, {
          schema,
          document: window.workspace.model.document,
          metadataHints: id === "custom-hints" ? registry : createMetadataHintRegistry(),
        }),
      );
    }
    window.authoredHints = structuredClone(schema.fields.map((field) => field.metadata));
  });

  // Act: open the host-defined foldout.
  const custom = page.locator("#custom-hints");
  await expect(custom.getByRole("textbox", { name: "Hinted", exact: true })).toBeHidden();
  await custom.getByText("Details", { exact: true }).click();

  // Assert: only the registered consumer groups or blocks fields; explicit conditions still take precedence.
  await expect(custom.getByRole("textbox", { name: "Hinted", exact: true })).toBeVisible();
  await expect(custom.getByRole("textbox", { name: "Blocked", exact: true })).toBeDisabled();
  await expect(custom.getByRole("textbox", { name: "Explicit", exact: true })).toBeEnabled();
  await expect(page.locator("#ordinary-hints").getByRole("textbox", { name: "Hinted", exact: true })).toBeVisible();
  await expect(page.locator("#ordinary-hints").getByRole("textbox", { name: "Blocked", exact: true })).toBeEnabled();
  const untouched = await page.evaluate(() => {
    const actual = window.hintConsumers.map((instance) => instance.model.schema.fields.map((field) => field.metadata));
    const expected = window.authoredHints;
    for (const instance of window.hintConsumers) {
      instance.dispose();
    }
    return actual.every((value) => JSON.stringify(value) === JSON.stringify(expected));
  });
  assert.equal(untouched, true);
});

/** Protects structural options objects whose supported properties live on their prototype. */
test("prototype getters supply live schema, document, preferences and operation providers", async (t) => {
  // Arrange: an options class exposes the same public contract as an object literal.
  const page = await workbenchPage(t, routingFixture());
  const result = await page.evaluate(async () => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    const schema = structuredClone(window.workspace.model.schema);
    schema.operations = [{ id: "host", effect: "read", request: { type: "any" }, response: { type: "any" } }];
    schema.panels = [
      {
        id: "host",
        kind: "custom",
        title: "Host",
        fields: [],
        lists: [],
        actions: [],
        reads: [
          {
            id: "read",
            operation: { operationId: "host", request: { source: "literal", value: null } },
            refresh: ["open"],
          },
        ],
      },
    ];
    const documentValue = window.workspace.model.document;
    class HostOptions {
      get schema() {
        return schema;
      }
      get document() {
        return documentValue;
      }
      get preferences() {
        return { graphGridSize: 20 };
      }
      get operations() {
        return { invoke: async () => ({ text: "Host response" }) };
      }
    }
    const host = document.createElement("div");
    host.style.cssText = "height:400px;width:650px";
    document.body.prepend(host);

    // Act: mount with prototype-backed options and allow its read to complete.
    const mounted = mountWorkbench(host, new HostOptions());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const actual = {
      document: mounted.model.document,
      grid: mounted.uiSnapshot.preferences.graphGridSize,
      response: mounted.panelSnapshot("host").state.results.read,
    };
    mounted.dispose();
    host.remove();
    return { actual, expectedDocument: documentValue };
  });

  // Assert: the provider executes and structural fields reach the mounted consumer.
  assert.deepEqual(result.actual.document, result.expectedDocument);
  assert.equal(result.actual.grid, 20);
  assert.deepEqual(result.actual.response, { text: "Host response" });
});

/** Protects sibling cleanup when an application-owned renderer fails during disposal. */
test("one failing host renderer does not prevent sibling cleanup or root removal", async (t) => {
  // Arrange: the first owned view throws during cleanup; the second records its cleanup.
  const page = await workbenchPage(t, routingFixture());
  const result = await page.evaluate(async () => {
    const { mountWorkbench } = await import("/dist/workbench.js");
    const schema = structuredClone(window.workspace.model.schema);
    schema.panels = ["first", "second"].map((id) => ({ id, kind: "builtin", role: "console", title: id }));
    const disposed = [];
    const host = document.createElement("div");
    host.style.height = "400px";
    document.body.prepend(host);
    const mounted = mountWorkbench(host, {
      schema,
      document: window.workspace.model.document,
      panelRenderers: [
        {
          key: "host",
          matches: () => true,
          create(_body, definition) {
            return {
              update() {},
              layout() {},
              setVisible() {},
              dispose() {
                disposed.push(definition.id);
                if (definition.id === "first") {
                  throw new Error("Host cleanup failed");
                }
              },
            };
          },
        },
      ],
    });

    // Act: dispose twice to check that cleanup remains isolated and idempotent.
    mounted.dispose();
    mounted.dispose();
    const removed = !mounted.root.isConnected;
    host.remove();
    return { disposed, removed };
  });

  // Assert: each sibling retires once and the workbench removes its owned root.
  assert.deepEqual(result.disposed.sort(), ["first", "second"]);
  assert.equal(result.removed, true);
});
