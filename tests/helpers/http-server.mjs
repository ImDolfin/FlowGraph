import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

/** Serves a contained consumer directory on a temporary loopback port. */
export async function serveConsumer(directory) {
  const root = path.resolve(directory);
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      const file = path.resolve(root, "." + (pathname === "/" ? "/browser.html" : pathname));
      if (file !== root && !file.startsWith(root + path.sep)) {
        response.writeHead(403).end();
        return;
      }
      const body = await readFile(file);
      const extension = path.extname(file);
      response.writeHead(200, {
        "Content-Type": extension === ".html" ? "text/html" : extension === ".css" ? "text/css" : extension === ".json" ? "application/json" : "text/javascript",
        "Cache-Control": "no-store"
      });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/browser.html`,
    close: () => new Promise((resolve, reject) => {
      server.closeAllConnections();
      server.close(error => error ? reject(error) : resolve());
    })
  };
}
