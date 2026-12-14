/** Real Next HTTP authorization regression, with disposable SQLite + independent MariaDB schema/user. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2/promise";
import { PrismaClient } from "@prisma/client";
import { SignJWT } from "jose";
import { assertIsolatedTest } from "./assert-isolated-test";
import { playerFixture, checkPlayerDetails } from "./player-details-http-fixture";
import { checkEconomyHttp } from "./economy-http-fixture";
import { checkStaffCredentials } from "./staff-credentials-http-fixture";

const exec = promisify(execFile);
const root = process.cwd();
const build = process.argv[2] || ".next-economy2-20261015";
if (!/^\.next-[a-z0-9-]+$/.test(build) || !fs.existsSync(path.join(root, build, "BUILD_ID"))) throw new Error("Pass an existing isolated production build directory");
const suffix = randomBytes(5).toString("hex"), schema = `oldgrowtopia_security_http_${suffix}_test`, username = `ogtsec_${suffix}`;
const dir = path.join(root, ".cache", "vps-test", `security-http-${suffix}`);
fs.mkdirSync(dir, { recursive: true });
const secret = randomBytes(32).toString("hex"), password = randomBytes(24).toString("base64url");
const dbUrl = `file:${path.join(dir, "site.db").replaceAll("\\", "/")}`;
const env: NodeJS.ProcessEnv = {
  ...process.env, TEST_ISOLATED: "true", NODE_ENV: "production", DATABASE_URL: dbUrl,
  AUTH_SECRET: secret, ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  GAME_DB_HOST: "127.0.0.1", GAME_DB_PORT: "3306", GAME_DB_NAME: schema, GAME_DB_USER: username, GAME_DB_PASSWORD: password,
  NEXT_DIST_DIR: build, SECURE_COOKIES: "false", TRUSTED_IP_HEADER: "cf-connecting-ip",
  GAME_DEBUG: "0", GEO_DIR: path.join(root, ".cache", "vps-setup", "geoip-v2-candidate"),
  SMTP_HOST: "127.0.0.1", SMTP_PORT: "9", SMTP_USER: "", SMTP_PASS: "", SMTP_PASSWORD: "", MAIL_DEV_LOG: "false",
  CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1",
};
assertIsolatedTest(env, root);
const checks: string[] = [];
function check(label: string, condition: unknown) { assert.ok(condition, label); checks.push(label); console.log(`[PASS] ${label}`); }

async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((resolve, reject) => { s.once("error", reject); s.listen(0, "127.0.0.1", resolve); });
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((resolve, reject) => s.close((error) => error ? reject(error) : resolve()));
  return port;
}
function adminOptions(): mysql.ConnectionOptions {
  const file = path.join(root, ".cache", "vps-setup", "database-admin.cnf");
  const config = Object.fromEntries(fs.readFileSync(file, "utf8").split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*(user|password|host|port)\s*=\s*(.*?)\s*$/);
    return match ? [[match[1], match[2].replace(/^(["'])(.*)\1$/, "$2")]] : [];
  }));
  if (config.host && !["127.0.0.1", "localhost"].includes(config.host)) throw new Error("Admin config must target local test database server");
  if (!config.user || !config.password) throw new Error("Local admin config is unavailable");
  return { host: "127.0.0.1", port: Number(config.port || 3306), user: config.user, password: config.password };
}

async function main() {
  let admin: mysql.Connection | undefined, fixture: mysql.Connection | undefined;
  let prisma: PrismaClient | undefined, child: ReturnType<typeof spawn> | undefined;
  let schemaCreated = false, userCreated = false, childExited = false;
  const serverLog = fs.createWriteStream(path.join(dir, "server.log"));
  try {
    // Materialize the empty Windows SQLite file before Prisma's schema engine opens it.
    // The isolation guard above validates the absolute destination and rejects junctions.
    const empty = new DatabaseSync(path.join(dir, "site.db"));
    try { empty.exec("PRAGMA user_version = 0"); } finally { empty.close(); }
    console.log("Preparing disposable database fixtures");
    admin = await mysql.createConnection(adminOptions());
    await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4`); schemaCreated = true;
    await admin.query("CREATE USER ?@'127.0.0.1' IDENTIFIED BY ?", [username, password]); userCreated = true;
    await admin.query(`GRANT ALL PRIVILEGES ON \`${schema}\`.* TO ?@'127.0.0.1'`, [username]);
    fixture = await mysql.createConnection({ host: "127.0.0.1", port: 3306, user: username, password, database: schema });
    // Only tables exercised by this read path; no copy of production data is needed.
    await fixture.query("CREATE TABLE security_events (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,event_key VARCHAR(64) UNIQUE,source VARCHAR(12),kind VARCHAR(64),severity VARCHAR(16) DEFAULT 'MEDIUM',critical TINYINT DEFAULT 0,uid INT DEFAULT 0,growid VARCHAR(18) DEFAULT '',actor VARCHAR(64) DEFAULT '',world VARCHAR(24) DEFAULT '',detail VARCHAR(768) DEFAULT '',high_confidence TINYINT DEFAULT 0,occurred_at BIGINT,status VARCHAR(16) DEFAULT 'OPEN',reviewer VARCHAR(64) DEFAULT '',review_note VARCHAR(300) DEFAULT '',reviewed_at BIGINT DEFAULT 0)");
    await fixture.query("CREATE TABLE security_rules (kind VARCHAR(64) PRIMARY KEY,mode VARCHAR(16),proven TINYINT,description VARCHAR(255),updated_by VARCHAR(64) DEFAULT '',updated_at BIGINT DEFAULT 0)");
    await fixture.query("CREATE TABLE security_control (id INT PRIMARY KEY,enabled TINYINT,auto_ban TINYINT,threshold INT,window_seconds INT,ban_seconds INT)");
    await fixture.query("INSERT INTO security_control VALUES(1,1,0,3,300,86400)");
    const now = Math.floor(Date.now() / 1000);
    await fixture.execute("INSERT INTO security_events(source,kind,growid,detail,review_note,occurred_at) VALUES('game','PACKET_FLOOD','NetFixture',?,?,?)", ["HTTP_PRIVACY_EVENT [network ip=8.8.8.8 client_mac=aa:bb:cc:dd:ee:ff]", "Reviewer saw 2001:4860:4860::8888", now]);
    await fixture.execute("INSERT INTO security_events(source,kind,actor,detail,severity,critical,occurred_at) VALUES('vps','VPS_RDP_LOGIN_NEW_ADDRESS','FixtureAccount',?,'HIGH',1,?)", ["HTTP_INFRA_MARKER [network ip=1.1.1.1]", now]);
    await fixture.execute("INSERT INTO security_events(source,kind,detail,critical,occurred_at) VALUES('site','SITE_MAIL_BUDGET',?,1,?)", ["HTTP_AUDIT_EVENT [network ip=8.8.8.8]", now]);
    await exec(process.execPath, [path.join(root, "node_modules", "prisma", "build", "index.js"), "db", "push", "--skip-generate"], { cwd: root, env, windowsHide: true, timeout: 120000 });
    console.log("Disposable schema prepared; starting HTTP role checks");
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const cookies: Record<string, string> = {};
    for (const [role, growId] of [["DEVELOPER", "HttpFounder"], ["ADMIN", "HttpModerator"], ["PLAYER", "HttpPlayer"]]) {
      const user = await prisma.user.create({ data: { growId, growIdKey: growId.toLowerCase(), password: "disabled-fixture-password", role, locale: "en" } });
      const jwt = await new SignJWT({ kind: "session", version: 0, growId, role }).setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setIssuer("oldgrowtopia").setAudience("site-session").setSubject(user.id).setIssuedAt().setExpirationTime("20m").sign(new TextEncoder().encode(secret));
      cookies[role] = `ogt_session=${jwt}`;
    }
    await playerFixture(fixture, prisma);
    const port = await freePort(), base = `http://127.0.0.1:${port}`;
    Object.assign(env, { SITE_URL: base, PUBLIC_SITE_URL: base, ALLOWED_ORIGINS: base });
    child = spawn(process.execPath, ["--require", path.join(root, "scripts", "fix-readlink.cjs"), path.join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(port), "--hostname", "127.0.0.1"], { cwd: root, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    child.once("exit", () => { childExited = true; });
    child.stdout?.pipe(serverLog, { end: false }); child.stderr?.pipe(serverLog, { end: false });
    let ready = false;
    // A cold Windows start can take nearly a minute while the new build is scanned.
    // Keep this separate from request assertions; startup slowness is not an auth result.
    for (let i = 0; i < 120; i++) {
      if (childExited) throw new Error("Isolated Next server exited; inspect its fixture server.log");
      try { ready = (await fetch(`${base}/api/ping`, { signal: AbortSignal.timeout(5000) })).ok; } catch { /* starting */ }
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    check("isolated Next server started", ready);
    if (process.env.TEST_STAFF_CREDENTIALS === "only") {
      await checkStaffCredentials(prisma, base, cookies, check, dir);
      console.log(`Staff credential regression: ${checks.length} passed`);
      return;
    }
    const request = async (role: string, page: string) => {
      const res = await fetch(base + page, { headers: { cookie: cookies[role] ?? "" }, redirect: "manual", signal: AbortSignal.timeout(30000) });
      return { status: res.status, location: res.headers.get("location") ?? "", body: await res.text() };
    };
    const denied = (r: { status: number; location: string; body: string }, destination: string) =>
      ([307, 308].includes(r.status) && r.location.includes(destination)) || (r.status === 200 && r.body.includes("NEXT_REDIRECT") && r.body.includes(destination));
    const founder = await request("DEVELOPER", "/panel/admin/security");
    check("founder opens real security page", founder.status === 200 && founder.body.includes("HTTP_PRIVACY_EVENT"));
    check("founder receives source IP and client-reported MAC", founder.body.includes("8.8.8.8") && founder.body.includes("aa:bb:cc:dd:ee:ff") && founder.body.includes("reported by the game client"));
    check("founder receives offline location and network owner", founder.body.includes("United States") && founder.body.includes("AS15169"));
    check("founder receives infrastructure breach", founder.body.includes("HTTP_INFRA_MARKER") && founder.body.includes("1.1.1.1"));
    const staff = await request("ADMIN", "/panel/admin/security");
    check("moderator sees permitted event", staff.status === 200 && staff.body.includes("HTTP_PRIVACY_EVENT"));
    check("moderator receives no raw address/MAC/location/infra", !["8.8.8.8", "aa:bb:cc:dd:ee:ff", "2001:4860", "AS15169", "HTTP_INFRA_MARKER"].some((text) => staff.body.includes(text)));
    if (/economy[234]/.test(build)) {
      check("founder and moderator navigation no longer offer broadcast", !founder.body.includes("/panel/admin/broadcast") && !staff.body.includes("/panel/admin/broadcast"));
      for (const role of ["DEVELOPER", "ADMIN"]) check(`${role} receives 404 for removed broadcast page`, (await request(role, "/panel/admin/broadcast")).status === 404);
      const legacy = await request("DEVELOPER", "/panel/yonetim/yayin");
      check("old Turkish broadcast bookmark redirects to panel", legacy.status === 308 && new URL(legacy.location, base).pathname === "/panel");
      const manifest = JSON.parse(fs.readFileSync(path.join(root, build, "server/server-reference-manifest.json"), "utf8"));
      check("removed broadcast server action is no longer registered", !manifest.node["60698d17f0e1bd5bc504d7759b69bdc52b57a4a655"]);
    }
    const search = await request("ADMIN", "/panel/admin/security?q=8.8.8.8");
    // The user's search text may be echoed in its own input; presence of the event is the privacy oracle.
    check("moderator cannot infer hidden IP via search match", !search.body.includes("HTTP_PRIVACY_EVENT"));
    const founderSearch = await request("DEVELOPER", "/panel/admin/security?q=8.8.8.8");
    check("founder retains address search", founderSearch.body.includes("HTTP_PRIVACY_EVENT"));
    const forcedInfra = await request("ADMIN", "/panel/admin/security?source=vps");
    check("query parameter cannot grant infrastructure access", !forcedInfra.body.includes("HTTP_INFRA_MARKER"));
    for (const page of ["/panel/admin/security", "/panel/admin/audit"]) {
      check(`player denied ${page}`, denied(await request("PLAYER", page), "/panel"));
      check(`guest denied ${page}`, denied(await request("GUEST", page), "/login"));
    }
    const audit = await request("ADMIN", "/panel/admin/audit");
    check("moderator audit page redacts network data", audit.status === 200 && audit.body.includes("HTTP_AUDIT_EVENT") && !audit.body.includes("8.8.8.8") && !audit.body.includes("HTTP_INFRA_MARKER"));
    for (const role of ["ADMIN", "PLAYER"]) check(`${role} cannot download founder logs`, (await request(role, "/api/admin/logs?c=vps&d=2026-10-13")).status === 404);
    await checkPlayerDetails(fixture, request, check);
    if (build.includes("economy")) await checkEconomyHttp(prisma, base, cookies, check, dir, /economy[34]/.test(build), build.includes("economy4"));
    if (build.includes("economy4")) await checkStaffCredentials(prisma, base, cookies, check, dir);
    fs.writeFileSync(path.join(dir, "verified.json"), JSON.stringify({ build, at: new Date().toISOString(), checks, productionMutated: false, sqlite: dbUrl, schema, port }, null, 2));
    console.log(`HTTP role regression: ${checks.length} passed; report ${path.join(dir, "verified.json")}`);
  } finally {
    if (child && !childExited) {
      child.kill();
      await Promise.race([new Promise((resolve) => child!.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 10000))]);
    }
    serverLog.end();
    await prisma?.$disconnect(); await fixture?.end();
    if (admin) {
      // Identifiers are generated internally and cannot name a production database/account.
      assert.match(schema, /^oldgrowtopia_security_http_[a-f0-9]{10}_test$/);
      if (schemaCreated) await admin.query(`DROP DATABASE \`${schema}\``);
      if (userCreated) await admin.query("DROP USER ?@'127.0.0.1'", [username]);
      await admin.end();
    }
  }
}
main().catch((error) => { console.error("Security HTTP regression failed:", error instanceof Error ? error.message : "unknown error"); process.exitCode = 1; });
