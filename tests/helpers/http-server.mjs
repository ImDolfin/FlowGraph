import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const LOOPBACK_HOST = "127.0.0.1";
const BROWSER_ENTRY = "/browser.html";
const HTTP_OK = 200;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const contentTypes = Object.freeze({ ".html": "text/html", ".css": "text/css", ".json": "application/json" });

/** Serves a contained consumer directory on a temporary loopback port. */
export async function serveConsumer(directory) {
  const root = path.resolve(directory);
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      const file = path.resolve(root, "." + (pathname === "/" ? BROWSER_ENTRY : pathname));
      if (file !== root && !file.startsWith(root + path.sep)) {
        response.writeHead(HTTP_FORBIDDEN).end();
        return;
      }
      const body = await readFile(file);
      const extension = path.extname(file);
      response.writeHead(HTTP_OK, {
        "Content-Type": contentTypes[extension] ?? "text/javascript",
        "Cache-Control": "no-store"
      });
      response.end(body);
    } catch {
      response.writeHead(HTTP_NOT_FOUND).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, LOOPBACK_HOST, resolve);
  });
  return {
    url: `http://${LOOPBACK_HOST}:${server.address().port}${BROWSER_ENTRY}`,
    close: () => new Promise((resolve, reject) => {
      server.closeAllConnections();
      server.close(error => error ? reject(error) : resolve());
    })
  };
}
