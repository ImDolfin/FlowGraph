import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

/** Protects the build command's stale-output cleanup and refusal to follow a redirected output directory. */
test("build cleanup removes stale output and refuses redirected distribution directories", async () => {
  // Arrange.
  const temporaryRoot = await realpath(tmpdir());
  const sandbox = await mkdtemp(path.join(temporaryRoot, "flowgraph-build-"));
  // Act and assert.
  try {
    const checkout = path.join(sandbox, "checkout");
    const output = path.join(checkout, "dist");
    const external = path.join(sandbox, "external");
    await mkdir(output, { recursive: true });
    await mkdir(path.join(checkout, "scripts"));
    const command = path.join(checkout, "scripts", "clean-dist.mjs");
    await copyFile(fileURLToPath(new URL("../scripts/clean-dist.mjs", import.meta.url)), command);
    const clean = () => spawnSync(process.execPath, [command], { cwd: checkout, encoding: "utf8" });
    await mkdir(external);
    await writeFile(path.join(output, "stale.js"), "stale");
    await writeFile(path.join(external, "keep.txt"), "keep");

    assert.equal(clean().status, 0);
    await assert.rejects(lstat(output), { code: "ENOENT" });
    assert.equal(clean().status, 0);

    await symlink(external, output, process.platform === "win32" ? "junction" : "dir");
    assert.notEqual(clean().status, 0);
    assert.equal(await readFile(path.join(external, "keep.txt"), "utf8"), "keep");
  } finally {
    assert.equal(path.dirname(await realpath(sandbox)), temporaryRoot);
    await rm(sandbox, { recursive: true, force: true });
  }
});
