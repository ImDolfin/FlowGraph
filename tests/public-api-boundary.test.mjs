import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { API } from "typescript/unstable/sync";

const root = fileURLToPath(new URL("../", import.meta.url));

async function modules(directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await modules(file)));
    } else if (/\.(?:mjs|ts|html)$/.test(file)) {
      found.push(file);
    }
  }
  return found;
}

async function inputs(scratch) {
  const entries = [];
  for (const file of await modules(path.join(root, "tests"))) {
    if (!file.endsWith(".html")) {
      entries.push({ original: file, parsed: file });
      continue;
    }
    const html = await readFile(file, "utf8");
    for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (!/type=["']module["']/.test(attributes)) {
        continue;
      }
      const parsed = path.join(scratch, `browser-${entries.length}.mjs`);
      await writeFile(parsed, body);
      entries.push({ original: file, parsed });
    }
  }
  return entries;
}

function resolveImport(specifier, original, packageName) {
  if (specifier === packageName || specifier.startsWith(packageName + "/")) {
    try {
      return fileURLToPath(import.meta.resolve(specifier));
    } catch (error) {
      if (error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED") {
        return undefined;
      }
      throw error;
    }
  }
  if (specifier.startsWith("/dist/")) {
    return path.join(root, specifier.slice(1));
  }
  if (specifier.startsWith(".")) {
    return path.resolve(path.dirname(original), specifier);
  }
  return undefined;
}

/** Protects the suite's consumer boundary by resolving real test imports to the package's declared runtime entries. */
test("functional tests import library code through supported package entries", async (t) => {
  // Arrange: collect the real test modules and declared package entries.
  const temporaryRoot = await realpath(tmpdir());
  const scratch = await mkdtemp(path.join(temporaryRoot, "flowgraph-test-imports-"));
  t.after(async () => {
    assert.equal(path.dirname(await realpath(scratch)), temporaryRoot);
    await rm(scratch, { recursive: true, force: true });
  });
  const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  const publicEntries = new Set(
    await Promise.all(Object.values(manifest.exports).map((entry) => realpath(path.join(root, entry.import)))),
  );
  const ownedRoots = await Promise.all(["src", "dist"].map((directory) => realpath(path.join(root, directory))));
  const entries = await inputs(scratch);
  const compiler = new API({ cwd: root });
  const snapshot = compiler.updateSnapshot({ openFiles: entries.map(({ parsed }) => parsed.replaceAll("\\", "/")) });
  const violations = [];
  // Act: resolve each literal dependency to its actual owner.
  try {
    for (const { original, parsed } of entries) {
      const file = parsed.replaceAll("\\", "/");
      const project = snapshot.getDefaultProjectForFile(file);
      const syntax = project.program.getSourceFile(file);
      assert.ok(syntax, `Cannot inspect test module: ${original}`);
      for (const dependency of syntax.imports) {
        const resolved = resolveImport(dependency.text, original, manifest.name);
        if (!resolved) {
          continue;
        }
        const target = await realpath(resolved).catch((error) => {
          if (error.code === "ENOENT") {
            return undefined;
          }
          throw error;
        });
        if (!target) {
          continue;
        }
        const owned = ownedRoots.some((directory) => target.startsWith(directory + path.sep));
        if (owned && !publicEntries.has(target)) {
          violations.push(`${path.relative(root, original)} imports private library code: ${dependency.text}`);
        }
      }
    }
  } finally {
    snapshot.dispose();
    compiler.close();
  }
  // Assert: no functional test imports a private production module.
  assert.deepEqual(violations, []);
});
