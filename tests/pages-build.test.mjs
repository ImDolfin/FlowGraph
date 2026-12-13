import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { exampleAssets } from "../scripts/build-playground.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));

async function fixture(parent) {
  const directory = await mkdtemp(path.join(parent, "checkout-"));
  await mkdir(path.join(directory, "scripts"));
  await copyFile(path.join(repository, "scripts/build-playground.mjs"), path.join(directory, "scripts/build-playground.mjs"));
  for (const file of ["src/index.ts", "dist/index.js", "dist/samples/gallery/attributes.json", ...exampleAssets]) {
    const destination = path.join(directory, file);
    await mkdir(path.dirname(destination), { recursive: true });
    if (file.startsWith("examples/")) {
      await copyFile(path.join(repository, file), destination);
    } else {
      await writeFile(destination, file.endsWith(".json") ? "[]\n" : "export const example = true;\n");
    }
  }
  return directory;
}

/** Runs the published build command in its isolated checkout. */
async function build(checkout) {
  execFileSync(process.execPath, [path.join(checkout, "scripts/build-playground.mjs")], { cwd: checkout, stdio: "pipe" });
  return path.join(checkout, "artifacts", "playground");
}

async function sandbox(verify) {
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(path.join(temporaryRoot, "flowgraph-pages-"));
  try {
    await verify(directory);
  } finally {
    assert.equal(path.dirname(await realpath(directory)), temporaryRoot);
    await rm(directory, { recursive: true, force: true });
  }
}

async function files(directory, relative = "") {
  const result = [];
  for (const item of await readdir(path.join(directory, relative), { withFileTypes: true })) {
    const name = relative ? `${relative}/${item.name}` : item.name;
    if (item.isDirectory()) {
      result.push(...(await files(directory, name)));
    } else {
      const stat = await lstat(path.join(directory, name));
      assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1);
      result.push(name);
    }
  }
  return result;
}

/** Pages publication includes only explicit runtime assets and current compiled modules. */
test("Pages publication includes only explicit runtime assets and current compiled modules", async () =>
  sandbox(async (parent) => {
    // Arrange.
    const checkout = await fixture(parent);
    for (const file of [
      ".env",
      "examples/playground/.env",
      "examples/playground/private.json",
      "examples/playground/private.mjs",
      "dist/stale.js",
      "dist/index.d.ts",
      "dist/index.js.map",
    ]) {
      await writeFile(path.join(checkout, file), "must not be published");
    }
    const output = await build(checkout);
    // Act and assert.
    assert.deepEqual(
      (await files(output)).sort(),
      ["index.html", "dist/index.js", "dist/samples/gallery/attributes.json", ...exampleAssets].sort(),
    );
  }));

/** All published HTML applies CSP before scripts with exact inline script/importmap hashes. */
test("all published HTML applies CSP before scripts with exact inline script/importmap hashes", async () =>
  sandbox(async (parent) => {
    // Arrange.
    const output = await build(await fixture(parent));
    // Act and assert.
    for (const file of (await files(output)).filter((file) => file.endsWith(".html"))) {
      const html = await readFile(path.join(output, file), "utf8");
      const [, policy] = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
      assert.ok(html.indexOf("Content-Security-Policy") < html.search(/<script\b/i));
      assert.match(policy, /default-src 'none'/);
      assert.match(policy, /connect-src 'self'/);
      assert.match(policy, /object-src 'none'/);
      assert.match(policy, /base-uri 'none'/);
      assert.match(policy, /form-action 'none'/);
      const scriptRule = policy.split(";").find((rule) => rule.trim().startsWith("script-src "));
      assert.doesNotMatch(scriptRule, /unsafe-inline|unsafe-eval|https?:|\*/);
      for (const [, attributes, script] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
        if (/\bsrc\s*=/i.test(attributes)) {
          continue;
        }
        const hash = createHash("sha256").update(script).digest("base64");
        assert.ok(scriptRule.includes(`'sha256-${hash}'`), `${file} must allow its exact trusted inline script`);
      }
      assert.match(html, /<meta name="referrer" content="no-referrer">/);
    }
  }));

/** Pages build refuses linked runtime inputs and redirected output without changing the target. */
test("Pages build refuses linked runtime inputs and redirected output without changing the target", async (context) =>
  sandbox(async (parent) => {
    // Arrange.
    const privateDirectory = path.join(parent, "private");
    await mkdir(privateDirectory);
    const sentinel = path.join(privateDirectory, "keep.txt");
    await writeFile(sentinel, "keep this private");
    const cases = [
      [
        "source directory link",
        async (checkout) => {
          await symlink(privateDirectory, path.join(checkout, "src/linked"), process.platform === "win32" ? "junction" : "dir");
        },
      ],
      [
        "compiled module hard link",
        async (checkout) => {
          await unlink(path.join(checkout, "dist/index.js"));
          await link(sentinel, path.join(checkout, "dist/index.js"));
        },
      ],
      [
        "output directory link",
        async (checkout) => {
          await mkdir(path.join(checkout, "artifacts"));
          await symlink(
            privateDirectory,
            path.join(checkout, "artifacts/playground"),
            process.platform === "win32" ? "junction" : "dir",
          );
        },
      ],
    ];
    // Act and assert.
    for (const [name, prepare] of cases) {
      await context.test(name, async () => {
        const checkout = await fixture(parent);
        await prepare(checkout);
        await assert.rejects(build(checkout), (error) => Number.isInteger(error.status) && error.status !== 0);
        assert.equal(await readFile(sentinel, "utf8"), "keep this private");
      });
    }
  }));
