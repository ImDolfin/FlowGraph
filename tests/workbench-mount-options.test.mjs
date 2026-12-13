import assert from "node:assert/strict";
import test from "node:test";
import { createWorkbenchEditor, prepareWorkbenchOptions } from "../dist/workbench/workbench-mount.js";
import { editingFixture } from "./helpers/regression-fixtures.mjs";

test("mount preparation preserves structural options implemented by prototype getters", (t) => {
  const provider = { invoke: async (call) => call.request };
  const preferences = { graphGridSize: 20, listVisibleRows: 6 };
  const storage = { getItem: () => null, setItem: () => {} };

  class HostOptions {
    #fixture = editingFixture();

    get schema() {
      return this.#fixture.schema;
    }

    get document() {
      return this.#fixture.document;
    }

    get operations() {
      return provider;
    }

    get preferences() {
      return preferences;
    }

    get storage() {
      return storage;
    }

    get storageKey() {
      return "structural-options";
    }
  }

  const source = new HostOptions();
  const prepared = prepareWorkbenchOptions(source);
  const editor = createWorkbenchEditor(prepared);
  t.after(() => editor.dispose());
  assert.deepEqual(editor.model.document, source.document);
  assert.deepEqual(editor.model.schema, source.schema);
  assert.equal(prepared.operations, provider);
  assert.equal(prepared.preferences, preferences);
  assert.equal(prepared.storage, storage);
  assert.equal(prepared.storageKey, source.storageKey);
});
