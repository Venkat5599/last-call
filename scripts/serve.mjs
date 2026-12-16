#!/usr/bin/env node
// Single-origin server for Last Call. No dependencies (Node 22+ standard library only).
//
//   /         the static landing page in web/
//   /app/     the built dashboard (dashboard/dist), with SPA fallback to index.html
//   /api/*    proxied to the Node API server (server/)
//
// Environment:
//   PORT          port to listen on (default 8080)
//   HOST          interface (default 127.0.0.1; use 0.0.0.0 on a host)
//   API_URL       where the API server listens (default http://127.0.0.1:8787)
//   WEB_DIR       landing directory (default <repo>/web)
//   APP_DIR       built dashboard directory (default <repo>/dashboard/dist)
//   APP_REDIRECT  if set (e.g. http://localhost:5173), /app/* redirects there instead of
//                 serving APP_DIR. Used by scripts/dev.sh so /app reaches the Vite dev server.
//   PUBLIC_SITE_URL  public origin of the site (e.g. https://lastcall.example). When set, landing
//                 HTML pages are served with og:image (and twitter:image) rewritten to absolute
//                 URLs on that origin and an og:url for the page, so link-preview scrapers find the
//                 image. Unset: the HTML is served byte for byte (og:image stays "/og.png").
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "127.0.0.1";
const API = new URL(process.env.API_URL || "http://127.0.0.1:8787");
const WEB_DIR = path.resolve(process.env.WEB_DIR || path.join(ROOT, "web"));
const APP_DIR = path.resolve(process.env.APP_DIR || path.join(ROOT, "dashboard", "dist"));
const APP_REDIRECT = (process.env.APP_REDIRECT || "").replace(/\/$/, "");
export const PUBLIC_SITE_URL = siteUrl(process.env.PUBLIC_SITE_URL);

/** Normalise PUBLIC_SITE_URL to an origin plus optional base path, no trailing slash; "" when unset. */
export function siteUrl(raw) {
  if (!raw) return "";
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`PUBLIC_SITE_URL is not a URL: ${raw}`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`PUBLIC_SITE_URL must be http(s): ${raw}`);
  return (u.origin + u.pathname).replace(/\/+$/, "");
}

const escAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Make the Open Graph URLs absolute for scrapers: og:image, og:image:url, og:image:secure_url,
 * twitter:image and og:url get `site` prepended when root-relative; an og:url for `pagePath` is
 * added after og:image when the page has none. Everything else in the HTML is left alone.
 */
export function absolutizeOg(html, site, pagePath = "/") {
  if (!site) return html;
  const keys = /^(og:image|og:image:url|og:image:secure_url|og:url|twitter:image)$/;
  let out = html.replace(/<meta\b[^>]*>/gi, (tag) => {
    const key = /\b(?:property|name)="([^"]+)"/i.exec(tag)?.[1];
    if (!key || !keys.test(key)) return tag;
    return tag.replace(/\bcontent="(\/(?!\/)[^"]*)"/i, (_, p) => `content="${escAttr(site)}${p}"`);
  });
  if (!/<meta\b[^>]*\bproperty="og:url"/i.test(out)) {
    const page = pagePath.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "") || "/";
    const tag = `<meta property="og:url" content="${escAttr(site + page)}"/>`;
    const at = /<meta\b[^>]*\bproperty="og:image"[^>]*>/i.exec(out);
    out = at ? out.slice(0, at.index + at[0].length) + tag + out.slice(at.index + at[0].length) : out.replace(/<\/head>/i, tag + "</head>");
  }
  return out;
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
};

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Resolve a URL path inside dir; null if it would escape dir. */
function inside(dir, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const p = path.resolve(dir, "." + path.posix.normalize("/" + decoded));
  return p === dir || p.startsWith(dir + path.sep) ? p : null;
}

function sendFile(req, res, file, status = 200) {
  const ext = path.extname(file).toLowerCase();
  const immutable = /[\\/](_next[\\/]static|assets)[\\/]/.test(file);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "content-type": TYPES[ext] || "application/octet-stream",
    "content-length": fs.statSync(file).size,
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
  });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}

function notFound(res, msg = "not found") {
  res.writeHead(404, { ...SECURITY_HEADERS, "content-type": "text/plain; charset=utf-8" });
  res.end(msg + "\n");
}

/** Static file from dir: exact file, then <path>.html, then <path>/index.html. */
function findStatic(dir, urlPath) {
  const base = inside(dir, urlPath);
  if (!base) return null;
  for (const c of [base, base + ".html", path.join(base, "index.html")]) if (isFile(c)) return c;
  return null;
}

function proxyApi(req, res) {
  const opts = {
    protocol: API.protocol,
    hostname: API.hostname,
    port: API.port,
    method: req.method,
    path: req.url,
    headers: { ...req.headers, host: API.host, "x-forwarded-host": req.headers.host || "", "x-forwarded-proto": "http" },
  };
  const up = http.request(opts, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  up.on("error", (e) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: `API server unreachable at ${API.origin}: ${e.code || e.message}` }) + "\n");
  });
  req.pipe(up);
}

function serveApp(req, res, url) {
  if (url.pathname === "/app") {
    res.writeHead(301, { location: "/app/" + url.search });
    return res.end();
  }
  if (APP_REDIRECT) {
    res.writeHead(302, { location: APP_REDIRECT + url.pathname + url.search });
    return res.end();
  }
  const index = path.join(APP_DIR, "index.html");
  if (!isFile(index)) return notFound(res, `dashboard not built: ${index} missing (run: make build)`);
  const rel = url.pathname.slice("/app".length) || "/";
  const file = rel === "/" ? index : findStatic(APP_DIR, rel);
  if (file) return sendFile(req, res, file);
  // A missing asset is a real 404; any other path is a client route.
  if (/\.[a-z0-9]+$/i.test(rel)) return notFound(res);
  return sendFile(req, res, index);
}

/** Landing HTML with absolute Open Graph URLs (PUBLIC_SITE_URL set); other files as they are. */
function sendWebFile(req, res, file, urlPath, status = 200) {
  if (!PUBLIC_SITE_URL || path.extname(file).toLowerCase() !== ".html" || status !== 200) return sendFile(req, res, file, status);
  const body = Buffer.from(absolutizeOg(fs.readFileSync(file, "utf8"), PUBLIC_SITE_URL, urlPath));
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "content-type": TYPES[".html"],
    "content-length": body.length,
    "cache-control": "no-cache",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

function serveWeb(req, res, url) {
  const file = findStatic(WEB_DIR, url.pathname);
  if (file) return sendWebFile(req, res, file, url.pathname);
  const page404 = path.join(WEB_DIR, "404.html");
  if (isFile(page404)) return sendFile(req, res, page404, 404);
  return notFound(res);
}

export function handler(req, res) {
  const url = new URL(req.url || "/", "http://local");
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return proxyApi(req, res);
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD" });
    return res.end();
  }
  if (url.pathname === "/app" || url.pathname.startsWith("/app/")) return serveApp(req, res, url);
  return serveWeb(req, res, url);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!isFile(path.join(WEB_DIR, "index.html"))) console.warn(`warning: ${WEB_DIR}/index.html missing`);
  if (!APP_REDIRECT && !isFile(path.join(APP_DIR, "index.html")))
    console.warn(`warning: ${APP_DIR}/index.html missing; /app/ returns 404 until the dashboard is built`);
  http.createServer(handler).listen(PORT, HOST, () => {
    console.log(`serving http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
    console.log(`  /       ${WEB_DIR}`);
    console.log(`  /app/   ${APP_REDIRECT ? "redirect to " + APP_REDIRECT : APP_DIR}`);
    console.log(`  /api/*  proxy to ${API.origin}`);
    if (PUBLIC_SITE_URL) console.log(`  og:image and og:url absolute on ${PUBLIC_SITE_URL}`);
  });
}
