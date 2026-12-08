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

test("source files stay within the 400-line limit", async () => {
  for (const file of await files(source)) {
    const text = await readFile(file, "utf8");
    const lines = text.split(/\r?\n/).length - Number(text.endsWith("\n"));
    assert.ok(lines <= 400, `${path.relative(source, file)} has ${lines} lines`);
  }
});

test("compiled implementation dependencies remain acyclic", async () => {
  const distribution = fileURLToPath(new URL("../dist/", import.meta.url));
  // Emitted imports identify runtime dependencies after TypeScript erases type-only references.
  const modules = new Set((await files(source)).map(file =>
    path.resolve(distribution, path.relative(source, file).replace(/\.ts$/, ".js"))));
  const edges = new Map();
  for (const file of modules) {
    const text = await readFile(file, "utf8");
    const dependencies = [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)["']([^"']+)["']/g)]
      .map(([, specifier]) => path.resolve(path.dirname(file), specifier))
      .filter(target => modules.has(target));
    edges.set(file, dependencies);
  }

  const complete = new Set();
  const visiting = new Set();
  const trail = [];
  const visit = file => {
    assert.ok(!visiting.has(file), `Dependency cycle: ${[...trail, file]
      .map(entry => path.relative(distribution, entry)).join(" -> ")}`);
    if (complete.has(file)) {
      return;
    }

    visiting.add(file);
    trail.push(file);
    for (const dependency of edges.get(file)) {
      visit(dependency);
    }
    trail.pop();
    visiting.delete(file);
    complete.add(file);
  };

  for (const file of modules) {
    visit(file);
  }
});
