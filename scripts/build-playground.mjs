import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Explicit browser assets: new examples must be deliberately added to publication.
export const exampleAssets = Object.freeze([
  "examples/playground/index.html", "examples/playground/main.mjs",
  "examples/playground/documents.mjs", "examples/playground/samples.mjs",
  "examples/playground/style.css", "examples/playground/mark.svg",
  "examples/shared/shell.mjs", "examples/shared/viewport-key.mjs", "examples/shared/shell.css",
  "examples/shared/workbench-theme.css",
  "examples/gallery/index.html", "examples/gallery/main.mjs", "examples/gallery/projection.mjs",
  "examples/gallery/catalog.json", "examples/gallery/option-sources.json", "examples/gallery/style.css",
  "examples/panels/index.html", "examples/panels/main.mjs", "examples/panels/schema.mjs",
  "examples/panels/endpoints.mjs", "examples/panels/transport.mjs", "examples/panels/operations.mjs",
  "examples/panels/style.css",
  "examples/workbench/index.html", "examples/workbench/main.mjs", "examples/workbench/style.css"
]);

function secureHtml(source) {
  const html = source.replace(/\r\n?/g, "\n");
  const hashes = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(([, attributes]) => !/\bsrc\s*=/i.test(attributes))
    .map(([, , script]) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`);
  const policy = [
    "default-src 'none'",
    `script-src 'self' ${hashes.join(" ")}`.trim(),
    "script-src-attr 'none'",
    // The library uses owned shadow-root style elements and inline graph geometry.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-src 'none'", "worker-src 'none'"
  ].join("; ");
  const charset = /<meta\s+charset=(?:"[^"]+"|'[^']+'|[^\s>]+)\s*\/?>/i;
  if (!charset.test(html)) throw new Error("Published HTML needs an early charset declaration.");
  return html.replace(charset, match => `${match}\n<meta http-equiv="Content-Security-Policy" content="${policy}">\n<meta name="referrer" content="no-referrer">`);
}

// Check every path component: copy/archive tools must never dereference a link.
async function assetPath(root, relative, file = true) {
  const parts = relative.split("/");
  if (parts.some(part => !part || part.startsWith(".") || part.includes("\\"))) throw new Error("Invalid asset path.");
  let current = root;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = await lstat(current);
    if (stat.isSymbolicLink()) throw new Error(`Symbolic links are not publishable: ${relative}`);
    const isFile = file && index === parts.length - 1;
    if (isFile ? !stat.isFile() || stat.nlink !== 1 : !stat.isDirectory()) throw new Error(`Not an ordinary asset: ${relative}`);
  }
  return current;
}

async function filesUnder(root, directory) {
  await assetPath(root, directory, false);
  const found = [];
  for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) found.push(...await filesUnder(root, relative));
    else {
      await assetPath(root, relative);
      found.push(relative);
    }
  }
  return found;
}

/** Creates the dedicated static output; used by the CLI and isolated boundary tests. */
export async function buildPlayground(sourceRoot = fileURLToPath(new URL("../", import.meta.url))) {
  const checkout = await realpath(sourceRoot);
  const output = path.join(checkout, "artifacts", "playground");
  // Verify the dedicated output stays inside this checkout before recursive removal.
  await mkdir(path.join(checkout, "artifacts"), { recursive: true });
  const artifacts = await realpath(path.join(checkout, "artifacts"));
  if (artifacts !== path.join(checkout, "artifacts")) throw new Error("Artifacts must remain inside this checkout.");
  const outputStat = await lstat(output).catch(error => { if (error.code !== "ENOENT") throw error; return null; });
  if (outputStat && (!outputStat.isDirectory() || outputStat.isSymbolicLink())) throw new Error("Refusing to remove a redirected playground output.");
  const resolved = await realpath(output).catch(error => { if (error.code !== "ENOENT") throw error; return output; });
  if (resolved !== output) throw new Error("Refusing to remove a redirected playground output.");

  // Only modules corresponding to current TypeScript sources can enter the site.
  // Stale dist modules, declarations, maps, and incidental local files stay out.
  const modules = (await filesUnder(checkout, "src"))
    .filter(file => file.endsWith(".ts") && !file.endsWith(".d.ts"))
    .map(file => file.replace(/^src\//, "dist/").replace(/\.ts$/, ".js"));
  const assets = [...modules, "dist/samples/gallery/attributes.json", ...exampleAssets];
  const inputs = await Promise.all(assets.map(file => assetPath(checkout, file)));
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const [index, relative] of assets.entries()) {
    const destination = path.join(output, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    if (relative.endsWith(".html")) await writeFile(destination, secureHtml(await readFile(inputs[index], "utf8")));
    else await copyFile(inputs[index], destination);
  }
  // Relative navigation preserves subpath hosting, such as a GitHub Pages project.
  await writeFile(path.join(output, "index.html"), secureHtml(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FlowGraph Playground</title><meta http-equiv="refresh" content="0;url=./examples/playground/index.html">
<a href="./examples/playground/index.html">Open the FlowGraph playground</a>
<script>location.replace("./examples/playground/index.html" + location.search + location.hash);</script></html>\n`));
  return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Static playground: ${await buildPlayground()}`);
}
