/** Isolated native Windows regression runner. Services use the generated private test.env. */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { assertIsolatedTest } from "./assert-isolated-test";

const root = resolve(import.meta.dirname, "..");
const logDir = resolve(root, ".cache", "vps-setup");
const testDir = resolve(root, ".cache", "vps-test");
const envPath = resolve(logDir, "test.env");
const databaseEnvPath = resolve(logDir, "test-database.env");
const base = "http://127.0.0.1:3300";
mkdirSync(logDir, { recursive: true });

function parseEnv(path: string) {
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.trim().match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return values;
}

if (!existsSync(envPath)) {
  const values = {
    ...parseEnv(databaseEnvPath),
    TEST_ISOLATED: "true",
    DATABASE_URL: `file:${resolve(testDir, "site.db").replaceAll("\\", "/")}`,
    AUTH_SECRET: randomBytes(32).toString("hex"),
    ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    SECURE_COOKIES: "false",
    MAIL_DEV_LOG: "true",
    SMTP_HOST: "",
    SMTP_USER: "",
    SMTP_PASS: "",
    SMTP_FROM: "",
    SITE_URL: base,
    PUBLIC_SITE_URL: base,
    SMOKE_BASE: base,
    LOGIN_HOST: "127.0.0.1:3300",
    GAME_CDN_HOST: "127.0.0.1:3300",
    GAME_CDN_PATH: "cache/",
    GAME_PUBLIC_HOST: "127.0.0.1",
    GAME_HOST: "127.0.0.1",
    GAME_PORT: "18091",
    SERVER_HOST: "127.0.0.1",
    SERVER_PORT: "18091",
    SERVER_LOG: resolve(logDir, "test-cpp.stdout.log").replaceAll("\\", "/"),
    GAME_SERVER: "cpp",
    GAME_MAINTENANCE: "",
    GAME_AUTOSTART: "false",
    PORT: "3300",
    TEST_GROWID: "VpsTestDev",
    TEST_PASSWORD: `VpsTest-${randomBytes(18).toString("hex")}`,
  };
  assertIsolatedTest(values, root);
  writeFileSync(envPath, Object.entries(values).map(([key, value]) => `${key}=${value}`).join("\n") + "\n", { mode: 0o600 });
}

const privateValues = parseEnv(envPath);
// Fixture mail remains local even if the parent process has production SMTP settings.
for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"]) privateValues[key] = "";
writeFileSync(envPath, Object.entries(privateValues).map(([key, value]) => `${key}=${value}`).join("\n") + "\n", { mode: 0o600 });
const env: NodeJS.ProcessEnv = { ...process.env, ...privateValues, NODE_ENV: "production" };
delete env.NEXT_PHASE;
assertIsolatedTest(env, root);
if (env.TEST_ISOLATED !== "true" || env.SMOKE_BASE !== base || env.SITE_URL !== base ||
    env.PUBLIC_SITE_URL !== base || env.GAME_HOST !== "127.0.0.1" || env.SERVER_HOST !== "127.0.0.1" ||
    env.SERVER_PORT !== "18091" || env.GAME_PORT !== "18091" || env.GAME_DB_PORT !== "3306" ||
    env.TEST_GROWID !== "VpsTestDev" || !env.TEST_PASSWORD || !env.AUTH_SECRET || !env.ENCRYPTION_KEY) {
  throw new Error("The native VPS harness requires its private loopback test environment and dedicated fixture.");
}
Object.assign(process.env, env);

function scrub(text: string) {
  for (const key of ["AUTH_SECRET", "ENCRYPTION_KEY", "GAME_DB_PASSWORD", "TEST_PASSWORD", "DEV_PASSWORD"]) {
    const value = env[key];
    if (value) text = text.replaceAll(value, "[redacted]");
  }
  return text;
}

const active = new Set<ChildProcess>();
function stop(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else child.kill("SIGKILL");
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    for (const child of active) stop(child);
    process.exit(1);
  });
}

async function run(name: string, args: string[], overrides: NodeJS.ProcessEnv = env, timeout = 120000) {
  return new Promise<boolean>((done) => {
    const child = spawn(process.execPath, args, { cwd: root, env: overrides, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    active.add(child);
    let output = "";
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; stop(child); }, timeout);
    child.stdout?.on("data", (data) => { output += data.toString(); });
    child.stderr?.on("data", (data) => { output += data.toString(); });
    child.on("error", (error) => { output += `\n${error.message}\n`; });
    child.on("close", (code) => {
      clearTimeout(timer);
      active.delete(child);
      if (timedOut) output += `\nTIMEOUT after ${timeout}ms\n`;
      writeFileSync(resolve(logDir, `integration-${name}.log`), scrub(output));
      const passed = code === 0 && !timedOut;
      const final = output.trim().split(/\r?\n/).findLast((line) => /Result:|passed,.*failed|PASS:/.test(line));
      console.log(`${passed ? "PASS" : "FAIL"} ${name}${final ? ` :: ${scrub(final)}` : ""}`);
      done(passed);
    });
  });
}

async function prepareFixture() {
  if (!existsSync(resolve(testDir, "site.db"))) throw new Error("Create and seed the isolated .cache/vps-test/site.db before preparing fixtures.");
  const { PrismaClient } = await import("@prisma/client");
  const bcrypt = (await import("bcryptjs")).default;
  const mysql = (await import("mysql2/promise")).default;
  const db = new PrismaClient();
  const game = await mysql.createConnection({ host: env.GAME_DB_HOST, port: Number(env.GAME_DB_PORT), user: env.GAME_DB_USER, password: env.GAME_DB_PASSWORD, database: env.GAME_DB_NAME });
  try {
    await game.execute("INSERT IGNORE INTO security_control(id,enabled,auto_ban,threshold,window_seconds,ban_seconds) VALUES(1,1,1,3,300,86400)");
    const data = { growId: env.TEST_GROWID!, growIdKey: env.TEST_GROWID!.toLowerCase(), password: await bcrypt.hash(env.TEST_PASSWORD!, 12), role: "DEVELOPER", oldTokens: 1000, worldLocks: 100, gems: 10000, level: 1, banned: false, bannedUntil: null, otpEnabled: false };
    const fixture = await db.user.upsert({ where: { growIdKey: data.growIdKey }, create: data, update: data });
    const inventory = Buffer.alloc(14);
    inventory.writeInt32LE(32, 0); inventory.writeInt16LE(2, 4);
    inventory.writeInt16LE(18, 6); inventory.writeInt16LE(1, 8);
    inventory.writeInt16LE(32, 10); inventory.writeInt16LE(1, 12);
    await game.execute("INSERT INTO peer(growid,site_user_id,role,gems,level,inventory) VALUES(?,?,2,10000,1,?) ON DUPLICATE KEY UPDATE site_user_id=VALUES(site_user_id),role=2,gems=10000,level=1,inventory=VALUES(inventory)", [fixture.growId, fixture.id, inventory]);
    env.TEST_USER_ID = fixture.id;
    privateValues.TEST_USER_ID = fixture.id;
    writeFileSync(envPath, Object.entries(privateValues).map(([key, value]) => `${key}=${value}`).join("\n") + "\n", { mode: 0o600 });
    console.log("Dedicated isolated site/game fixture prepared.");
  } finally {
    await db.$disconnect();
    await game.end();
  }
}

async function main() {
  if (process.argv.includes("--env-only")) {
    console.log("Private loopback test environment prepared.");
    return;
  }
  if (process.argv.includes("--prepare")) {
    await prepareFixture();
    return;
  }
  const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  const all = [...packageJson.scripts["test:all"].matchAll(/npm run test:([a-z0-9-]+)/g)].map((match: RegExpMatchArray) => match[1]);
  const selected = process.argv.find((arg) => arg.startsWith("--tests="))?.slice(8).split(",") ?? all;
  if (!selected.length || selected.some((name) => !all.includes(name))) throw new Error("Unknown or empty test selection.");
  let failed = 0;
  const summary: string[] = [];
  for (const name of selected) {
    const command: string = packageJson.scripts[`test:${name}`];
    const match = command.match(/^(tsx|node) (scripts\/[^ ]+)$/);
    if (!match) throw new Error(`Unsupported test command: ${name}`);
    const args = match[1] === "tsx" ? ["--import", "tsx", match[2]] : [match[2]];
    const childEnv = { ...env };
    if (["ltoken", "ping"].includes(name)) childEnv.GAME_PORT = "18092";
    if (name === "server") childEnv.SERVER_STAGES = process.env.SERVER_STAGES || "33,34,35";
    const passed = await run(name, args, childEnv, name === "server" ? 1800000 : 120000);
    summary.push(`${passed ? "PASS" : "FAIL"} ${name}`);
    if (!passed) failed++;
  }
  writeFileSync(resolve(logDir, "integration-summary.log"), summary.join("\n") + "\n");
  console.log(`Suites: ${selected.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => { console.error(scrub(String(error))); process.exitCode = 1; });
