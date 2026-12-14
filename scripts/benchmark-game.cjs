// Capacity test on the ISOLATED test server (UDP 18091, oldgrowtopia_test).
//
//   node --import tsx scripts/benchmark-game.cjs <exe> <players,...> [seconds] [worlds] [output-dir]
//
// For each player count: start a fresh test server (GAME_MAX_PLAYERS=1000 so the cap is not
// what is measured), run loadclient.exe with that many simulated players, sample the server's
// CPU time and working set every 2 s, count its [slow] lines, then stop it and delete the
// load accounts and worlds. Results: load-results-v2.json in output-dir.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const setup = path.join(root, ".cache/vps-setup");
const artifactDir = path.resolve(process.argv[6] || path.join(root, ".cache/vps-setup/performance-macos-20261016/load"));
fs.mkdirSync(artifactDir, { recursive: true });
const runtime = path.join(root, ".cache/vps-test/server");
const env = {};
for (const line of fs.readFileSync(path.join(setup, "test.env"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}
if (env.SERVER_PORT !== "18091" || env.GAME_DB_NAME !== "oldgrowtopia_test") throw new Error("Unexpected test target");

require(path.join(root, "scripts/assert-isolated-test.ts")).assertIsolatedTest(env, root);
const exeName = process.argv[2] || "main-fix.exe";
if (!/^main-[a-z0-9-]+\.exe$/.test(exeName)) throw new Error("exe must be a server/main-*.exe build");
const counts = (process.argv[3] || "25,50,100,120").split(",").map(Number);
const seconds = Number(process.argv[4] || 60), worlds = Number(process.argv[5] || 4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secrets = ["AUTH_SECRET", "ENCRYPTION_KEY", "GAME_DB_PASSWORD", "TEST_PASSWORD"].map((k) => env[k]).filter(Boolean);
const scrub = (text) => secrets.reduce((t, s) => t.replaceAll(s, "[redacted]"), text);

fs.mkdirSync(path.join(runtime, "resources"), { recursive: true });
fs.copyFileSync(path.join(root, "server", exeName), path.join(runtime, "main.exe"));
for (const name of ["libmariadb.dll", "items.dat"]) fs.copyFileSync(path.join(root, "server", name), path.join(runtime, name));
fs.copyFileSync(path.join(root, "server/resources/store.txt"), path.join(runtime, "resources/store.txt"));
fs.writeFileSync(path.join(runtime, "server_data.php"), "server|127.0.0.1\nport|18091\ntype|1\ntype2|1\n#maint|disabled\nloginurl|127.0.0.1:3300\nmeta|oldgrowtopia\nRTENDMARKERBS1001\n");

function token(growId) {
  const payload = `growId|${growId}\nuserId|load-${growId}\nrole|PLAYER\nat|${Date.now()}`;
  const sig = crypto.createHmac("sha256", env.AUTH_SECRET).update(payload).digest("hex");
  return Buffer.from(`${payload}\nsig|${sig}`, "utf8").toString("base64");
}

async function sample(serverPid, clientPid) {
  // Never block the event loop: it must drain the server log pipes during load.
  const proc = cp.spawn("powershell", ["-NoProfile", "-Command",
    `$a = Get-Process -Id ${serverPid} -ErrorAction SilentlyContinue; $b = Get-Process -Id ${clientPid} -ErrorAction SilentlyContinue; @{cpu= $(if ($a) {$a.TotalProcessorTime.TotalMilliseconds} else {$null}); mem=$(if ($a) {$a.WorkingSet64} else {$null}); clientCpu=$(if ($b) {$b.TotalProcessorTime.TotalMilliseconds} else {$null})} | ConvertTo-Json -Compress`],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  let out = ""; proc.stdout.on("data", d => out += d);
  await new Promise(resolve => proc.on("close", resolve));
  try { return { t: Date.now(), ...JSON.parse(out) }; } catch { return null; }
}

async function run(n) {
  const log = path.join(artifactDir, `server-v2-${n}.log`);
  fs.writeFileSync(log, "");
  const stopFile = path.join(runtime, "shutdown.flag");
  fs.rmSync(stopFile, { force: true });
  fs.writeFileSync(path.join(runtime, "mysql_login.txt"), `host|${env.GAME_DB_HOST}\nuser|${env.GAME_DB_USER}\npassword|${env.GAME_DB_PASSWORD}\n`, { mode: 0o600 });
  const server = cp.spawn(path.join(runtime, "main.exe"), [], {
    cwd: runtime, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...env, PATH: `C:\\msys64\\ucrt64\\bin;${process.env.PATH}`, GAME_SHUTDOWN_FILE: stopFile,
      GAME_MAX_CONNECTIONS_PER_IP: "2000", GAME_MAX_PLAYERS: "1000" },
  });
  for (const s of [server.stdout, server.stderr]) s.on("data", (d) => fs.appendFileSync(log, scrub(d.toString())));
  for (let i = 0; i < 120 && !fs.readFileSync(log, "utf8").includes("items.dat parsed"); i++) await sleep(250);

  const names = Array.from({ length: n }, (_, i) => `Ld${n}x${i}`);
  const tsv = path.join(artifactDir, `tokens-v2-${n}.tsv`);
  fs.writeFileSync(tsv, names.map((g) => `${g}\t${token(g)}`).join("\n"), { mode: 0o600 });
  const out = path.join(artifactDir, `client-v2-${n}.json`);
  const samples = [];
  let client = null;
  let sampling = null;
  const timer = setInterval(() => {
    if (sampling || !client) return;
    sampling = sample(server.pid, client.pid).then(s => { if (s) samples.push(s); }).finally(() => { sampling = null; });
  }, 2000);
  client = cp.spawn(path.join(root, ".cache/vps-setup/game-2026-10-10/load/loadclient.exe"), ["127.0.0.1", "18091", tsv, String(n), String(seconds), String(worlds), out],
    { windowsHide: true, stdio: "inherit", env: { ...process.env, PATH: `C:\\msys64\\ucrt64\\bin;${process.env.PATH}` } });
  await new Promise((r) => client.on("close", r));
  clearInterval(timer);
  if (sampling) await sampling;
  fs.rmSync(tsv, { force: true });

  fs.writeFileSync(stopFile, "stop\n");
  for (let i = 0; i < 60 && server.exitCode === null; i++) await sleep(250);
  if (server.exitCode === null) cp.spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  fs.rmSync(path.join(runtime, "mysql_login.txt"), { force: true });

  const text = fs.readFileSync(log, "utf8");
  const slow = text.split(/\r?\n/).filter((l) => l.startsWith("[slow]"));
  const steady = samples.slice(Math.floor(samples.length / 3)); // @note after the logins
  const cpuPercent = key => { const valid = steady.filter(s => typeof s[key] === "number" && Number.isFinite(s[key])); if (valid.length < 2 || valid.at(-1)[key] < valid[0][key]) return null; return Math.round((valid.at(-1)[key] - valid[0][key]) / (valid.at(-1).t - valid[0].t) * 100); };
  const result = { players: n, worlds, candidate_sha256: crypto.createHash("sha256").update(fs.readFileSync(path.join(runtime, "main.exe"))).digest("hex"), measured_at: new Date().toISOString(), client: JSON.parse(fs.readFileSync(out, "utf8")), server_cpu_pct_of_one_core: cpuPercent("cpu"), load_client_cpu_pct_of_one_core: cpuPercent("clientCpu"),
    server_mem_mb_max: Math.round(Math.max(...samples.map((s) => s.mem || 0)) / 1048576), slow_lines: slow.length,
    slow_worst: slow.sort((a, b) => Number(b.match(/(\d+) ms/)?.[1] ?? 0) - Number(a.match(/(\d+) ms/)?.[1] ?? 0)).slice(0, 5) };
  console.log(JSON.stringify(result));
  return result;
}

(async () => {
  const mysql = require(path.join(root, "node_modules/mysql2/promise"));
  const results = [];
  for (const n of counts) {
    results.push(await run(n));
    const conn = await mysql.createConnection({ host: env.GAME_DB_HOST, user: env.GAME_DB_USER, password: env.GAME_DB_PASSWORD, database: env.GAME_DB_NAME });
    await conn.query("DELETE FROM game_sessions WHERE growid LIKE 'Ld%'");
    await conn.query("DELETE FROM daily_logins WHERE growid LIKE 'Ld%'");
    await conn.query("DELETE FROM peer WHERE growid LIKE 'Ld%'");
    await conn.query("DELETE FROM world WHERE name LIKE 'LOAD%'");
    await conn.end();
  }
  fs.writeFileSync(path.join(artifactDir, "load-results-v2.json"), JSON.stringify(results, null, 2));
})();
