import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const DEFAULT_PREVIEW_PORT = 5173;
const LOOPBACK_HOST = "127.0.0.1";
const PLAYGROUND_PATH = "/examples/playground/index.html";
const HTTP_OK = 200;
const HTTP_FOUND = 302;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const JAVASCRIPT_MEDIA_TYPE = "text/javascript; charset=utf-8";
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json"
};

/** Serves the built library and examples from the checkout. */
export function createPreviewServer(directory = root) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname === "/") {
        response.writeHead(HTTP_FOUND, { Location: PLAYGROUND_PATH + url.search }).end();
        return;
      }
      const pathname = decodeURIComponent(url.pathname);
      const file = path.resolve(directory, "." + pathname);
      const allowed = [path.join(directory, "dist"), path.join(directory, "examples")];
      if (!allowed.some(directory => file.startsWith(directory + path.sep))) {
        response.writeHead(HTTP_FORBIDDEN).end();
        return;
      }
      const body = await readFile(file);
      response.writeHead(HTTP_OK, {
        "Content-Type": contentTypes[path.extname(file)] ?? JAVASCRIPT_MEDIA_TYPE,
        "Cache-Control": "no-store"
      });
      response.end(body);
    } catch {
      response.writeHead(HTTP_NOT_FOUND).end();
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || DEFAULT_PREVIEW_PORT);
  createPreviewServer().listen(port, LOOPBACK_HOST, () => {
    process.stdout.write(`FlowGraph preview: http://${LOOPBACK_HOST}:${port}\n`);
  });
}
