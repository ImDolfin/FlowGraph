import { lstat, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Removes the generated distribution after checking that its directory is not redirected.
 * @param {string} checkout Repository root containing the generated distribution.
 */
export async function cleanDist(checkout) {
  const root = await realpath(checkout);
  const destination = path.join(root, "dist");
  const entry = await lstat(destination).catch(error => {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  });
  if (!entry) {
    return;
  }
  if (!entry.isDirectory() || entry.isSymbolicLink() || await realpath(destination) !== destination) {
    throw new Error("Refusing to remove a redirected distribution directory.");
  }

  await rm(destination, { recursive: true, force: true });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await cleanDist(fileURLToPath(new URL("../", import.meta.url)));
}
