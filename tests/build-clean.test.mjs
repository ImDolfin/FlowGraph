import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { cleanDist } from "../scripts/clean-dist.mjs";

test("build cleanup removes stale output and refuses redirected distribution directories", async () => {
  const temporaryRoot = await realpath(tmpdir());
  const sandbox = await mkdtemp(path.join(temporaryRoot, "flowgraph-build-"));
  try {
    const checkout = path.join(sandbox, "checkout");
    const output = path.join(checkout, "dist");
    const external = path.join(sandbox, "external");
    await mkdir(output, { recursive: true });
    await mkdir(external);
    await writeFile(path.join(output, "stale.js"), "stale");
    await writeFile(path.join(external, "keep.txt"), "keep");

    await cleanDist(checkout);
    await assert.rejects(lstat(output), { code: "ENOENT" });
    await cleanDist(checkout);

    await symlink(external, output, process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(cleanDist(checkout), /redirected distribution/);
    assert.equal(await readFile(path.join(external, "keep.txt"), "utf8"), "keep");
  } finally {
    assert.equal(path.dirname(await realpath(sandbox)), temporaryRoot);
    await rm(sandbox, { recursive: true, force: true });
  }
});
