// Runs the ENet regression stages against an ISOLATED copy of the new game server.
//
//   node --import tsx .cache/vps-setup/game-2026-10-09/test-game.cjs [SERVER_STAGES]
//
// The copy (server/main-next.exe) runs from .cache/vps-test/server on UDP 18091 with the
// test secret and the oldgrowtopia_test database (test.env). Production (17091, the
// oldgrowtopia database, PM2) is never touched.
//
// Stages listed in SERVER_ENV need a server started with extra environment (for example
// a tiny GAME_MAX_PLAYERS): the other stages run first on one server, then each of those
// gets a fresh server of its own.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const root = path.resolve(__dirname, "..");
const setup = path.join(root, ".cache/vps-setup");
const runtime = path.join(root, ".cache/vps-test/server");
const env = {};
for (const line of fs.readFileSync(path.join(setup, "test.env"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}
require(path.join(root, "scripts/assert-isolated-test.ts")).assertIsolatedTest(env, root);
if (env.SERVER_PORT !== "18091" || env.GAME_DB_NAME !== "oldgrowtopia_test") throw new Error("Unexpected test target");

/* Stages that need their own server environment */
const SERVER_ENV = {
  "39": { GAME_MAX_PLAYERS: "2" }, // @note the online player limit with a limit small enough to fill
};

const secrets = ["AUTH_SECRET", "ENCRYPTION_KEY", "GAME_DB_PASSWORD", "TEST_PASSWORD"].map((k) => env[k]).filter(Boolean);
const scrub = (text) => secrets.reduce((t, s) => t.replaceAll(s, "[redacted]"), text);

fs.mkdirSync(path.join(runtime, "resources"), { recursive: true });
// TEST_GAME_EXE picks another build in server/ (default main-next.exe); never the live main.exe
const exeName = process.env.TEST_GAME_EXE || "main-next.exe";
if (!/^main-[a-z0-9-]+\.exe$/.test(exeName)) throw new Error(`TEST_GAME_EXE must be a server/main-*.exe build, not ${exeName}`);
fs.copyFileSync(path.join(root, "server", exeName), path.join(runtime, "main.exe"));
for (const name of ["libmariadb.dll", "items.dat"]) fs.copyFileSync(path.join(root, "server", name), path.join(runtime, name));
fs.copyFileSync(path.join(root, "server/resources/store.txt"), path.join(runtime, "resources/store.txt"));
fs.writeFileSync(path.join(runtime, "server_data.php"), "server|127.0.0.1\nport|18091\ntype|1\ntype2|1\n#maint|disabled\nloginurl|127.0.0.1:3300\nmeta|oldgrowtopia\nRTENDMARKERBS1001\n");

const log = env.SERVER_LOG;
fs.writeFileSync(log, "");
const stopFile = path.join(runtime, "shutdown.flag");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer(extra) {
  fs.writeFileSync(path.join(runtime, "mysql_login.txt"), `host|${env.GAME_DB_HOST}\nuser|${env.GAME_DB_USER}\npassword|${env.GAME_DB_PASSWORD}\n`, { mode: 0o600 });
  fs.rmSync(stopFile, { force: true });
  fs.appendFileSync(log, `\n===== server start ${JSON.stringify(extra)} =====\n`);
  const server = cp.spawn(path.join(runtime, "main.exe"), [], {
    cwd: runtime, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    // Every test session connects from 127.0.0.1: lift the per-address limit (4) for the isolated copy only
    env: { ...process.env, ...env, PATH: `C:\\msys64\\ucrt64\\bin;${process.env.PATH}`, GAME_SHUTDOWN_FILE: stopFile, GAME_MAX_CONNECTIONS_PER_IP: "64", ...extra },
  });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (d) => fs.appendFileSync(log, scrub(d.toString())));
  return server;
}

async function stopServer(server) {
  fs.writeFileSync(stopFile, "stop\n");
  for (let i = 0; i < 40 && server.exitCode === null; i++) await sleep(250);
  if (server.exitCode === null) cp.spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  fs.rmSync(path.join(runtime, "mysql_login.txt"), { force: true });
}

async function runStages(stages, extra) {
  const startedAt = fs.readFileSync(log, "utf8").length;
  const server = startServer(extra);
  let code = 1;
  try {
    const up = () => fs.readFileSync(log, "utf8").slice(startedAt).includes("items.dat parsed");
    for (let i = 0; i < 120 && !up(); i++) await sleep(250);
    if (!up()) throw new Error("test server did not start:\n" + fs.readFileSync(log, "utf8").slice(-800));
    console.log(`isolated game server up on UDP 18091 (oldgrowtopia_test) ${JSON.stringify(extra)}`);
    // Asynchronous: the event loop must keep draining the server's output (a full pipe would freeze it)
    const run = cp.spawn(process.execPath, ["--import", "tsx", path.join(root, "scripts/test-server-login.mjs")], {
      cwd: root, stdio: "inherit", windowsHide: true,
      env: { ...process.env, ...env, ...extra, ...(stages ? { SERVER_STAGES: stages } : {}) },
    });
    code = await new Promise((resolve) => run.on("close", (c) => resolve(c ?? 1)));
  } finally {
    await stopServer(server);
  }
  return code;
}

(async () => {
  let code = 0;
  try {
    const all = (process.argv[2] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const plain = all.filter((s) => !SERVER_ENV[s]);
    const special = all.filter((s) => SERVER_ENV[s]);
    if (!all.length) code = await runStages(undefined, {});
    if (plain.length) code = await runStages(plain.join(","), {}) || code;
    for (const s of special) code = await runStages(s, SERVER_ENV[s]) || code;
  } catch (err) {
    console.error(err);
    code = 1;
  }
  console.log(`test exit code ${code}; server log: ${log}`);
  process.exit(code);
})();
