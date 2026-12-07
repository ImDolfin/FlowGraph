import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const source = fileURLToPath(new URL("../src/", import.meta.url));
const layers = {
  contracts: ["contracts"], bindings: ["bindings", "contracts"], core: ["core", "contracts", "bindings"],
  editing: ["editing", "core", "contracts", "bindings"], ui: ["ui"],
  services: ["services", "contracts", "bindings", "core"],
  fields: ["fields", "services", "ui", "contracts", "bindings", "core"],
  graph: ["graph", "editing", "core", "contracts", "bindings", "ui"],
  inspector: ["inspector", "fields", "services", "ui", "editing", "core", "contracts", "bindings"],
  panels: ["panels", "fields", "services", "ui", "editing", "core", "contracts", "bindings"],
  workbench: ["workbench", "graph", "inspector", "panels", "fields", "services", "ui", "editing", "core", "contracts", "bindings"],
  gallery: ["gallery", "workbench", "graph", "inspector", "panels", "fields", "services", "ui", "editing", "core", "contracts", "bindings"]
};

async function files(directory) {
  return (await Promise.all((await readdir(directory, { withFileTypes: true })).map(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file) : file.endsWith(".ts") ? [file] : [];
  }))).flat();
}

test("source imports respect editor layer boundaries, including type-only and re-export edges", async () => {
  for (const file of await files(source)) {
    const layer = path.relative(source, file).split(path.sep)[0];
    if (!layers[layer]) continue; // Public aggregate/subpath entry points compose layers.
    const text = await readFile(file, "utf8");
    if (layer !== "editing") assert.doesNotMatch(text, /import\s*\{[^}]*rulesFor[^}]*\}\s*from\s*["'][^"']*document-draft\.js/, `${file}: rules belong to core`);
    for (const [, specifier] of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)["']([^"']+)["']/g)) {
      assert.ok(specifier.startsWith("."), `${file}: unexpected external dependency ${specifier}`);
      const target = path.relative(source, path.resolve(path.dirname(file), specifier)).split(path.sep)[0];
      assert.ok(layers[layer].includes(target), `${path.relative(source, file)} cannot import ${specifier}`);

    }
  }
});
