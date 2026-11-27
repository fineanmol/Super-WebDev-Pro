// Minimal static server for the e2e fixtures. Some paths serve the same
// fixture page with hostile response headers (strict CSP, Trusted Types,
// frame-ancestors) so the harness can check the extension on locked-down sites.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../fixtures");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
};

// Virtual pages: same markup as index.html, different security headers.
const VARIANTS = {
  "/csp.html": {
    file: "index.html",
    headers: {
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      "X-Frame-Options": "DENY",
    },
  },
  "/tt.html": {
    file: "index.html",
    headers: {
      "Content-Security-Policy": "require-trusted-types-for 'script'; trusted-types default",
    },
  },
};

export function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/index.html";
    const variant = VARIANTS[pathname];
    const rel = variant ? variant.file : pathname.replace(/^\/+/, "");
    const file = path.resolve(FIXTURES, rel);
    if (!file.startsWith(FIXTURES + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }
    const headers = {
      "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
      ...(variant ? variant.headers : {}),
    };
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, origin: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}
