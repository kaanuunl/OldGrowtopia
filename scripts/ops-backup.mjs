/**
 * OPS BACKUP - automatic backups and rollback (PM2 app "ops-backup").
 *
 *   node scripts/ops-backup.mjs          runs forever
 *   node scripts/ops-backup.mjs --once   one backup now, then exits
 *   node scripts/ops-backup.mjs --requests   handles waiting panel requests, then exits
 *
 * BACKUP - online and consistent, nothing is stopped:
 *   game.sql.gz   the game database: mariadb-dump --single-transaction --hex-blob
 *                 (one InnoDB snapshot; blobs stay binary-safe). The audit tables
 *                 (security_events, ops_metrics, ops_status) go to ops.sql.gz and
 *                 are never restored, so a rollback cannot erase the audit trail.
 *   site.db.gz    the site database through SQLite's online backup API, integrity-checked
 *   config/       .env, .env.local, ecosystem.config.cjs, server/server_data.php
 *   vps/          firewall policy, the project's scheduled tasks, the PM2 process list
 *   manifest.json kind, time, size and SHA-256 of every file; the running game build
 *                 (stored once per version in builds/) and the site build folder
 * Every OPS_BACKUP_HOURS (3) hours on the clock, and whenever the founder asks
 * from /panel/admin/backups. Kept: everything from the last 48 hours, the newest
 * per day for 14 days and per week for 8 weeks; pre-restore backups 30 days.
 * The folder is readable by Administrators and SYSTEM only.
 *
 * ROLLBACK - the founder panel (password asked again) writes a request signed
 * with AUTH_SECRET into data/backups/requests/. The signature and age are
 * checked, a "pre-restore" backup is taken first (so a rollback can itself be
 * rolled back), then the chosen parts are restored:
 *   game       game server stopped (it saves every player), database replaced, started, ENet hello
 *   site       site stopped, database file replaced, every session ended, started, HTTP checked
 *   gamebuild  the game server build the backup was taken with
 *   sitebuild  the site build folder the backup was taken with
 * A failed database step puts the pre-restore copy back. Progress is written
 * to data/backups/results/<id>.json; requests and outcomes are critical events
 * in the Security Center.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DatabaseSync, backup as sqliteBackup } from "node:sqlite";
import mysql from "mysql2/promise";
import { activeSiteBuild, assertSameSiteBuild } from "./backup-site-build.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST = process.env.OPS_BACKUP_TEST === "1"; // tests: no PM2, no Windows exports, no ACL changes
const BACKUPS = process.env.OPS_BACKUP_DIR || path.join(root, "data", "backups");
const SETS = path.join(BACKUPS, "auto");
const BUILDS = path.join(BACKUPS, "builds");
const REQUESTS = path.join(BACKUPS, "requests");
const RESULTS = path.join(BACKUPS, "results");
const PRIVATE_TMP = path.join(BACKUPS, ".tmp");
const STATE_FILE = path.join(BACKUPS, "state.json");
const LOGS = process.env.OPS_LOGS_DIR || path.join(root, "logs");
const MARIADB_BIN = path.join(root, ".tools", "mariadb", "mariadb-11.4.13-winx64", "bin");
const PM2_HOME = path.join(root, ".cache", "vps-setup", "pm2");
const PM2_CLI = path.join(root, ".tools", "process-manager", "node_modules", "pm2", "bin", "pm2");
const GAME_EXE = process.env.OPS_GAME_EXE || path.join(root, "server", "main.exe");
const EVERY_MS = clampInt(process.env.OPS_BACKUP_HOURS, 3, 1, 24) * 3600_000;
const MIN_FREE_BYTES = 2 * 1024 ** 3;
const REQUEST_MAX_AGE_MS = 10 * 60_000;
const AUDIT_TABLES = ["security_events", "ops_metrics", "ops_status"];
const PARTS = ["game", "site", "gamebuild", "sitebuild"];
const SET_ID = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-(auto|manual|pre-restore)$/;
const REQUEST_ID = /^\d{13}-[0-9a-f]{16}$/;
const HOUR = 3600_000, DAY = 24 * HOUR;

function clampInt(raw, fallback, lo, hi) {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const oneLine = (s) => String(s ?? "").replace(/[\r\n\t]+/g, " ").trim();

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

/** PM2 hands the stack's .env values over; a manual run reads the files. */
function loadEnv() {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}
loadEnv();

const dbConfig = () => {
  const database = process.env.GAME_DB_NAME || "oldgrowtopia";
  if (TEST && !database.endsWith("_test")) throw new Error("test runs only touch a *_test database");
  return {
    host: process.env.GAME_DB_HOST || "127.0.0.1",
    port: Number(process.env.GAME_DB_PORT || 3306),
    user: process.env.GAME_DB_USER || "",
    password: process.env.GAME_DB_PASSWORD || "",
    database,
  };
};

function siteDbPath() {
  if (process.env.OPS_SITE_DB) return process.env.OPS_SITE_DB;
  const url = process.env.DATABASE_URL || "";
  if (!url.startsWith("file:")) throw new Error("DATABASE_URL is not a SQLite file");
  return path.resolve(root, "prisma", url.slice(5).split("?")[0]);
}

/* ------------------------------------------------------------------ */
/* Logs, events, state                                                 */
/* ------------------------------------------------------------------ */

function log(line) {
  const text = `${new Date().toISOString()} [backup] ${oneLine(line)}`;
  console.log(text);
  try {
    const dir = path.join(LOGS, "system");
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `${new Date().toISOString().slice(0, 10)}.log`), text + "\n");
  } catch { /* the console line is enough */ }
}

let pool = null;
function db() {
  pool ??= mysql.createPool({ ...dbConfig(), connectionLimit: 1 });
  return pool;
}

/** A Security Center event; a database outage never stops a backup. */
async function event(kind, severity, detail, { critical = false, actor = "" } = {}) {
  try {
    await db().execute(
      `INSERT INTO security_events(event_key,source,kind,severity,critical,actor,detail,high_confidence,occurred_at) VALUES(?,?,?,?,?,?,?,0,?)`,
      [crypto.randomBytes(16).toString("hex"), "system", kind, severity, critical ? 1 : 0, oneLine(actor).slice(0, 64), oneLine(detail).slice(0, 768), Math.floor(Date.now() / 1000)],
    );
  } catch (error) { log(`event ${kind} not recorded: ${error.message}`); }
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(tmp, file);
}
const state = () => readJson(STATE_FILE, { lastAuto: 0, lastOk: 0, lastId: "", lastError: "", running: "" });
const saveState = (patch) => writeJson(STATE_FILE, { ...state(), ...patch, updatedAt: Date.now() });

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

/** Administrators and SYSTEM only; everything below inherits it. */
function restrict(dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (TEST || process.platform !== "win32") return;
  const r = spawnSync("icacls.exe", [dir, "/inheritance:r", "/grant:r", "*S-1-5-32-544:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F"], { stdio: "ignore", windowsHide: true });
  if (r.status !== 0) throw new Error(`could not restrict ${dir}`);
}

function sha256File(file) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) hash.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return hash.digest("hex");
}

async function gzipFile(from, to) {
  await pipeline(fs.createReadStream(from), zlib.createGzip({ level: 6 }), fs.createWriteStream(to, { flags: "wx" }));
}
async function gunzipFile(from, to) {
  await pipeline(fs.createReadStream(from), zlib.createGunzip(), fs.createWriteStream(to, { flags: "w" }));
}

function freeBytes(dir) {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return Infinity; }
}

/** A MariaDB client options file for one run (the password never reaches a command line). */
async function withClientOptions(fn) {
  restrict(PRIVATE_TMP);
  const file = path.join(PRIVATE_TMP, `client-${process.pid}-${crypto.randomBytes(6).toString("hex")}.cnf`);
  const c = dbConfig();
  const q = (v) => `"${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  fs.writeFileSync(file, `[client]\nhost=${q(c.host)}\nport=${c.port}\nuser=${q(c.user)}\npassword=${q(c.password)}\ndefault-character-set=utf8mb4\n`, { mode: 0o600 });
  try { return await fn(file, c); } finally { fs.rmSync(file, { force: true }); }
}

/** Runs a MariaDB tool with stdin/stdout streams; rejects on a non-zero exit. */
function runTool(tool, args, { input, output } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(MARIADB_BIN, tool), args, { stdio: [input ? "pipe" : "ignore", output ? "pipe" : "ignore", "pipe"], windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d) => { if (stderr.length < 4000) stderr += d; });
    const streams = [];
    if (input) streams.push(pipeline(...input, child.stdin));
    if (output) streams.push(pipeline(child.stdout, ...output));
    const exited = new Promise((res) => child.on("close", res));
    child.on("error", reject);
    Promise.all([exited, ...streams]).then(([code]) => {
      if (code === 0) resolve();
      else reject(new Error(`${tool} exit ${code}: ${oneLine(stderr).slice(0, 300)}`));
    }, (error) => { child.kill(); reject(error); });
  });
}

/** Passes bytes through, keeping the last few so the dump's trailer can be checked. */
function tailKeeper(keep = 256) {
  let tail = Buffer.alloc(0);
  const t = new Transform({
    transform(chunk, _enc, cb) { tail = Buffer.concat([tail, chunk]).subarray(-keep); cb(null, chunk); },
  });
  t.tail = () => tail.toString("utf8");
  return t;
}

/* ------------------------------------------------------------------ */
/* Backup                                                              */
/* ------------------------------------------------------------------ */

async function dumpGame(dir) {
  await withClientOptions(async (cnf, c) => {
    const common = [`--defaults-extra-file=${cnf}`, "--single-transaction", "--quick", "--hex-blob", "--skip-lock-tables", "--no-tablespaces"];
    const game = tailKeeper();
    await runTool("mariadb-dump.exe", [...common, ...AUDIT_TABLES.map((t) => `--ignore-table=${c.database}.${t}`), c.database],
      { output: [game, zlib.createGzip({ level: 6 }), fs.createWriteStream(path.join(dir, "game.sql.gz"), { flags: "wx" })] });
    if (!/-- Dump completed/.test(game.tail())) throw new Error("the game dump did not finish");
    const ops = tailKeeper();
    const present = (await db().query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?", [c.database]))[0].map((r) => r.t);
    const audit = AUDIT_TABLES.filter((t) => present.includes(t));
    if (audit.length) {
      await runTool("mariadb-dump.exe", [...common, c.database, ...audit],
        { output: [ops, zlib.createGzip({ level: 6 }), fs.createWriteStream(path.join(dir, "ops.sql.gz"), { flags: "wx" })] });
      if (!/-- Dump completed/.test(ops.tail())) throw new Error("the audit dump did not finish");
    }
  });
}

async function backupSite(dir) {
  const raw = path.join(dir, "site.db");
  const source = new DatabaseSync(siteDbPath(), { readOnly: true });
  try { await sqliteBackup(source, raw); } finally { source.close(); }
  const check = new DatabaseSync(raw);
  let users = 0;
  try {
    // The live database runs in WAL mode; the copy becomes one standalone file (the site turns WAL on again at start)
    check.exec("PRAGMA journal_mode = DELETE");
    const result = Object.values(check.prepare("PRAGMA integrity_check").get())[0];
    if (result !== "ok") throw new Error(`site database copy is damaged: ${result}`);
    users = check.prepare("SELECT COUNT(*) AS n FROM User").get().n;
  } finally { check.close(); }
  await gzipFile(raw, path.join(dir, "site.db.gz"));
  for (const name of [raw, `${raw}-wal`, `${raw}-shm`]) fs.rmSync(name, { force: true });
  return { users };
}

function copyConfig(dir) {
  for (const name of [".env", ".env.local", "ecosystem.config.cjs", "server/server_data.php"]) {
    const from = path.join(root, name);
    if (!fs.existsSync(from)) continue;
    const to = path.join(dir, "config", name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

function pm2(args, timeout = 90_000) {
  if (TEST) return "[]";
  const r = spawnSync(process.execPath, [PM2_CLI, ...args], { cwd: root, encoding: "utf8", timeout, windowsHide: true, env: { ...process.env, PM2_HOME } });
  if (r.status !== 0) throw new Error(`pm2 ${args[0]} failed: ${oneLine(r.stderr).slice(0, 200)}`);
  return r.stdout;
}

function exportVps(dir) {
  if (TEST || process.platform !== "win32") return [];
  const out = path.join(dir, "vps");
  fs.mkdirSync(out, { recursive: true });
  const done = [];
  if (spawnSync("netsh.exe", ["advfirewall", "export", path.join(out, "firewall.wfw")], { stdio: "ignore", windowsHide: true }).status === 0) done.push("firewall");
  const tasks = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "Get-ScheduledTask | Where-Object { $_.TaskName -like 'OldGrowtopia*' } | ForEach-Object { [pscustomobject]@{ name = $_.TaskName; xml = (Export-ScheduledTask -TaskName $_.TaskName -TaskPath $_.TaskPath) } } | ConvertTo-Json -Depth 3"],
    { encoding: "utf8", windowsHide: true, timeout: 60_000 });
  if (tasks.status === 0 && tasks.stdout.trim()) {
    for (const t of [JSON.parse(tasks.stdout)].flat()) fs.writeFileSync(path.join(out, `task-${String(t.name).replace(/[^A-Za-z0-9 _-]/g, "_")}.xml`), t.xml);
    done.push("tasks");
  }
  try {
    // Names, scripts and states only - the process environment holds secrets
    const list = JSON.parse(pm2(["jlist"])).map((p) => ({ name: p.name, status: p.pm2_env.status, script: p.pm2_env.pm_exec_path, cwd: p.pm2_env.pm_cwd, restarts: p.pm2_env.restart_time }));
    fs.writeFileSync(path.join(out, "pm2.json"), JSON.stringify(list, null, 2) + "\n");
    done.push("pm2");
  } catch { /* optional */ }
  return done;
}

/** The running game build, stored once per version. */
function keepGameBuild() {
  if (!fs.existsSync(GAME_EXE)) return null;
  const sha = sha256File(GAME_EXE);
  const file = `game-${sha.slice(0, 16)}.exe`;
  fs.mkdirSync(BUILDS, { recursive: true });
  const to = path.join(BUILDS, file);
  if (!fs.existsSync(to)) {
    fs.copyFileSync(GAME_EXE, `${to}.tmp`);
    if (sha256File(`${to}.tmp`) !== sha) throw new Error("game build copy differs");
    fs.renameSync(`${to}.tmp`, to);
  }
  return { file, sha256: sha, size: fs.statSync(to).size };
}

function siteBuild() {
  if (!TEST) return activeSiteBuild(root, JSON.parse(pm2(["jlist"])));
  // Isolated database tests deliberately have no live PM2 site or production build.
  const dir = (process.env.NEXT_DIST_DIR || ".next").replace(/^["']|["']$/g, "");
  let buildId = "";
  try { buildId = fs.readFileSync(path.join(root, dir, "BUILD_ID"), "utf8").trim(); } catch { /* not built */ }
  return { dir, buildId };
}

function setId(kind, at = new Date()) {
  return `${at.toISOString().slice(0, 19).replace(/:/g, "-")}Z-${kind}`;
}

let busy = "";
/** One backup set; returns its manifest. Never two at once. */
async function takeBackup(kind, actor = "") {
  if (busy) throw new Error(`busy: ${busy}`);
  busy = `backup ${kind}`;
  const started = Date.now();
  restrict(BACKUPS);
  fs.mkdirSync(SETS, { recursive: true });
  let id = setId(kind);
  while (fs.existsSync(path.join(SETS, id))) { await sleep(1000); id = setId(kind); }
  const dir = path.join(SETS, id);
  try {
    if (freeBytes(BACKUPS) < MIN_FREE_BYTES) throw new Error(`less than ${MIN_FREE_BYTES / 1024 ** 3} GB free on the disk`);
    saveState({ running: id });
    fs.mkdirSync(dir);
    const webBuild = siteBuild();
    await dumpGame(dir);
    const site = await backupSite(dir);
    copyConfig(dir);
    const vps = exportVps(dir);
    const gameBuild = keepGameBuild();
    const files = {};
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else files[path.relative(dir, p).replace(/\\/g, "/")] = { size: fs.statSync(p).size, sha256: sha256File(p) };
      }
    };
    walk(dir);
    assertSameSiteBuild(webBuild, siteBuild());
    const manifest = {
      version: 1, id, kind, actor, createdAt: new Date(started).toISOString(), durationMs: Date.now() - started,
      database: dbConfig().database, siteUsers: site.users, files, gameBuild, siteBuild: webBuild, vps, host: os.hostname(),
    };
    writeJson(path.join(dir, "manifest.json"), manifest);
    saveState({ lastOk: Date.now(), lastId: id, lastError: "", running: "", ...(kind === "auto" ? { lastAuto: started } : {}) });
    const size = Object.values(files).reduce((a, f) => a + f.size, 0);
    log(`${id} done in ${manifest.durationMs} ms, ${(size / 1024 / 1024).toFixed(1)} MB`);
    return manifest;
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    saveState({ lastError: `${new Date().toISOString()} ${error.message}`, running: "", ...(kind === "auto" ? { lastAuto: started } : {}) });
    log(`${id} FAILED: ${error.message}`);
    await event("SYSTEM_BACKUP_FAILED", "HIGH", `${kind} backup failed: ${error.message}`, { critical: true, actor });
    throw error;
  } finally {
    busy = "";
  }
}

/* ------------------------------------------------------------------ */
/* Retention                                                           */
/* ------------------------------------------------------------------ */

function listSets() {
  if (!fs.existsSync(SETS)) return [];
  return fs.readdirSync(SETS).filter((n) => SET_ID.test(n)).map((id) => {
    const m = readJson(path.join(SETS, id, "manifest.json"), null);
    return { id, manifest: m, at: m ? Date.parse(m.createdAt) : NaN };
  }).sort((a, b) => b.id.localeCompare(a.id));
}

function isoWeek(ms) {
  const d = new Date(ms);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const week1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return `${d.getUTCFullYear()}-${1 + Math.round(((d - week1) / DAY - 3 + ((week1.getUTCDay() + 6) % 7)) / 7)}`;
}

/** Which sets the retention keeps (exported for the tests). */
export function retained(sets, now = Date.now()) {
  const keep = new Set();
  const days = new Set(), weeks = new Set();
  for (const s of sets) {
    if (!s.manifest || !Number.isFinite(s.at)) continue;
    const age = now - s.at;
    if (s.manifest.kind === "pre-restore") { if (age < 30 * DAY) keep.add(s.id); continue; }
    if (age < 48 * HOUR) { keep.add(s.id); continue; }
    if (age < 14 * DAY) { // the newest of each day
      const d = new Date(s.at).toISOString().slice(0, 10);
      if (!days.has(d)) { days.add(d); keep.add(s.id); }
      continue;
    }
    if (age < 56 * DAY) { // then the newest of each week
      const w = isoWeek(s.at);
      if (!weeks.has(w)) { weeks.add(w); keep.add(s.id); }
    }
  }
  const newest = sets.find((s) => s.manifest && s.manifest.kind !== "pre-restore");
  if (newest) keep.add(newest.id); // never without a backup
  return keep;
}

function prune(now = Date.now()) {
  const sets = listSets();
  const keep = retained(sets, now);
  let removed = 0;
  for (const s of sets) {
    const stale = !s.manifest && Date.now() - fs.statSync(path.join(SETS, s.id)).mtimeMs > HOUR; // unfinished
    if ((s.manifest && !keep.has(s.id)) || stale) { fs.rmSync(path.join(SETS, s.id), { recursive: true, force: true }); removed++; }
  }
  // Game builds no kept set refers to (the newest three always stay)
  const used = new Set(sets.filter((s) => keep.has(s.id)).map((s) => s.manifest?.gameBuild?.file).filter(Boolean));
  if (fs.existsSync(BUILDS)) {
    const builds = fs.readdirSync(BUILDS).filter((n) => /^game-[0-9a-f]{16}\.exe$/.test(n))
      .map((n) => ({ n, t: fs.statSync(path.join(BUILDS, n)).mtimeMs })).sort((a, b) => b.t - a.t);
    builds.slice(3).forEach(({ n }) => { if (!used.has(n)) { fs.rmSync(path.join(BUILDS, n), { force: true }); removed++; } });
  }
  for (const dir of [REQUESTS, RESULTS]) {
    if (!fs.existsSync(dir)) continue;
    for (const n of fs.readdirSync(dir)) if (Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > 30 * DAY) fs.rmSync(path.join(dir, n), { force: true });
  }
  if (removed) log(`retention removed ${removed} item(s)`);
}

/* ------------------------------------------------------------------ */
/* Requests from the founder panel                                     */
/* ------------------------------------------------------------------ */

/** The signed text - src/lib/backups.ts builds exactly the same. */
export function requestText(r) {
  return ["ogt-backup-request-v1", r.id, r.action, r.backup ?? "", (r.parts ?? []).join(","), r.by, String(r.at)].join("|");
}
function validSignature(r) {
  const secret = process.env.AUTH_SECRET || "";
  if (secret.length < 32 || typeof r.sig !== "string" || !/^[0-9a-f]{64}$/.test(r.sig)) return false;
  const expected = crypto.createHmac("sha256", secret).update(requestText(r)).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(r.sig, "hex"));
}

function result(id, patch) {
  const file = path.join(RESULTS, `${id}.json`);
  const current = readJson(file, { id, steps: [] });
  writeJson(file, { ...current, ...patch, steps: [...current.steps, ...(patch.step ? [{ at: new Date().toISOString(), text: patch.step }] : [])], step: undefined, updatedAt: new Date().toISOString() });
}

async function handleRequests() {
  if (!fs.existsSync(REQUESTS)) return;
  const names = fs.readdirSync(REQUESTS).filter((n) => n.endsWith(".json")).sort();
  for (const name of names) {
    const file = path.join(REQUESTS, name);
    const id = name.slice(0, -5);
    const r = readJson(file, null);
    fs.rmSync(file, { force: true }); // a request runs once, whatever happens
    if (!REQUEST_ID.test(id) || !r || r.id !== id) { log(`ignored malformed request ${oneLine(name).slice(0, 60)}`); continue; }
    const fresh = Number.isSafeInteger(r.at) && Date.now() - r.at < REQUEST_MAX_AGE_MS && r.at < Date.now() + 60_000;
    if (!validSignature(r) || !fresh) {
      result(id, { status: "refused", step: !fresh ? "request too old" : "bad signature" });
      await event("SYSTEM_RESTORE_REFUSED", "HIGH", `backup request ${id} refused (${!fresh ? "too old" : "bad signature"})`, { critical: true, actor: String(r.by ?? "") });
      continue;
    }
    try {
      if (r.action === "backup") {
        result(id, { status: "running", action: "backup", by: r.by, step: "backup started" });
        const m = await takeBackup("manual", r.by);
        result(id, { status: "done", backup: m.id, step: `backup ${m.id} ready` });
        prune();
      } else if (r.action === "restore") {
        await restore(r);
      } else {
        result(id, { status: "refused", step: "unknown action" });
      }
    } catch (error) {
      result(id, { status: "failed", step: `failed: ${error.message}` });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Restore                                                             */
/* ------------------------------------------------------------------ */

function verifySet(id) {
  if (!SET_ID.test(id)) throw new Error("unknown backup");
  const dir = path.join(SETS, id);
  const m = readJson(path.join(dir, "manifest.json"), null);
  if (!m || m.id !== id) throw new Error("backup has no manifest");
  for (const [name, f] of Object.entries(m.files)) {
    const p = path.join(dir, name);
    if (!fs.existsSync(p) || fs.statSync(p).size !== f.size || sha256File(p) !== f.sha256) throw new Error(`backup file ${name} is damaged`);
  }
  return { dir, m };
}

function helloOk() {
  if (TEST) return true;
  const r = spawnSync(process.execPath, [path.join(root, "scripts", "ops-probe-hello.mjs"), "127.0.0.1", String(process.env.GAME_PORT || 17091), "8000"],
    { cwd: root, encoding: "utf8", timeout: 15_000, windowsHide: true });
  return r.status === 0;
}
async function waitFor(check, what, tries = 30, gap = 1500) {
  for (let n = 0; n < tries; n++) { if (await check()) return; await sleep(gap); }
  throw new Error(`${what} did not come back`);
}
async function siteOk() {
  if (TEST) return true;
  try { return (await fetch("http://127.0.0.1:3000/", { signal: AbortSignal.timeout(5000), redirect: "manual" })).status === 200; } catch { return false; }
}

async function importGame(file) {
  await withClientOptions((cnf, c) => runTool("mariadb.exe", [`--defaults-extra-file=${cnf}`, "--binary-mode", c.database],
    { input: [fs.createReadStream(file), zlib.createGunzip()] }));
}

function setDistDir(dir) {
  for (const name of [".env", ".env.local"]) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    const line = `NEXT_DIST_DIR="${dir}"`;
    fs.writeFileSync(file, /^NEXT_DIST_DIR=.*$/m.test(text) ? text.replace(/^NEXT_DIST_DIR=.*$/m, line) : `${text.trimEnd()}\n${line}\n`);
  }
  process.env.NEXT_DIST_DIR = dir;
}

/** Ends every site session and remembered game login (the restored data may revive old ones). */
function endAllSessions(file) {
  const site = new DatabaseSync(file);
  try { site.exec("UPDATE User SET sessionVersion = sessionVersion + 1"); } finally { site.close(); }
}

async function restore(r) {
  const parts = [...new Set(r.parts ?? [])];
  if (!parts.length || parts.some((p) => !PARTS.includes(p))) throw new Error("invalid parts");
  const { dir, m } = verifySet(r.backup);
  result(r.id, { status: "running", action: "restore", by: r.by, backup: m.id, parts, step: `restore of ${parts.join(", ")} from ${m.id} started` });
  await event("SYSTEM_RESTORE_STARTED", "HIGH", `rollback of ${parts.join(", ")} to ${m.id} by ${r.by}`, { critical: true, actor: r.by });

  if (parts.includes("gamebuild") && !(m.gameBuild && fs.existsSync(path.join(BUILDS, m.gameBuild.file)))) throw new Error("the game build of that backup is no longer kept");
  if (parts.includes("sitebuild") && !(m.siteBuild?.dir && /^\.next[A-Za-z0-9_.-]*$/.test(m.siteBuild.dir) && fs.existsSync(path.join(root, m.siteBuild.dir, "BUILD_ID")))) throw new Error("the site build of that backup is no longer on disk");

  const safety = await takeBackup("pre-restore", r.by);
  result(r.id, { safety: safety.id, step: `pre-restore backup ${safety.id} taken` });

  const game = parts.includes("game") || parts.includes("gamebuild");
  const site = parts.includes("site") || parts.includes("sitebuild");
  busy = `restore ${r.id}`;
  try {
    if (game) {
      pm2(["stop", "game-server"], 120_000); // the server saves every player and world before it exits
      result(r.id, { step: "game server stopped" });
      if (parts.includes("game")) {
        try {
          await importGame(path.join(dir, "game.sql.gz"));
          result(r.id, { step: "game database restored" });
        } catch (error) {
          result(r.id, { step: `game database import failed (${error.message}); putting the pre-restore copy back` });
          await importGame(path.join(SETS, safety.id, "game.sql.gz"));
          throw error;
        }
      }
      if (parts.includes("gamebuild")) {
        const from = path.join(BUILDS, m.gameBuild.file);
        if (sha256File(from) !== m.gameBuild.sha256) throw new Error("kept game build is damaged");
        for (let n = 0; ; n++) { try { fs.copyFileSync(from, GAME_EXE); break; } catch (e) { if (n > 20) throw e; await sleep(1000); } }
        result(r.id, { step: `game build ${m.gameBuild.sha256.slice(0, 12)} put back` });
      }
    }
    if (site) {
      if (parts.includes("site")) {
        pm2(["stop", "site-3000"], 60_000);
        result(r.id, { step: "site stopped" });
        const target = siteDbPath();
        const incoming = `${target}.restore`;
        await gunzipFile(path.join(dir, "site.db.gz"), incoming);
        endAllSessions(incoming);
        for (const ext of ["-wal", "-shm", "-journal"]) fs.rmSync(target + ext, { force: true });
        fs.renameSync(incoming, target);
        result(r.id, { step: "site database restored; everyone signs in again" });
      }
      if (parts.includes("sitebuild")) {
        setDistDir(m.siteBuild.dir);
        result(r.id, { step: `site build ${m.siteBuild.dir} selected` });
      }
    }
  } finally {
    busy = "";
    // Whatever happened, the stack comes back up
    if (game) { try { pm2(["startOrRestart", "ecosystem.config.cjs", "--only", "game-server", "--update-env"]); } catch (e) { log(`game start: ${e.message}`); } }
    if (site) { try { pm2(["startOrRestart", "ecosystem.config.cjs", "--only", "site-3000", "--update-env"]); } catch (e) { log(`site start: ${e.message}`); } }
  }
  if (game) { await waitFor(helloOk, "game server"); result(r.id, { step: "game server answers" }); }
  if (site) { await waitFor(siteOk, "site"); result(r.id, { step: "site answers" }); }
  try { pm2(["save"]); } catch { /* the running state is already right */ }
  result(r.id, { status: "done", step: "rollback finished" });
  await event("SYSTEM_RESTORE_DONE", "HIGH", `rolled back ${parts.join(", ")} to ${m.id}; previous state kept as ${safety.id}`, { critical: true, actor: r.by });
  log(`restore ${r.id}: ${parts.join(",")} -> ${m.id} done (pre-restore ${safety.id})`);
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
  restrict(BACKUPS);
  for (const d of [SETS, BUILDS, REQUESTS, RESULTS]) fs.mkdirSync(d, { recursive: true });
  if (process.argv.includes("--requests")) { // tests: handle what is waiting, then exit
    await handleRequests();
    await pool?.end();
    return;
  }
  if (process.argv.includes("--once")) {
    const m = await takeBackup("manual", "console");
    prune();
    console.log(JSON.stringify({ id: m.id, files: Object.keys(m.files).length }, null, 0));
    await pool?.end();
    return;
  }
  log(`watching; every ${EVERY_MS / HOUR} h, folder ${BACKUPS}`);
  // First backup soon after a start if the last one is due, then on the clock
  let next = state().lastAuto && Date.now() - state().lastAuto < EVERY_MS ? Math.ceil(Date.now() / EVERY_MS) * EVERY_MS : Date.now() + 2 * 60_000;
  let saved = 0;
  for (;;) {
    try { await handleRequests(); } catch (error) { log(`requests: ${error.message}`); }
    if (Date.now() >= next) {
      next = Math.ceil((Date.now() + 1) / EVERY_MS) * EVERY_MS;
      try { await takeBackup("auto", "schedule"); prune(); } catch { /* recorded already */ }
    }
    if (saved !== next) { saveState({ nextAuto: next }); saved = next; }
    await sleep(5000);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { log(`stopped: ${error.message}`); process.exitCode = 1; });
}
