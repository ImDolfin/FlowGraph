import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const port = Number(process.env.PORT || 5173);
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json"
};

export function createPreviewServer(directory = root) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname === "/") {
        response.writeHead(302, { Location: "/examples/playground/index.html" + url.search }).end();
        return;
      }
      const pathname = decodeURIComponent(url.pathname);
      const file = path.resolve(directory, "." + pathname);
      const allowed = [path.join(directory, "dist"), path.join(directory, "examples")];
      if (!allowed.some(directory => file.startsWith(directory + path.sep))) { response.writeHead(403).end(); return; }
      const body = await readFile(file);
      response.writeHead(200, {
        "Content-Type": contentTypes[path.extname(file)] ?? "text/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
      response.end(body);
    } catch { response.writeHead(404).end(); }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createPreviewServer().listen(port, "127.0.0.1", () => process.stdout.write(`FlowGraph preview: http://127.0.0.1:${port}\n`));
}
