/**
 * Backup agent (scripts/ops-backup.mjs) end to end, on the TEST database only.
 *
 *   node scripts/test-ops-backup.mjs
 *
 * Uses .cache/vps-setup/test.env (oldgrowtopia_test, its own MariaDB user),
 * a throwaway SQLite site database and a temporary backup folder; PM2 and the
 * Windows exports are switched off (OPS_BACKUP_TEST=1). Checks: a complete,
 * hashed backup; retention; a signed rollback of the game and site databases
 * (with the pre-restore copy, sessions ended, the audit table untouched);
 * forged, stale and damaged requests refused.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2/promise";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testEnv = {};
for (const line of fs.readFileSync(path.join(root, ".cache/vps-setup/test.env"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/);
  if (m) testEnv[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
if (testEnv.GAME_DB_NAME !== "oldgrowtopia_test") throw new Error("test.env must point at oldgrowtopia_test");

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ogt-backup-test-"));
const SECRET = crypto.randomBytes(32).toString("hex");
const env = {
  ...process.env,
  OPS_BACKUP_TEST: "1",
  OPS_BACKUP_DIR: path.join(scratch, "backups"),
  OPS_LOGS_DIR: path.join(scratch, "logs"),
  OPS_SITE_DB: path.join(scratch, "site.db"),
  OPS_GAME_EXE: path.join(scratch, "main.exe"),
  DATABASE_URL: `file:${path.join(scratch, "site.db").replace(/\\/g, "/")}`,
  GAME_DB_HOST: testEnv.GAME_DB_HOST, GAME_DB_PORT: testEnv.GAME_DB_PORT, GAME_DB_USER: testEnv.GAME_DB_USER,
  GAME_DB_PASSWORD: testEnv.GAME_DB_PASSWORD, GAME_DB_NAME: testEnv.GAME_DB_NAME,
  AUTH_SECRET: SECRET, NEXT_DIST_DIR: ".next-test-none",
};

let pass = 0, fail = 0;
const check = (name, ok, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};
const agent = (...args) => spawnSync(process.execPath, [path.join(root, "scripts/ops-backup.mjs"), ...args], { cwd: root, env, encoding: "utf8", timeout: 180_000, windowsHide: true });
const sets = () => { try { return fs.readdirSync(path.join(env.OPS_BACKUP_DIR, "auto")).sort(); } catch { return []; } };
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function requestText(r) { return ["ogt-backup-request-v1", r.id, r.action, r.backup ?? "", (r.parts ?? []).join(","), r.by, String(r.at)].join("|"); }
function writeRequest(r, { secret = SECRET, at = Date.now() } = {}) {
  const request = { id: `${at}-${crypto.randomBytes(8).toString("hex")}`, backup: "", parts: [], by: "tester", at, ...r };
  request.sig = crypto.createHmac("sha256", secret).update(requestText(request)).digest("hex");
  const dir = path.join(env.OPS_BACKUP_DIR, "requests");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${request.id}.json`), JSON.stringify(request));
  return request.id;
}
const resultOf = (id) => JSON.parse(fs.readFileSync(path.join(env.OPS_BACKUP_DIR, "results", `${id}.json`), "utf8"));

async function main() {
  // Site database: the real schema, three accounts
  execFileSync(process.execPath, [path.join(root, "node_modules/prisma/build/index.js"), "db", "push", "--skip-generate"],
    { cwd: root, env: { ...env }, stdio: "pipe", windowsHide: true, timeout: 120_000 });
  const site = new DatabaseSync(env.OPS_SITE_DB);
  site.exec("PRAGMA journal_mode = WAL"); // as the live site runs it (src/lib/db.ts)
  for (const name of ["Alpha", "Bravo", "Charlie"])
    site.prepare("INSERT INTO User (id, growId, growIdKey, password) VALUES (?, ?, ?, '!')").run(`id-${name}`, name, name.toLowerCase());
  site.close();
  fs.writeFileSync(env.OPS_GAME_EXE, crypto.randomBytes(4096));

  const conn = await mysql.createConnection({ host: env.GAME_DB_HOST, port: Number(env.GAME_DB_PORT), user: env.GAME_DB_USER, password: env.GAME_DB_PASSWORD, database: env.GAME_DB_NAME });
  try {
    await conn.query("DROP TABLE IF EXISTS backup_probe");
    await conn.query("CREATE TABLE backup_probe (id INT PRIMARY KEY, v VARCHAR(16) NOT NULL, b BLOB)");
    await conn.query("INSERT INTO backup_probe VALUES (1, 'before', ?)", [Buffer.from([0, 255, 10, 13, 92, 39, 0])]);

    console.log("Backup");
    const once = agent("--once");
    check("a backup runs", once.status === 0, (once.stderr || once.stdout).slice(-300));
    const [first] = sets();
    const dir = path.join(env.OPS_BACKUP_DIR, "auto", first ?? "missing");
    const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    for (const f of ["game.sql.gz", "ops.sql.gz", "site.db.gz", "config/.env", "config/ecosystem.config.cjs"]) check(`${f} is in it`, Boolean(m.files[f]));
    check("only the database copy, no WAL side files", !Object.keys(m.files).some((f) => /-(wal|shm)$/.test(f)), Object.keys(m.files).join(","));
    check("every file matches its hash", Object.entries(m.files).every(([n, f]) => sha(path.join(dir, n)) === f.sha256));
    check("site accounts counted", m.siteUsers === 3, String(m.siteUsers));
    check("the game build is kept once", m.gameBuild && fs.existsSync(path.join(env.OPS_BACKUP_DIR, "builds", m.gameBuild.file)));
    check("the audit table is not in the game dump", !(await gunzipText(path.join(dir, "game.sql.gz"))).includes("CREATE TABLE `security_events`"));
    check("the audit table is in ops.sql.gz", (await gunzipText(path.join(dir, "ops.sql.gz"))).includes("CREATE TABLE `security_events`"));

    // Changes after the backup
    await conn.query("UPDATE backup_probe SET v = 'after', b = NULL WHERE id = 1");
    await conn.query("INSERT INTO backup_probe VALUES (2, 'new', NULL)");
    const marker = `audit-${crypto.randomBytes(6).toString("hex")}`;
    await conn.query("INSERT INTO security_events(event_key,source,kind,severity,critical,actor,detail,high_confidence,occurred_at) VALUES(?,?,?,?,?,?,?,0,?)",
      [marker, "system", "TEST_MARKER", "INFO", 0, "", "kept across a rollback", Math.floor(Date.now() / 1000)]);
    const s2 = new DatabaseSync(env.OPS_SITE_DB);
    s2.prepare("INSERT INTO User (id, growId, growIdKey, password) VALUES ('id-Delta', 'Delta', 'delta', '!')").run();
    const versionsBefore = s2.prepare("SELECT growIdKey, sessionVersion FROM User ORDER BY growIdKey").all();
    s2.close();

    console.log("\nRefused requests");
    const forged = writeRequest({ action: "restore", backup: first, parts: ["game"] }, { secret: "x".repeat(64) });
    const stale = writeRequest({ action: "restore", backup: first, parts: ["game"] }, { at: Date.now() - 11 * 60_000 });
    const bogus = writeRequest({ action: "restore", backup: "../../etc", parts: ["game"] });
    agent("--requests");
    check("a forged signature is refused", resultOf(forged).status === "refused");
    check("an old request is refused", resultOf(stale).status === "refused");
    check("an unknown backup fails without touching anything", resultOf(bogus).status === "failed");
    check("nothing was restored by them", (await conn.query("SELECT v FROM backup_probe WHERE id = 1"))[0][0].v === "after");
    check("requests run once", fs.readdirSync(path.join(env.OPS_BACKUP_DIR, "requests")).length === 0);

    console.log("\nRollback of both databases");
    const id = writeRequest({ action: "restore", backup: first, parts: ["game", "site"] });
    const run = agent("--requests");
    const r = resultOf(id);
    check("the rollback finished", r.status === "done", JSON.stringify(r.steps?.slice(-3)) + run.stderr.slice(-200));
    const [[probe]] = await conn.query("SELECT v, b FROM backup_probe WHERE id = 1");
    check("game data is back to the backup", probe?.v === "before");
    check("binary data survived byte for byte", Buffer.compare(probe?.b ?? Buffer.alloc(0), Buffer.from([0, 255, 10, 13, 92, 39, 0])) === 0);
    check("rows added later are gone", (await conn.query("SELECT COUNT(*) AS n FROM backup_probe"))[0][0].n === 1);
    check("the audit trail was not rolled back", (await conn.query("SELECT COUNT(*) AS n FROM security_events WHERE event_key = ?", [marker]))[0][0].n === 1);
    check("the rollback itself is in the audit trail", (await conn.query("SELECT COUNT(*) AS n FROM security_events WHERE kind = 'SYSTEM_RESTORE_DONE' AND occurred_at >= ?", [Math.floor(Date.now() / 1000) - 300]))[0][0].n >= 1);
    const s3 = new DatabaseSync(env.OPS_SITE_DB, { readOnly: true });
    const after = s3.prepare("SELECT growIdKey, sessionVersion FROM User ORDER BY growIdKey").all();
    s3.close();
    check("the site account added later is gone", !after.some((u) => u.growIdKey === "delta") && after.length === 3);
    check("every session was ended", after.every((u) => u.sessionVersion === (versionsBefore.find((v) => v.growIdKey === u.growIdKey)?.sessionVersion ?? -9) + 1));
    const safety = r.safety;
    check("a pre-restore backup was taken first", Boolean(safety) && sets().includes(safety));
    check("the pre-restore copy holds the newer data", (await gunzipText(path.join(env.OPS_BACKUP_DIR, "auto", safety, "game.sql.gz"))).includes("'new'"));

    console.log("\nUndoing the rollback");
    const undo = writeRequest({ action: "restore", backup: safety, parts: ["game"] });
    agent("--requests");
    check("the rollback can be undone", resultOf(undo).status === "done" && (await conn.query("SELECT v FROM backup_probe WHERE id = 1"))[0][0].v === "after");

    console.log("\nDamaged backup");
    fs.appendFileSync(path.join(dir, "game.sql.gz"), "x");
    const damaged = writeRequest({ action: "restore", backup: first, parts: ["game"] });
    agent("--requests");
    check("a damaged backup is refused", resultOf(damaged).status === "failed" && /damaged/.test(JSON.stringify(resultOf(damaged).steps)));
    check("and the data stays as it was", (await conn.query("SELECT v FROM backup_probe WHERE id = 1"))[0][0].v === "after");

    console.log("\nRetention");
    const { retained } = await import(new URL("./ops-backup.mjs", import.meta.url).href);
    const t0 = Date.parse("2026-10-09T12:00:00Z");
    const synthetic = [];
    for (let h = 0; h < 70 * 24; h += 3) {
      const at = t0 - h * 3600_000;
      synthetic.push({ id: `${new Date(at).toISOString().slice(0, 19).replace(/:/g, "-")}Z-auto`, at, manifest: { kind: "auto" } });
    }
    synthetic.push({ id: "pre-old", at: t0 - 31 * 86400_000, manifest: { kind: "pre-restore" } }, { id: "pre-new", at: t0 - 5 * 86400_000, manifest: { kind: "pre-restore" } });
    synthetic.sort((a, b) => b.at - a.at);
    const keep = retained(synthetic, t0);
    const recent = synthetic.filter((s) => s.manifest.kind === "auto" && t0 - s.at < 48 * 3600_000).length;
    check("all of the last 48 hours are kept", synthetic.filter((s) => t0 - s.at < 48 * 3600_000 && s.manifest.kind === "auto").every((s) => keep.has(s.id)));
    const olderKept = synthetic.filter((s) => s.manifest.kind === "auto" && keep.has(s.id) && t0 - s.at >= 48 * 3600_000);
    const daily = olderKept.filter((s) => t0 - s.at < 14 * 86400_000), weekly = olderKept.filter((s) => t0 - s.at >= 14 * 86400_000);
    const distinct = (list, key) => new Set(list.map(key)).size === list.length;
    check("one a day from day 2 to day 14", daily.length >= 12 && daily.length <= 13 && distinct(daily, (s) => new Date(s.at).toISOString().slice(0, 10)), String(daily.length));
    const monday = (ms) => { const d = new Date(ms); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
    check("then one a week up to 8 weeks", weekly.length >= 6 && weekly.length <= 7 && distinct(weekly, (s) => monday(s.at)), weekly.map((s) => s.id).join(" "));
    check("the newest of each day is the one kept", daily.every((s) => !synthetic.some((o) => o.at > s.at && t0 - o.at >= 48 * 3600_000 && new Date(o.at).toISOString().slice(0, 10) === new Date(s.at).toISOString().slice(0, 10))));
    check("nothing older than 8 weeks", [...keep].every((id) => { const s = synthetic.find((x) => x.id === id); return t0 - s.at < 56 * 86400_000; }));
    check("a recent pre-restore copy is kept, an old one is not", keep.has("pre-new") && !keep.has("pre-old"));
  } finally {
    await conn.query("DROP TABLE IF EXISTS backup_probe").catch(() => {});
    await conn.end();
  }
}

async function gunzipText(file) {
  const zlib = await import("node:zlib");
  return zlib.gunzipSync(fs.readFileSync(file)).toString("latin1");
}

main()
  .catch((e) => { fail++; console.log(`  [FAIL] unexpected error -> ${String(e?.stack ?? e).slice(0, 400)}`); })
  .finally(() => {
    try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* temp */ }
    console.log(`\nResult: ${pass} passed, ${fail} failed`);
    process.exit(fail === 0 ? 0 : 1);
  });
