import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoveryData } from "../src/lib/discovery-data.mjs";

/**
 * TLS-terminating proxy (and the LAN door for the game client).
 *
 * Encrypts the leg between Cloudflare and this server. Without it Cloudflare
 * runs in "Flexible" mode: user <-> Cloudflare is encrypted, but
 * Cloudflare <-> server is plain HTTP - login passwords travel in the clear
 * on that leg.
 *
 * Terminates TLS on 443 and forwards the request to the local Next.js server.
 * No dependencies; Node's own http/https modules are enough.
 *
 *   node proxy/tls.mjs
 *
 * The certificate is read from `certs/origin.crt` and `certs/origin.key`.
 * To switch to a Cloudflare Origin Certificate, replace those two files and
 * restart the process (see certs/README.md).
 *
 * `HTTP_PORTS` (e.g. "80,3111") also opens plain-HTTP ports that answer only
 * `HTTP_ALLOW` (the game client's server_data.php, the connection profiles):
 * on the LAN the site itself is never reachable around Cloudflare.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

const PORT = Number(process.env.TLS_PORT ?? 443);
const TARGET_HOST = process.env.TLS_TARGET_HOST ?? "127.0.0.1";
const TARGET_PORT = Number(process.env.TLS_TARGET_PORT ?? 3000);

const CERT = process.env.TLS_CERT ?? path.join(root, "certs", "origin.crt");
const KEY = process.env.TLS_KEY ?? path.join(root, "certs", "origin.key");
/** Root certificate - sent to the client as the chain. */
const CA_CHAIN = process.env.TLS_CA ?? path.join(root, "certs", "ca.crt");

const log = (msg) => console.log(`[tls] ${msg}`);

for (const file of [CERT, KEY]) {
  if (!fs.existsSync(file)) {
    console.error(`[tls] certificate file missing: ${file}`);
    console.error("[tls] see certs/README.md");
    process.exit(1);
  }
}

const options = {
  cert: fs.readFileSync(CERT),
  key: fs.readFileSync(KEY),
  // Old TLS versions are disabled
  minVersion: "TLSv1.2",

};

// Add the root certificate to the chain when present. `TLS_CA=""` sends the
// leaf alone, like working GTPS discovery hosts for Growtopia 5.59.
if (CA_CHAIN && fs.existsSync(CA_CHAIN)) {
  options.ca = fs.readFileSync(CA_CHAIN);
}

/*
 * Revocation list named by the certificate's CRL Distribution Point
 * (`http://<ip>/pki/<file>`). Served on every listener, before the path
 * allow-list, so a client checking revocation can always fetch it.
 */
const CRL_FILE = process.env.TLS_CRL ?? "";
const crl = CRL_FILE && fs.existsSync(CRL_FILE) ? fs.readFileSync(CRL_FILE) : null;
const CRL_PATH = `/pki/${path.basename(CRL_FILE)}`;

/** Logs every request - to see which address the client asks for. */
const LOG_REQUESTS = process.env.GAME_DEBUG === "1";
const TRACE_UNTIL = Date.parse(process.env.GAME_LOGIN_TRACE_UNTIL ?? "");
const discoveryNames = new Set(["growtopia1.com", "growtopia2.com", "www.growtopia1.com", "www.growtopia2.com"]);
function trace(event, fields = {}) {
  if (!Number.isFinite(TRACE_UNTIL) || Date.now() >= TRACE_UNTIL) return;
  console.info("[DEBUG-login-20261008]", JSON.stringify({ at: new Date().toISOString(), event, ...fields }));
}
function discoverySni(socket) {
  const name = String(socket?.servername ?? "").toLowerCase();
  return discoveryNames.has(name) ? name : "other-or-absent";
}

/*
 * Paths this proxy serves (a regular expression); everything else answers 404.
 * In LAN/domain mode the site is served by Cloudflare and this port only answers
 * the game client's server_data.php - with the port forwarded to the internet,
 * the whole site must not be reachable around Cloudflare. Unset = every path.
 */
const ALLOW = process.env.TLS_ALLOW ? new RegExp(process.env.TLS_ALLOW) : null;

/** Plain-HTTP ports (LAN) and the paths they answer; everything else answers 404. */
const HTTP_PORTS = [...new Set((process.env.HTTP_PORTS ?? "").split(",").map((p) => Number(p.trim())).filter((p) => Number.isInteger(p) && p > 0 && p < 65536))];
const HTTP_ALLOW = new RegExp(process.env.HTTP_ALLOW ?? "^/growtopia/");

/** Paths the game client reads. */
const GAME_PATHS = /^\/growtopia\//;
// The response contains only process configuration. Serve it without a second
// HTTP hop or Next's middleware. Both entry points use the same wire formatter.
const DISCOVERY_BODY = Buffer.from(discoveryData(), "utf8");

/*
 * Headers only Cloudflare (or this proxy) may set. A request arriving here
 * comes straight from the network, so whatever it claims is dropped: the site
 * trusts `cf-connecting-ip` for its rate limits, and a forged one would let
 * anyone on the LAN pose as a new address on every try.
 */
const SPOOFABLE = [
  "cf-connecting-ip", "cf-connecting-ipv6", "cf-ipcountry", "cf-ray", "cf-visitor", "cf-worker",
  "true-client-ip", "x-real-ip", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto",
  "x-forwarded-port", "forwarded", "x-client-ip", "x-cluster-client-ip",
];

/** Shared request budget across all restricted LAN listeners. */
const configuredRate = Number(process.env.HTTP_RATE ?? 120);
const HTTP_RATE = Number.isFinite(configuredRate) && configuredRate > 0 ? configuredRate : 120;
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.since > 60_000) {
    if (hits.size >= 10_000) {
      for (const [key, value] of hits) if (now - value.since > 60_000) hits.delete(key);
      // Never clear live counters: cycling source addresses must not reset limits.
      if (hits.size >= 10_000 && !entry) return true;
    }
    hits.set(ip, { since: now, n: 1 });
    return false;
  }
  return ++entry.n > HTTP_RATE;
}

/** Headers meant for browsers that do nothing for the game client. */
const BROWSER_HEADERS = [
  "content-security-policy",
  "x-frame-options",
  "referrer-policy",
  "permissions-policy",
  "x-dns-prefetch-control",
  "cross-origin-opener-policy",
  "cross-origin-resource-policy",
  "vary",
];

/**
 * Strips browser headers from game paths.
 *
 * The Growtopia client uses a simple HTTP reader; the huge CSP header does
 * nothing there and only fills its small read buffers. The rest of the site
 * keeps all of them.
 */
function stripBrowserHeaders(url, headers) {
  if (!GAME_PATHS.test(url)) return headers;

  const out = { ...headers };
  for (const key of BROWSER_HEADERS) delete out[key];
  return out;
}

/** Forwards the request to the local Next server. */
function forward(req, res, { allow = ALLOW, proto = "https", port = PORT } = {}) {
  let pathname;
  try {
    const raw = req.url ?? "";
    if (!raw.startsWith("/") || raw.startsWith("//")) throw new Error("request target");
    pathname = decodeURIComponent(raw.split("?")[0]);
    // Next normalises traversal and encoded separators. Validate before forwarding
    // so /growtopia/../login cannot escape the discovery-only listener.
    if (/[\\\\%\x00-\x20\x7f]/.test(pathname) || pathname.includes("//") ||
        pathname.split("/").some((part) => part === "." || part === "..")) throw new Error("path");
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Invalid path.");
    return;
  }
  if (LOG_REQUESTS) {
    const ip = req.socket.remoteAddress ?? "-";
    const ua = (req.headers["user-agent"] ?? "-").slice(0, 50);
    log(`${req.method} ${pathname} ip=${ip} ua=${ua}`);
  }
  if (pathname === "/growtopia/server_data.php") {
    res.once("finish", () => trace("discovery-response", {
      method: ["GET", "POST", "HEAD"].includes(req.method) ? req.method : "OTHER",
      sni: discoverySni(req.socket), transport: proto, status: res.statusCode,
    }));
  }

  if (crl && pathname === CRL_PATH && (req.method === "GET" || req.method === "HEAD")) {
    trace("crl-response", { method: req.method, transport: proto });
    res.writeHead(200, { "Content-Type": "application/pkix-crl", "Content-Length": crl.length, "Cache-Control": "public, max-age=86400" });
    res.end(req.method === "HEAD" ? undefined : crl);
    return;
  }

  if (allow && !allow.test(pathname)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found.");
    return;
  }

  if (allow && tooMany(req.socket.remoteAddress ?? "-")) {
    res.writeHead(429, { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "60" });
    res.end("Too many requests.");
    return;
  }
  if (allow && !["GET", "HEAD", "POST"].includes(req.method ?? "")) {
    res.writeHead(405, { Allow: "GET, HEAD, POST" });
    res.end();
    return;
  }

  if (pathname === "/growtopia/server_data.php" &&
      ["GET", "HEAD", "POST"].includes(req.method ?? "") &&
      process.env.GAME_DISCOVERY_FAST_PATH !== "0") {
    let bytes = 0;
    let oversized = false;
    req.on("data", chunk => {
      bytes += chunk.length;
      if (bytes > 64 * 1024 && !oversized) {
        oversized = true;
        res.writeHead(413, { Connection: "close" });
        res.end("Request too large.");
      }
    });
    req.on("end", () => {
      if (oversized || res.destroyed) return;
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": String(DISCOVERY_BODY.length),
        "Cache-Control": "no-store",
      });
      res.end(req.method === "HEAD" ? undefined : DISCOVERY_BODY);
    });
    return;
  }

  const headers = { ...req.headers };
  for (const key of String(headers.connection ?? "").split(",")) delete headers[key.trim().toLowerCase()];
  for (const key of ["connection", "keep-alive", "proxy-connection", "proxy-authorization", "proxy-authenticate", "te", "trailer", "upgrade"]) delete headers[key];
  for (const key of SPOOFABLE) delete headers[key];

  // So Next.js sees the right protocol: Server Actions compare Origin with
  // Host and reject the request when the protocol is wrong.
  headers["x-forwarded-proto"] = proto;
  headers["x-forwarded-port"] = String(port);
  headers["x-forwarded-for"] = req.socket.remoteAddress ?? "";

  const upstream = http.request(
    {
      host: TARGET_HOST,
      port: TARGET_PORT,
      method: req.method,
      path: req.url,
      headers,
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, stripBrowserHeaders(req.url ?? "", up.headers));
      up.pipe(res);
    },
  );

  upstream.on("error", (err) => {
    log(`upstream error: ${String(err).slice(0, 120)}`);
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("The site is not reachable right now.");
  });

  upstream.setTimeout(allow ? 15_000 : 60_000, () => upstream.destroy(new Error("Upstream timeout")));
  req.on("aborted", () => upstream.destroy());
  res.on("close", () => { if (!res.writableEnded) upstream.destroy(); });

  // Discovery/profile requests are tiny. Stop oversized and chunked bodies too.
  if (allow) {
    let bytes = 0;
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > 64 * 1024) {
        req.unpipe(upstream);
        if (!res.headersSent) res.writeHead(413, { Connection: "close" });
        res.end("Request too large.");
        upstream.destroy();
      }
    });
  }

  req.pipe(upstream);
}

const server = https.createServer(options, forward);
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.setTimeout(30_000, (socket) => socket.destroy());

server.on("tlsClientError", (err, socket) => {
  trace("tls-error", { sni: discoverySni(socket), code: String(err?.code ?? "UNKNOWN").replace(/[^A-Z_0-9]/g, "").slice(0, 80) });
  // Every handshake error is logged while diagnosing: this shows whether a
  // client rejected the certificate.
  const ip = socket?.remoteAddress ?? "-";
  log(`TLS handshake error (${ip}): ${String(err?.message ?? "").slice(0, 140)}`);
});

// Raw TCP connection: shows contact even before TLS starts.
server.on("connection", (socket) => {
  if (!LOG_REQUESTS) return;
  const ip = socket.remoteAddress ?? "-";
  if (ip.includes("127.0.0.1")) return; // our own tests
  log(`TCP connection: ${ip}:${socket.remotePort}`);
});

// Connected but no request came? Show that too
server.on("secureConnection", (socket) => {
  trace("tls-established", { sni: discoverySni(socket) });
  if (LOG_REQUESTS) {
    log(`TLS established: ${socket.remoteAddress} sni=${socket.servername ?? "-"}`);
  }
});

server.on("error", (err) => {
  log(`server error: ${String(err).slice(0, 160)}`);
  process.exit(1);
});

server.listen(PORT, "0.0.0.0", () => {
  log(`listening on ${PORT} -> ${TARGET_HOST}:${TARGET_PORT}`);
  log(`certificate: ${path.relative(root, CERT)}${options.ca ? " + CA chain" : " (leaf only)"}`);
  if (crl) log(`revocation list: ${CRL_PATH}`);
});

/* Plain-HTTP LAN ports: only the game client's paths, a per-address request limit */
const plain = HTTP_PORTS.map((port) => {
  const s = http.createServer((req, res) => {
    forward(req, res, { allow: HTTP_ALLOW, proto: "http", port });
  });
  s.headersTimeout = 10_000;
  s.requestTimeout = 30_000;
  s.setTimeout(30_000, (socket) => socket.destroy());
  s.on("error", (err) => {
    log(`http ${port} error: ${String(err).slice(0, 160)}`);
    process.exit(1);
  });
  s.listen(port, "0.0.0.0", () => log(`listening on ${port} (http, ${HTTP_ALLOW}) -> ${TARGET_HOST}:${TARGET_PORT}`));
  return s;
});

const shutdown = () => {
  log("shutting down");
  for (const s of plain) s.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
