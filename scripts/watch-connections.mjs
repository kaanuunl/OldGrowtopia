import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Summarizes connection attempts coming from outside.
 *
 *   npm run watch:connections
 *
 * When testing from a phone/computer it answers the question "did the request
 * reach us" at a glance. It leaves our own local tests (127.0.0.1, curl)
 * out of the list.
 *
 * It reads the pm2 log files directly - it does not run the pm2 command, so
 * it is fast and independent of the operating system.
 */

/** How many lines from the end to scan. */
const LINES = Number(process.argv[2] ?? 400);

const LOG_DIR = process.env.PM2_HOME
  ? path.join(process.env.PM2_HOME, "logs")
  : path.join(os.homedir(), ".pm2", "logs");

const APPS = ["proxy", "site-80", "site-3000", "game-server", "dev-game"];

/** Reads the last lines of a process's log. */
function tail(app) {
  const file = path.join(LOG_DIR, `${app}-out.log`);
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, "utf8");
  return text.split("\n").slice(-LINES);
}

const raw = APPS.flatMap(tail).join("\n");

/** Filters out local/automated traffic. */
const isLocal = (line) =>
  /127\.0\.0\.1|::1\b|localhost|TestClient|curl\//i.test(line);

const events = [];

for (const line of raw.split("\n")) {
  if (isLocal(line)) continue;

  const time = (line.match(/(\d{2}:\d{2}:\d{2})/) ?? [])[1] ?? "";
  const ip = (line.match(/(\d{1,3}(?:\.\d{1,3}){3})/g) ?? []).find(
    (a) => !a.startsWith("127.") && !a.startsWith("194.146.36."),
  );

  if (/\[tls\] TCP connection/.test(line)) {
    events.push({ time, ip, kind: "TCP", detail: "connected to 443 (TLS did not start)" });
  } else if (/\[tls\] TLS established/.test(line)) {
    const sni = (line.match(/sni=(\S+)/) ?? [])[1] ?? "-";
    events.push({ time, ip, kind: "TLS", detail: `handshake OK (sni=${sni})` });
  } else if (/\[tls\] TLS handshake error/.test(line)) {
    const why = /certificate unknown/.test(line)
      ? "client REJECTED THE CERTIFICATE"
      : /unknown ca/.test(line)
        ? "client did not recognize the root certificate"
        : "handshake failed";
    events.push({ time, ip, kind: "TLS-ERROR", detail: why });
  } else if (/\[tls\] (GET|POST)/.test(line)) {
    const url = (line.match(/\[tls\] \w+ (\S+)/) ?? [])[1] ?? "";
    events.push({ time, ip, kind: "HTTPS", detail: url });
  } else if (/\[discovery\] [A-Z]+ \//.test(line)) {
    const method = (line.match(/\[discovery\] (\w+)/) ?? [])[1] ?? "";
    const endpoint = (line.match(/\[discovery\] \w+ (\S+)/) ?? [])[1] ?? "";
    events.push({ time, ip, kind: "DISCOVERY", detail: `${method} ${endpoint}` });
  } else if (/\[game\] connected: netID/.test(line)) {
    events.push({ time, ip, kind: "GAME", detail: "ENet connection established" });
  } else if (/\[game\] login:/.test(line)) {
    const who = (line.match(/login: (\S+)/) ?? [])[1] ?? "";
    events.push({ time, ip, kind: "GAME", detail: `logged in: ${who}` });
  }
}

console.log("");
if (events.length === 0) {
  console.log("  No connection attempts from outside.");
  console.log("");
  console.log("  This does not mean the server is down - it means the client's");
  console.log("  traffic is not being routed here at all.");
  console.log("");
  process.exit(0);
}

console.log(`  Events from outside (${events.length}):`);
console.log("");
for (const e of events.slice(-25)) {
  const kind = e.kind.padEnd(9);
  const ip = (e.ip ?? "-").padEnd(16);
  console.log(`  ${e.time}  ${kind} ${ip} ${e.detail}`);
}
console.log("");

/* --- Interpretation --- */
const has = (k) => events.some((e) => e.kind === k);

console.log("  Result:");
if (has("GAME")) {
  console.log("    Connected to the game server - the discovery stage works.");
} else if (has("DISCOVERY")) {
  const http = events.some((e) => e.kind === "DISCOVERY" && /http\b/.test(e.detail));
  console.log("    The discovery request ARRIVED.");
  if (http) console.log("    It came over HTTP - no certificate needed.");
} else if (has("TLS-ERROR")) {
  console.log("    The client reached 443 but rejected the certificate.");
  console.log("    The server is up; the obstacle is certificate trust.");
} else if (has("TCP")) {
  console.log("    A TCP connection was made but TLS did not start.");
} else {
  console.log("    Traffic is not being routed here.");
}
console.log("");
