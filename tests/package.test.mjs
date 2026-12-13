import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { verifyWorkbenchBrowser } from "./helpers/workbench-browser.mjs";
import { verifyGraphBrowser } from "./helpers/graph-browser.mjs";
import { verifyInspectorBrowser } from "./helpers/inspector-browser.mjs";
import { verifyCustomPanelBrowser } from "./helpers/custom-panel-browser.mjs";
import { verifyGalleryBrowser } from "./helpers/gallery-browser.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const PACKAGE_COMMAND_TIMEOUT_MS = 120_000;

function run(script, args, cwd) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: "utf8",
    timeout: PACKAGE_COMMAND_TIMEOUT_MS,
  });
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout;
}

/** The packed library installs, imports, type-checks and mounts without development sources. */
test("the packed library installs, imports, type-checks and mounts without development sources", async (context) => {
  // Arrange.
  const npmCli = process.env.npm_execpath;
  // Act and assert.
  assert.ok(npmCli, "Run tests through npm test.");
  const temporaryRoot = await realpath(tmpdir());
  const sandbox = await mkdtemp(path.join(temporaryRoot, "flowgraph-package-"));
  try {
    const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
    const [packed] = JSON.parse(run(npmCli, ["pack", "--ignore-scripts", "--json", "--pack-destination", sandbox], root));

    assert.equal(packed.name, manifest.name);
    assert.equal(packed.version, manifest.version);
    const included = packed.files.map((file) => file.path);
    assert.ok(included.includes("dist/index.js"));
    assert.ok(included.includes("dist/index.d.ts"));
    assert.ok(included.includes("CHANGELOG.md"));
    assert.ok(included.includes("docs/inspectors.md"));
    assert.ok(included.includes("docs/gallery.md"));
    const retiredDirectories = [
      "api",
      "bindings",
      "core",
      "editing",
      "fields",
      "gallery",
      "graph",
      "inspector",
      "panels",
      "providers",
      "services",
      "ui",
    ];
    for (const directory of retiredDirectories) {
      assert.ok(!included.some((file) => file.startsWith(`dist/${directory}/`)), `Stale distribution directory: ${directory}`);
    }
    for (const file of [
      "dist/model.js",
      "dist/entries/model.js",
      "dist/workbench/observations.js",
      "dist/workbench/workbench-events.js",
    ]) {
      assert.ok(!included.includes(file), `Stale distribution file: ${file}`);
    }
    for (const file of included) {
      assert.ok(
        file === "package.json" ||
          /^(README|CHANGELOG|LICENSE|NOTICE)(\..*)?$/i.test(file) ||
          file.startsWith("dist/") ||
          file.startsWith("docs/"),
        "Unexpected package file: " + file,
      );
    }

    const consumer = path.join(sandbox, "consumer");
    await mkdir(consumer);
    await writeFile(
      path.join(consumer, "package.json"),
      JSON.stringify({
        name: "flowgraph-package-consumer",
        private: true,
        type: "module",
      }),
    );
    await cp(path.join(root, "tests/fixtures/consumer"), consumer, { recursive: true });
    run(
      npmCli,
      ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", path.join(sandbox, packed.filename)],
      consumer,
    );

    run(path.join(consumer, "consumer.mjs"), [], consumer);
    run(path.join(root, "node_modules/typescript/bin/tsc"), ["--project", path.join(consumer, "tsconfig.json")], consumer);
    run(
      path.join(root, "node_modules/typescript/bin/tsc"),
      ["--project", path.join(consumer, "tsconfig.headless.json"), "--typeRoots", path.join(root, "node_modules/@types")],
      consumer,
    );
    const installed = JSON.parse(
      await readFile(path.join(consumer, "node_modules", ...manifest.name.split("/"), "package.json"), "utf8"),
    );
    assert.equal(installed.version, manifest.version);
    assert.equal(installed.dependencies, undefined, "Browser tooling must remain development-only.");
    await verifyWorkbenchBrowser(context, consumer);
    await verifyGraphBrowser(context, consumer);
    await verifyInspectorBrowser(context, consumer);
    await verifyCustomPanelBrowser(context, consumer);
    await verifyGalleryBrowser(context, consumer);
  } finally {
    assert.equal(path.dirname(await realpath(sandbox)), temporaryRoot);
    await rm(sandbox, { recursive: true, force: true });
  }
});
