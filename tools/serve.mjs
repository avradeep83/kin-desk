// A tiny static server for this site, with the headers the Open Agentic Web spec asks for.
// Needs nothing but Node 18 or newer.
//
//   node tools/serve.mjs 8081
//
// It serves the folder above tools/. Public agent files get Access-Control-Allow-Origin: *
// so other sites can read them, nothing blocks another site framing bridge/, and the
// sandbox worker gets its Content-Security-Policy. No caching, so edits show on reload.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PORT = Number(process.argv[2] || 8080);
const HOST = process.argv[3] || "127.0.0.1";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".woff2": "font/woff2",
};

const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

// The files other agent sites fetch. They get CORS; nothing else does.
function isPublic(pathname) {
  return (
    pathname === "/agent-manifest.json" ||
    pathname === "/links.json" ||
    pathname === "/agent-mcp.json" ||
    pathname.endsWith(".network.json") ||
    pathname.startsWith("/.well-known/")
  );
}

createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith("/")) pathname += "index.html";
  const target = normalize(join(ROOT, pathname));
  if (!target.startsWith(ROOT.replace(/[\\/]$/, "") + sep)) {
    response.writeHead(403).end("Outside the site folder.");
    return;
  }
  try {
    const body = await readFile(target);
    const headers = {
      "Content-Type": TYPES[extname(target).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    };
    if (isPublic(pathname)) headers["Access-Control-Allow-Origin"] = "*";
    if (pathname === "/runtime/sandbox-worker.js") headers["Content-Security-Policy"] = WORKER_CSP;
    response.writeHead(200, headers).end(body);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found.");
  }
}).listen(PORT, HOST, () => {
  console.log(`Serving ${ROOT}`);
  console.log(`Open http://${HOST}:${PORT}/`);
});
