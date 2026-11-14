import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const port = Number(process.env.PORT || 5173);
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    const pathname = decodeURIComponent(url.pathname === "/" ? "/examples/workbench/index.html" : url.pathname);
    const file = path.resolve(root, "." + pathname);
    const allowed = [path.join(root, "dist"), path.join(root, "examples", "workbench")];
    if (!allowed.some(directory => file.startsWith(directory + path.sep))) { response.writeHead(403).end(); return; }
    const body = await readFile(file);
    response.writeHead(200, {
      "Content-Type": file.endsWith(".html") ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8",
      "Cache-Control": "no-store"
    });
    response.end(body);
  } catch { response.writeHead(404).end(); }
});
server.listen(port, "127.0.0.1", () => process.stdout.write(`FlowGraph preview: http://127.0.0.1:${port}\n`));
