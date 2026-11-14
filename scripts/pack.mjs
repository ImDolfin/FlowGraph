import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = fileURLToPath(new URL("../artifacts/packages/", import.meta.url));
const npmCli = process.env.npm_execpath;
if (!npmCli) {
  throw new Error("Run packaging with npm run pack.");
}

await mkdir(destination, { recursive: true });
const result = spawnSync(process.execPath, [npmCli, "pack", "--ignore-scripts", "--pack-destination", destination], {
  cwd: root,
  stdio: "inherit"
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
