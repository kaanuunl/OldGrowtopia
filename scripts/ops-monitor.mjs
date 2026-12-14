/**
 * OPS MONITOR - security watch and log keeper of the VPS (PM2 app "ops-monitor").
 *
 *   node scripts/ops-monitor.mjs          runs forever, once a minute
 *   node scripts/ops-monitor.mjs --once   one pass, then exits (manual check)
 *
 * Every minute it:
 *   - reads the new Windows events (Security, Remote Desktop sessions, Defender,
 *     firewall, System) by record id; notable ones go to the shared
 *     `security_events` table (source "vps" or "system", shown on
 *     /panel/admin/security), every one goes to logs/vps or logs/system;
 *   - turns the RDP guard's blocks (C:\ProgramData\OldGrowtopia\rdp-guard) into
 *     events and counts Remote Desktop brute force per hour;
 *   - copies the new lines of the PM2 logs into logs/game and logs/site and
 *     empties a PM2 log once it passes 20 MB (it has been copied by then);
 *   - watches the PM2 processes (restarts, down) and CPU / memory / disk;
 *   - stores minute metrics in `ops_metrics` and the current picture in
 *     `ops_status` for the site's Security Center;
 *   - deletes daily log files older than OPS_LOG_DAYS (30).
 *
 * Logs: logs/<game|site|system|vps>/<YYYY-MM-DD>.log (UTC days).
 * It runs as SYSTEM under the stack task, which is what lets it read the
 * Security log. It opens no port.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { normalizeIp } from "../src/lib/geo/geoip.mjs";

const exec = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOGS = process.env.OPS_LOGS_DIR || path.join(root, "logs");
const STATE_FILE = process.env.OPS_STATE_FILE || path.join(root, ".cache", "ops", "monitor-state.json");
const PM2_HOME = path.join(root, ".cache", "vps-setup", "pm2");
const PM2_LOGS = path.join(PM2_HOME, "logs");
const PM2_CLI = path.join(root, ".tools", "process-manager", "node_modules", "pm2", "bin", "pm2");
const GUARD_DIR = "C:\\ProgramData\\OldGrowtopia\\rdp-guard";
const CATEGORIES = ["game", "site", "system", "vps"];
const KEEP_DAYS = clampInt(process.env.OPS_LOG_DAYS, 30, 3, 365);
const PM2_LOG_LIMIT = 20 * 1024 * 1024;
const INTERVAL_MS = 60_000;

/** PM2 log file -> category (the monitor's own PM2 log is not copied: it writes logs/system itself). */
const PM2_FILES = {
  "game-server-out.log": "game", "game-server-error.log": "game",
  "site-3000-out.log": "site", "site-3000-error.log": "site",
  "proxy-out.log": "site", "proxy-error.log": "site",
};

/** Windows event logs and the event ids worth reading. */
const WINDOWS = [
  { log: "Security", ids: [4625, 4720, 4722, 4724, 4726, 4728, 4732, 4740, 4756, 1102, 4697, 4698, 4719] },
  { log: "Microsoft-Windows-TerminalServices-LocalSessionManager/Operational", ids: [21, 23, 24, 25] },
  { log: "Microsoft-Windows-Windows Defender/Operational", ids: [1006, 1007, 1008, 1015, 1116, 1117, 1118, 1119, 5001, 5004, 5007, 5010, 5012] },
  { log: "Microsoft-Windows-Windows Firewall With Advanced Security/Firewall", ids: [2003, 2006, 2033, 2051, 2052, 2097, 2099] },
  { log: "System", ids: [41, 1074, 6008, 7031, 7034, 7045] },
];

function clampInt(raw, fallback, lo, hi) {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}
const nowSec = () => Math.floor(Date.now() / 1000);
const day = (d = new Date()) => d.toISOString().slice(0, 10);
const oneLine = (s) => String(s ?? "").replace(/[\r\n\t]+/g, " ").trim();

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

let state = { records: {}, offsets: {}, guardOffset: -1, restarts: {}, down: {}, rdpHour: null, alerts: {}, cpuHigh: 0, cleanedDay: "" };
function loadState() {
  try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) }; } catch { /* first run */ }
}
function saveState() {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const tmp = STATE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, STATE_FILE);
}

/* ------------------------------------------------------------------ */
/* Logs                                                                */
/* ------------------------------------------------------------------ */

const buffered = new Map(); // category -> lines (flushed at the end of a pass)
function log(category, line) {
  if (!buffered.has(category)) buffered.set(category, []);
  buffered.get(category).push(`${new Date().toISOString()} ${oneLine(line)}`);
}
function logRaw(category, lines) {
  if (!lines.length) return;
  if (!buffered.has(category)) buffered.set(category, []);
  buffered.get(category).push(...lines);
}
function flushLogs() {
  const today = day();
  for (const [category, lines] of buffered) {
    if (!lines.length) continue;
    const dir = path.join(LOGS, category);
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `${today}.log`), lines.join("\n") + "\n");
  }
  buffered.clear();
}

/** Daily files older than KEEP_DAYS go, once a day. */
function cleanOldLogs() {
  const today = day();
  if (state.cleanedDay === today) return;
  state.cleanedDay = today;
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const category of CATEGORIES) {
    const dir = path.join(LOGS, category);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const m = name.match(/^(\d{4}-\d{2}-\d{2})\.log$/);
      if (m && m[1] < cutoff) fs.rmSync(path.join(dir, name), { force: true });
    }
  }
}

/** New lines of the PM2 logs -> logs/game, logs/site. */
function copyPm2Logs() {
  for (const [name, category] of Object.entries(PM2_FILES)) {
    const file = path.join(PM2_LOGS, name);
    let size;
    try { size = fs.statSync(file).size; } catch { continue; }
    let from = state.offsets[name] ?? size; // @note first run: start at the end, the old content is history
    if (size < from) from = 0; // @note truncated or rotated
    if (size > from) {
      const length = Math.min(size - from, 8 * 1024 * 1024);
      const fd = fs.openSync(file, "r");
      const chunk = Buffer.alloc(length);
      try { fs.readSync(fd, chunk, 0, length, from); } finally { fs.closeSync(fd); }
      const text = chunk.toString("utf8");
      const cut = text.lastIndexOf("\n");
      if (cut >= 0) {
        const prefix = name.startsWith("proxy") ? "[proxy] " : name.includes("error") ? "[error] " : "";
        logRaw(category, text.slice(0, cut).split("\n").filter(Boolean).map((l) => prefix + l.replace(/\r$/, "")));
        from += Buffer.byteLength(text.slice(0, cut + 1));
        if (name === "proxy-out.log") countProxySignals(text.slice(0, cut));
      }
    }
    state.offsets[name] = from;
    // Copied already: keep PM2's own file small (PM2 keeps appending to it)
    if (from >= size && size > PM2_LOG_LIMIT) {
      try { fs.truncateSync(file, 0); state.offsets[name] = 0; log("system", `pm2 log ${name} emptied after copying (${Math.round(size / 1048576)} MB)`); }
      catch (e) { log("system", `pm2 log ${name} could not be emptied: ${e.message}`); }
    }
  }
}

let proxyTlsErrors = 0;
function countProxySignals(text) {
  proxyTlsErrors += (text.match(/TLS handshake error/g) ?? []).length;
}

/* ------------------------------------------------------------------ */
/* Database                                                            */
/* ------------------------------------------------------------------ */

let pool = null;
function db() {
  pool ??= mysql.createPool({
    host: process.env.GAME_DB_HOST || "127.0.0.1",
    port: Number(process.env.GAME_DB_PORT || 3306),
    user: process.env.GAME_DB_USER || "root",
    password: process.env.GAME_DB_PASSWORD || "",
    database: process.env.GAME_DB_NAME || "oldgrowtopia",
    connectionLimit: 2,
  });
  return pool;
}
let schemaReady = false;
async function ensureSchema() {
  if (schemaReady) return;
  await db().query("CREATE TABLE IF NOT EXISTS ops_metrics (at BIGINT NOT NULL, kind VARCHAR(40) NOT NULL, value DOUBLE NOT NULL, PRIMARY KEY (at, kind), INDEX(kind, at))");
  await db().query("CREATE TABLE IF NOT EXISTS ops_status (name VARCHAR(32) NOT NULL PRIMARY KEY, value MEDIUMTEXT NOT NULL, updated_at BIGINT NOT NULL)");
  schemaReady = true;
}

/** Events waiting for the database (kept across a database outage, at most 2000). */
const pending = [];
/**
 * A security event on /panel/admin/security.
 *   severity HIGH = possible breach, MEDIUM = attack or needs a look, INFO = audit trail
 *   critical = also listed under Critical operations
 *   update  = the same key may be rewritten (hourly summaries)
 */
function event({ key, source = "vps", kind, severity = "MEDIUM", critical = false, actor = "", detail, at = nowSec(), update = false, ip = null }) {
  const address = normalizeIp(ip), suffix = address ? ` [network ip=${address}]` : "";
  pending.push({ key: String(key).slice(0, 64), source, kind, severity, critical: critical ? 1 : 0, actor: oneLine(actor).slice(0, 64), detail: oneLine(detail).slice(0, 768 - suffix.length) + suffix, at, update });
  if (pending.length > 2000) pending.splice(0, pending.length - 2000);
}
async function flushEvents() {
  while (pending.length) {
    const e = pending[0];
    await db().execute(
      `INSERT INTO security_events(event_key,source,kind,severity,critical,actor,detail,high_confidence,occurred_at) VALUES(?,?,?,?,?,?,?,0,?)
       ON DUPLICATE KEY UPDATE detail=IF(?, VALUES(detail), detail)`,
      [e.key, e.source, e.kind, e.severity, e.critical, e.actor, e.detail, e.at, e.update ? 1 : 0],
    );
    pending.shift();
  }
}

const metrics = new Map();
function metric(kind, value) { metrics.set(kind, (metrics.get(kind) ?? 0) + value); }
function gauge(kind, value) { metrics.set(kind, value); }
async function flushMetrics() {
  const at = Math.floor(Date.now() / 60_000) * 60;
  for (const [kind, value] of metrics) {
    if (!Number.isFinite(value)) continue;
    await db().execute("INSERT INTO ops_metrics(at,kind,value) VALUES(?,?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)", [at, kind.slice(0, 40), value]);
  }
  metrics.clear();
  // 30 days of minutes is plenty for the charts
  if (new Date().getUTCMinutes() === 7) await db().execute("DELETE FROM ops_metrics WHERE at < ?", [nowSec() - 30 * 86400]);
}
async function setStatus(name, value) {
  await db().execute("INSERT INTO ops_status(name,value,updated_at) VALUES(?,?,?) ON DUPLICATE KEY UPDATE value=VALUES(value),updated_at=VALUES(updated_at)", [name, JSON.stringify(value), nowSec()]);
}

/* ------------------------------------------------------------------ */
/* Windows events                                                      */
/* ------------------------------------------------------------------ */

const unxml = (s) => String(s ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function parseEvents(xml) {
  const out = [];
  for (const chunk of xml.split("</Event>")) {
    const id = chunk.match(/<EventID[^>]*>(\d+)<\/EventID>/);
    const record = chunk.match(/<EventRecordID>(\d+)<\/EventRecordID>/);
    if (!id || !record) continue;
    const data = {};
    for (const m of chunk.matchAll(/<Data Name='([^']+)'>([^<]*)<\/Data>/g)) data[m[1]] = unxml(m[2]);
    for (const m of chunk.matchAll(/<(User|Address|SessionID|Reason|Param1|param1|param2)>([^<]*)<\/\1>/g)) data[m[1]] ??= unxml(m[2]);
    const plain = [...chunk.matchAll(/<Data>([^<]*)<\/Data>/g)].map((m) => unxml(m[1]));
    const time = chunk.match(/<TimeCreated SystemTime='([^']+)'/)?.[1];
    out.push({ id: Number(id[1]), record: Number(record[1]), at: time ? Math.floor(Date.parse(time) / 1000) : nowSec(), data, plain });
  }
  return out;
}
async function wevt(args) {
  const { stdout } = await exec("wevtutil.exe", args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 50_000 });
  return stdout;
}
async function newestRecord(log) {
  return parseEvents(await wevt(["qe", log, "/c:1", "/rd:true", "/f:xml"]))[0]?.record ?? 0;
}
async function readNew({ log, ids }) {
  let last = state.records[log];
  if (last == null) { state.records[log] = await newestRecord(log); return []; } // @note start from now
  const query = `*[System[EventRecordID>${last} and (${ids.map((i) => `EventID=${i}`).join(" or ")})]]`;
  const events = parseEvents(await wevt(["qe", log, `/q:${query}`, "/c:5000", "/f:xml"]));
  if (events.length) state.records[log] = Math.max(last, ...events.map((e) => e.record));
  else {
    const newest = await newestRecord(log);
    if (newest < last) state.records[log] = newest; // @note the log was cleared or recreated
  }
  return events.sort((a, b) => a.record - b.record);
}

/** The owner's addresses: the RDP guard's allow list (script + allow.txt). */
function knownAddresses() {
  const out = new Set();
  try {
    const script = fs.readFileSync(path.join(GUARD_DIR, "rdp-guard.ps1"), "utf8");
    const line = script.match(/\$Allow\s*=\s*@\(([^)]*)\)/);
    for (const m of (line?.[1] ?? "").matchAll(/'([0-9a-fA-F:.]+)'/g)) out.add(m[1]);
  } catch { /* guard not installed */ }
  try { for (const l of fs.readFileSync(path.join(GUARD_DIR, "allow.txt"), "utf8").split(/\r?\n/)) if (l.trim()) out.add(l.trim()); } catch { /* none */ }
  return out;
}

const rdpFailures = new Map(); // ip -> { n, users:Set } in this pass
function handleSecurity(e, known) {
  const d = e.data;
  switch (e.id) {
    case 4625: {
      const ip = d.IpAddress || "-";
      const entry = rdpFailures.get(ip) ?? { n: 0, users: new Set() };
      entry.n++; if (d.TargetUserName) entry.users.add(d.TargetUserName);
      rdpFailures.set(ip, entry);
      return;
    }
    case 1102:
      log("vps", `[Security 1102] the security log was CLEARED by ${d.SubjectUserName || "?"}`);
      return event({ key: `vps:sec:${e.record}`, kind: "VPS_SECURITY_LOG_CLEARED", severity: "HIGH", critical: true, actor: d.SubjectUserName, at: e.at,
        detail: `The Windows Security log was cleared (account ${d.SubjectUserName || "?"}). Attackers do this to hide their tracks.` });
    case 4720: case 4722: case 4724: case 4726: case 4728: case 4732: case 4756: {
      const what = { 4720: "a user account was created", 4722: "a user account was enabled", 4724: "a password reset was attempted", 4726: "a user account was deleted",
        4728: "a member was added to a global security group", 4732: "a member was added to a local security group", 4756: "a member was added to a universal security group" }[e.id];
      log("vps", `[Security ${e.id}] ${what}: target=${d.TargetUserName || d.MemberName || d.MemberSid || "?"} by=${d.SubjectUserName || "?"}`);
      return event({ key: `vps:sec:${e.record}`, kind: "VPS_ACCOUNT_CHANGED", severity: "HIGH", critical: true, actor: d.SubjectUserName, at: e.at,
        detail: `${what} (target ${d.TargetUserName || d.MemberName || d.MemberSid || "?"}${d.TargetDomainName ? ", group/domain " + d.TargetDomainName : ""}) by ${d.SubjectUserName || "?"}.` });
    }
    case 4740:
      log("vps", `[Security 4740] account locked out: ${d.TargetUserName}`);
      return event({ key: `vps:sec:${e.record}`, kind: "VPS_ACCOUNT_LOCKED", severity: "MEDIUM", actor: d.TargetUserName, at: e.at, detail: `Account ${d.TargetUserName} was locked out after failed logons.` });
    case 4697: case 4698:
      log("vps", `[Security ${e.id}] ${e.id === 4697 ? "service installed" : "scheduled task created"}: ${d.ServiceName || d.TaskName || "?"} by ${d.SubjectUserName || "?"}`);
      return event({ key: `vps:sec:${e.record}`, kind: e.id === 4697 ? "VPS_SERVICE_INSTALLED" : "VPS_TASK_CREATED", severity: "HIGH", critical: true, actor: d.SubjectUserName, at: e.at,
        detail: `${e.id === 4697 ? "A service was installed" : "A scheduled task was created"}: ${d.ServiceName || d.TaskName || "?"} ${d.ServiceFileName ? "(" + d.ServiceFileName + ")" : ""} by ${d.SubjectUserName || "?"}. Unknown ones are a common way to stay on a hacked machine.` });
    case 4719:
      log("vps", `[Security 4719] audit policy changed by ${d.SubjectUserName || "?"}`);
      return event({ key: `vps:sec:${e.record}`, kind: "VPS_AUDIT_POLICY_CHANGED", severity: "HIGH", critical: true, actor: d.SubjectUserName, at: e.at, detail: `The Windows audit policy was changed by ${d.SubjectUserName || "?"}.` });
  }
}
function handleSessions(e, known) {
  const address = e.data.Address || "";
  const user = e.data.User || "?";
  const words = { 21: "logged on", 23: "logged off", 24: "disconnected", 25: "reconnected" };
  log("vps", `[RDP ${e.id}] ${user} ${words[e.id]} from ${address || "local"}`);
  if (e.id !== 21 && e.id !== 25) return;
  const local = !/^[0-9a-fA-F:.]+$/.test(address);
  if (local) return;
  const isKnown = known.has(address);
  event({ key: `vps:rdp:${e.record}`, kind: isKnown ? "VPS_RDP_LOGIN" : "VPS_RDP_LOGIN_NEW_ADDRESS", severity: isKnown ? "INFO" : "HIGH", critical: true, actor: user, at: e.at, ip: address,
    detail: isKnown ? `Remote Desktop ${words[e.id]}: ${user} from ${address} (a known address).`
      : `Remote Desktop ${words[e.id]}: ${user} from ${address}, an address never used before. If this was not you, change the password at once.` });
}
function handleDefender(e) {
  const d = e.data;
  const threat = d["Threat Name"] || d["Threat ID"] || "";
  if ([1006, 1007, 1008, 1015, 1116, 1117, 1118, 1119].includes(e.id)) {
    log("vps", `[Defender ${e.id}] threat=${threat} path=${d.Path || "?"} action=${d["Action Name"] || "?"}`);
    return event({ key: `vps:def:${e.record}`, kind: "VPS_MALWARE_DETECTED", severity: "HIGH", critical: true, at: e.at,
      detail: `Microsoft Defender ${e.id === 1117 ? "acted on" : "found"} ${threat || "a threat"} at ${d.Path || "?"}${d["Action Name"] ? " (" + d["Action Name"] + ")" : ""}.` });
  }
  if ([5001, 5004, 5010, 5012].includes(e.id)) {
    log("vps", `[Defender ${e.id}] protection weakened`);
    return event({ key: `vps:def:${e.record}`, kind: "VPS_DEFENDER_WEAKENED", severity: "HIGH", critical: true, at: e.at,
      detail: { 5001: "Real-time protection was turned OFF.", 5004: "Real-time protection settings changed.", 5010: "Spyware scanning was turned off.", 5012: "Virus scanning was turned off." }[e.id] });
  }
  log("vps", `[Defender ${e.id}] setting changed: ${d["New Value"] || d["Old Value"] || ""}`);
}
function handleFirewall(e) {
  const rule = e.data.RuleName || "";
  if (rule.startsWith("OldGrowtopia RDP guard")) return; // @note the guard updates its own rules every minute
  const what = { 2003: "a firewall profile setting changed", 2006: "a rule was deleted", 2033: "all rules were deleted", 2051: "a rule was deleted", 2052: "a rule was deleted", 2097: "a rule was added", 2099: "a rule was changed" }[e.id] ?? "changed";
  log("vps", `[Firewall ${e.id}] ${what}: ${rule || e.data.SettingType || ""} app=${e.data.ApplicationPath || "-"} ports=${e.data.LocalPorts || "-"}`);
  event({ key: `vps:fw:${e.record}`, kind: "VPS_FIREWALL_CHANGED", severity: "MEDIUM", critical: true, at: e.at,
    detail: `Windows Firewall: ${what}${rule ? ` - "${rule}"` : ""}${e.data.LocalPorts && e.data.LocalPorts !== "*" ? ` (ports ${e.data.LocalPorts})` : ""}.` });
}
function handleSystem(e) {
  const p = e.plain.length ? e.plain : Object.values(e.data); // @note System events name their fields param1, param2...
  switch (e.id) {
    case 41: case 6008:
      log("system", `[System ${e.id}] the server stopped unexpectedly`);
      return event({ key: `sys:${e.record}`, source: "system", kind: "SYSTEM_UNEXPECTED_SHUTDOWN", severity: "HIGH", critical: true, at: e.at, detail: "The VPS restarted without a clean shutdown (power loss or crash)." });
    case 1074:
      log("system", `[System 1074] restart/shutdown requested: ${p.slice(0, 7).join(" | ")}`);
      return event({ key: `sys:${e.record}`, source: "system", kind: "SYSTEM_RESTART", severity: "INFO", critical: true, at: e.at, detail: `Restart/shutdown requested by ${p[0] || "?"} (${p[2] || p[1] || ""}).` });
    case 7031: case 7034:
      log("system", `[System ${e.id}] service crashed: ${p[0] || e.data.param1 || "?"}`);
      return event({ key: `sys:${e.record}`, source: "system", kind: "SYSTEM_SERVICE_CRASHED", severity: "MEDIUM", at: e.at, detail: `Windows service "${p[0] || e.data.param1 || "?"}" stopped unexpectedly.` });
    case 7045:
      log("vps", `[System 7045] service installed: ${e.data.ServiceName || p[0] || "?"} -> ${e.data.ImagePath || p[1] || "?"}`);
      return event({ key: `sys:${e.record}`, kind: "VPS_SERVICE_INSTALLED", severity: "HIGH", critical: true, actor: e.data.AccountName || "", at: e.at,
        detail: `A new Windows service was installed: ${e.data.ServiceName || p[0] || "?"} (${e.data.ImagePath || p[1] || "?"}). Unknown services are a common way to stay on a hacked machine.` });
  }
}

/** The RDP guard's new blocks (guard.log) -> events. */
function readGuard() {
  const file = path.join(GUARD_DIR, "guard.log");
  let size;
  try { size = fs.statSync(file).size; } catch { return; }
  if (state.guardOffset < 0 || size < state.guardOffset) state.guardOffset = state.guardOffset < 0 ? size : 0;
  if (size === state.guardOffset) return;
  const fd = fs.openSync(file, "r");
  const chunk = Buffer.alloc(size - state.guardOffset);
  try { fs.readSync(fd, chunk, 0, chunk.length, state.guardOffset); } finally { fs.closeSync(fd); }
  state.guardOffset = size;
  for (const line of chunk.toString("ascii").split(/\r?\n/)) {
    const m = line.match(/^(\S+) blocked (\S+) after (\d+) failures/);
    if (!m) continue;
    log("vps", `[guard] Remote Desktop blocked for ${m[2]} after ${m[3]} failed logons`);
    metric("rdp_blocked_new", 1);
    event({ key: `vps:block:${m[2]}`, kind: "VPS_IP_BLOCKED", severity: "INFO", at: Math.floor(Date.parse(m[1]) / 1000) || nowSec(), ip: m[2],
      detail: `Remote Desktop blocked for ${m[2]} after ${m[3]} failed logons in 10 minutes (RDP guard). Players behind it can still play.` });
  }
}

function summarizeRdp() {
  let total = 0;
  for (const [ip, { n, users }] of rdpFailures) {
    total += n;
    log("vps", `[Security 4625] ${n} failed logon${n === 1 ? "" : "s"} from ${ip} (accounts: ${[...users].slice(0, 6).join(", ")})`);
  }
  metric("rdp_failed", total);
  // One rolling summary per hour on the Security page
  const hour = Math.floor(Date.now() / 3_600_000);
  if (!state.rdpHour || state.rdpHour.hour !== hour) state.rdpHour = { hour, total: 0, ips: {} };
  state.rdpHour.total += total;
  for (const [ip, { n }] of rdpFailures) state.rdpHour.ips[ip] = (state.rdpHour.ips[ip] ?? 0) + n;
  // Keep every observed source visible, not only the top five in the hourly summary.
  // Event 4625 alone does not prove RDP: other Windows authentication paths use it too.
  for (const [ip, { users }] of rdpFailures) {
    if (!normalizeIp(ip)) continue;
    event({ key: `vps:auth:${hour}:${ip}`, kind: "VPS_AUTH_FAILURES", severity: "MEDIUM", at: hour * 3600, update: true, ip,
      detail: `${state.rdpHour.ips[ip]} failed Windows logons this hour from ${ip}. Accounts in the latest sample: ${[...users].slice(0, 6).map(oneLine).join(", ") || "unknown"}. Failed authentication does not mean access was obtained; event 4625 alone does not identify the service.` });
  }
  if (state.rdpHour.total > 0) {
    const top = Object.entries(state.rdpHour.ips).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([ip, n]) => `${ip} (${n})`).join(", ");
    const n = state.rdpHour.total, k = Object.keys(state.rdpHour.ips).length;
    event({ key: `vps:rdpattack:${hour}`, kind: "VPS_RDP_ATTACK", severity: n >= 100 ? "MEDIUM" : "INFO", at: hour * 3600, update: true,
      detail: `${n} failed Remote Desktop logon${n === 1 ? "" : "s"} this hour from ${k} address${k === 1 ? "" : "es"}. Most: ${top}.` });
  }
  rdpFailures.clear();
}

/* ------------------------------------------------------------------ */
/* Processes and resources                                             */
/* ------------------------------------------------------------------ */

async function pm2List() {
  const { stdout } = await exec(process.execPath, [PM2_CLI, "jlist"], { windowsHide: true, timeout: 30_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PM2_HOME } });
  return JSON.parse(stdout.slice(stdout.indexOf("[")));
}
async function watchProcesses() {
  const list = await pm2List();
  const out = [];
  for (const p of list) {
    const name = p.name, status = p.pm2_env?.status ?? "unknown", restarts = Number(p.pm2_env?.restart_time ?? 0);
    out.push({ name, status, restarts, cpu: p.monit?.cpu ?? 0, memoryMb: Math.round((p.monit?.memory ?? 0) / 1048576), uptimeSince: p.pm2_env?.pm_uptime ?? 0 });
    gauge(`proc_mem_${name}`, Math.round((p.monit?.memory ?? 0) / 1048576));
    gauge(`proc_cpu_${name}`, p.monit?.cpu ?? 0);
    const before = state.restarts[name];
    if (before != null && restarts > before) {
      log("system", `[pm2] ${name} restarted (${restarts - before} time${restarts - before === 1 ? "" : "s"}, total ${restarts})`);
      event({ key: `sys:restart:${name}:${restarts}`, source: "system", kind: "SYSTEM_PROCESS_RESTART", severity: restarts - before >= 3 ? "HIGH" : "MEDIUM",
        detail: `${name} restarted ${restarts - before} time(s) since the last check (total ${restarts}). A crash loop would show here.` });
    }
    state.restarts[name] = restarts;
    const down = status !== "online";
    if (down && !state.down[name]) {
      log("system", `[pm2] ${name} is ${status}`);
      event({ key: `sys:down:${name}:${nowSec()}`, source: "system", kind: "SYSTEM_PROCESS_DOWN", severity: "HIGH", critical: true, detail: `${name} is ${status}.` });
    } else if (!down && state.down[name]) log("system", `[pm2] ${name} is back online`);
    state.down[name] = down;
  }
  return out;
}

let cpuPrev = null;
function cpuPercent() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) { for (const t of Object.values(c.times)) total += t; idle += c.times.idle; }
  const prev = cpuPrev; cpuPrev = { idle, total };
  if (!prev || total === prev.total) return 0;
  return Math.round(100 * (1 - (idle - prev.idle) / (total - prev.total)));
}
function oncePer(key, seconds) {
  const last = state.alerts[key] ?? 0;
  if (nowSec() - last < seconds) return false;
  state.alerts[key] = nowSec();
  return true;
}
function watchResources() {
  const cpu = cpuPercent();
  const memUsed = Math.round(100 * (1 - os.freemem() / os.totalmem()));
  let diskFreeGb = null, diskTotalGb = null;
  try { const s = fs.statfsSync("C:\\"); diskFreeGb = +(s.bavail * s.bsize / 1073741824).toFixed(1); diskTotalGb = +(s.blocks * s.bsize / 1073741824).toFixed(1); } catch { /* unsupported */ }
  gauge("cpu", cpu); gauge("mem", memUsed); if (diskFreeGb != null) gauge("disk_free_gb", diskFreeGb);
  state.cpuHigh = cpu >= 95 ? state.cpuHigh + 1 : 0;
  if (state.cpuHigh >= 5 && oncePer("cpu", 3600)) {
    log("system", `[resources] CPU at ${cpu}% for 5 minutes`);
    event({ key: `sys:cpu:${Math.floor(Date.now() / 3_600_000)}`, source: "system", kind: "SYSTEM_CPU_HIGH", severity: "MEDIUM", detail: `CPU has been at ${cpu}% or more for 5 minutes. Players may feel lag.` });
  }
  if (memUsed >= 92 && oncePer("mem", 3600)) {
    log("system", `[resources] memory ${memUsed}% used`);
    event({ key: `sys:mem:${Math.floor(Date.now() / 3_600_000)}`, source: "system", kind: "SYSTEM_MEMORY_HIGH", severity: "MEDIUM", detail: `Memory is ${memUsed}% used.` });
  }
  if (diskFreeGb != null && diskFreeGb < 3 && oncePer("disk", 86400)) {
    log("system", `[resources] only ${diskFreeGb} GB free on C:`);
    event({ key: `sys:disk:${day()}`, source: "system", kind: "SYSTEM_DISK_LOW", severity: "HIGH", critical: true, detail: `Only ${diskFreeGb} GB free on drive C:. Saves and backups fail when it fills up.` });
  }
  return { cpu, memUsed, memTotalGb: +(os.totalmem() / 1073741824).toFixed(1), diskFreeGb, diskTotalGb, uptimeHours: Math.round(os.uptime() / 3600) };
}

/** The VPS's protection switches - every 10 minutes (PowerShell is slow to start). */
let protection = null, protectionAt = 0;
async function readProtection() {
  if (protection && Date.now() - protectionAt < 600_000) return protection;
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    "$m=Get-MpComputerStatus",
    "$fw=Get-NetFirewallProfile | ForEach-Object { [ordered]@{name=$_.Name; on=[bool]$_.Enabled} }",
    "$t=Get-ScheduledTask -TaskName 'OldGrowtopia RDP guard'",
    "$rdp=Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp'",
    "$ts=Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server'",
    "[ordered]@{ defender=[ordered]@{ realtime=[bool]$m.RealTimeProtectionEnabled; antivirus=[bool]$m.AntivirusEnabled; tamper=[bool]$m.IsTamperProtected; signaturesAgeDays=$m.AntivirusSignatureAge };",
    "  firewall=@($fw); guard=[ordered]@{ installed=[bool]$t; state=\"$($t.State)\" }; rdp=[ordered]@{ enabled=($ts.fDenyTSConnections -eq 0); nla=($rdp.UserAuthentication -eq 1); port=$rdp.PortNumber } } | ConvertTo-Json -Depth 4 -Compress",
  ].join("\n");
  const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 60_000 });
  protection = JSON.parse(stdout.trim());
  protectionAt = Date.now();
  return protection;
}

/* ------------------------------------------------------------------ */
/* One pass                                                            */
/* ------------------------------------------------------------------ */

let running = false;
let geoUpdateRunning = false;
/** A separate capped process refreshes the offline database; never delays a monitoring pass. */
function maintainGeoDatabase() {
  if (geoUpdateRunning || nowSec() - (state.geoCheckedAt ?? 0) < 86400) return;
  state.geoCheckedAt = nowSec();
  const dir = process.env.GEO_DIR || path.join(root, "data", "geo");
  try {
    const pointer = JSON.parse(fs.readFileSync(path.join(dir, "current.json"), "utf8"));
    if (pointer.format === 2 && pointer.month === new Date().toISOString().slice(0, 7)) return;
  } catch { /* install missing data */ }
  geoUpdateRunning = true;
  void exec(process.execPath, ["--max-old-space-size=238", path.join(root, "scripts", "geoip-update.mjs")], {
    cwd: root, windowsHide: true, timeout: 30 * 60_000, maxBuffer: 1024 * 1024,
    env: { ...process.env, GEO_DIR: dir },
  }).then(() => log("system", "[geoip] offline database refreshed"), () => log("system", "[geoip] refresh failed; keeping the previous generation; retry within 24 hours"))
    .finally(() => { geoUpdateRunning = false; });
}
async function pass() {
  if (running) return;
  running = true;
  const errors = [];
  const step = async (name, fn) => { try { return await fn(); } catch (e) { errors.push(`${name}: ${e.message}`); log("system", `[ops-monitor] ${name} failed: ${e.message}`); return null; } };
  try {
    const known = knownAddresses();
    for (const source of WINDOWS) {
      const events = await step(source.log, () => readNew(source));
      for (const e of events ?? []) {
        if (source.log === "Security") handleSecurity(e, known);
        else if (source.log.includes("LocalSessionManager")) handleSessions(e, known);
        else if (source.log.includes("Defender")) handleDefender(e);
        else if (source.log.includes("Firewall")) handleFirewall(e);
        else handleSystem(e);
      }
    }
    summarizeRdp();
    await step("rdp guard", () => readGuard());
    await step("pm2 logs", () => copyPm2Logs());
    gauge("proxy_tls_errors", proxyTlsErrors); proxyTlsErrors = 0;
    const processes = await step("pm2", () => watchProcesses());
    const resources = await step("resources", () => watchResources());
    const shield = await step("protection", () => readProtection());
    let blocked = 0;
    try { blocked = fs.readFileSync(path.join(GUARD_DIR, "blocked.txt"), "ascii").split(/\r?\n/).filter(Boolean).length; } catch { /* none yet */ }
    gauge("rdp_blocked_total", blocked);
    await step("database", async () => {
      await ensureSchema();
      await flushEvents();
      await flushMetrics();
      await setStatus("vps", { protection: shield, blockedAddresses: blocked, knownAddresses: [...known] });
      await setStatus("resources", resources);
      await setStatus("processes", processes);
      await setStatus("monitor", { at: nowSec(), errors, logDays: KEEP_DAYS, pid: process.pid });
    });
    await step("cleanup", () => cleanOldLogs());
    if (!process.argv.includes("--once")) maintainGeoDatabase();
  } finally {
    try { flushLogs(); } catch (e) { console.error("[ops-monitor] logs:", e.message); }
    try { saveState(); } catch (e) { console.error("[ops-monitor] state:", e.message); }
    running = false;
  }
}

loadState();
if (process.argv.includes("--once")) {
  await pass();
  await pool?.end();
} else {
  console.log(`[ops-monitor] watching; logs in ${LOGS} (${KEEP_DAYS} days)`);
  await pass();
  const timer = setInterval(() => void pass(), INTERVAL_MS);
  const stop = async () => { clearInterval(timer); while (running) await new Promise((r) => setTimeout(r, 200)); saveState(); await pool?.end().catch(() => {}); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.on("message", (m) => { if (m === "shutdown") void stop(); });
}
