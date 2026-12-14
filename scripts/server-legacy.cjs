/**
 * Launcher for the C++ server (the C++ game server).
 *
 *     npm run server
 *
 * Why a wrapper is needed: when `server/main.exe` is run directly, three
 * things are missing and ALL THREE BREAK SILENTLY.
 *
 *   1. AUTH_SECRET  The `ltoken` the site issues is signed with this key
 *                   and the game side verifies it with the same key
 *                   (include/tools/site_token.cpp). If it comes empty, NO
 *                   token is accepted: the player logs in, the client
 *                   connects and gets "Could not verify your login".
 *                   pm2 supplied this value, running it by hand did not.
 *
 *   2. PATH         The OpenSSL and libstdc++ DLLs are in MSYS2's ucrt64
 *                   folder. Without it the process dies at startup with
 *                   "0xc0000135" before printing anything.
 *
 *   3. Working      items.dat, server_data.php, mysql_login.txt and
 *      directory    resources/ are read with RELATIVE paths; when started
 *                   from another folder the item data stays empty.
 *
 * MariaDB must also be running (default 127.0.0.1:3306). The server sets up
 * the schema itself - `CREATE DATABASE IF NOT EXISTS oldgrowtopia` and the
 * tables are in include/database/database.cpp.
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const GAME_DIR = path.join(ROOT, "server");
const EXE = path.join(GAME_DIR, process.platform === "win32" ? "main.exe" : "main.out");

/** `.env.local` first, `.env` after - the same order as Next.js and game/env.ts. */
function envValue(key, fallback = "") {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) continue;

    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const eq = trimmed.indexOf("=");
      if (eq < 1) continue;
      if (trimmed.slice(0, eq).trim() !== key) continue;

      return trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
    }
  }
  return fallback;
}

if (!fs.existsSync(EXE)) {
  console.error(`C++ server executable not found: ${EXE}`);
  console.error("To build (MSYS2 ucrt64):");
  console.error("  cd server");
  console.error("  PATH=/c/msys64/ucrt64/bin:/c/msys64/usr/bin:$PATH make OS=Windows_NT -j4");
  process.exit(1);
}

const secret = process.env.AUTH_SECRET || envValue("AUTH_SECRET");
if (!secret) {
  console.error("AUTH_SECRET is empty: put it in .env or .env.local.");
  console.error("Without it the server starts but no player can log in.");
  process.exit(1);
}

const gameDbEnv = {};
for (const suffix of ["HOST", "PORT", "USER", "PASSWORD", "NAME"]) {
  const key = `GAME_DB_${suffix}`;
  const value = process.env[key] ?? envValue(key, null);
  if (value !== null) gameDbEnv[key] = value;
}

const MSYS2 = "C:\\msys64\\ucrt64\\bin";
if (process.platform === "win32" && !fs.existsSync(MSYS2)) {
  console.warn(`Warning: ${MSYS2} not found - the required DLLs may be missing.`);
}

// A cooperative stop also works on Windows, where child.kill() terminates immediately.
const shutdownFile = path.join(GAME_DIR, `.shutdown-${process.pid}.request`);
fs.rmSync(shutdownFile, { force: true });
let stopping = false;
let killTimer;
const child = spawn(EXE, process.argv.slice(2), {
  cwd: GAME_DIR,
  stdio: "inherit",
  env: {
    ...process.env,
    ...gameDbEnv,
    PATH: process.platform === "win32" ? `${MSYS2};${process.env.PATH ?? ""}` : process.env.PATH,
    AUTH_SECRET: secret,
    GAME_SHUTDOWN_FILE: shutdownFile,
  },
});

function stop() {
  if (stopping) return;
  stopping = true;
  try { fs.writeFileSync(shutdownFile, "shutdown\n", { mode: 0o600 }); }
  catch (error) { console.error("Shutdown request could not be written:", error.message); child.kill("SIGTERM"); }
  killTimer = setTimeout(() => child.kill("SIGKILL"), 35000);
  killTimer.unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("message", message => { if (message === "shutdown") stop(); });
function cleanup() { clearTimeout(killTimer); fs.rmSync(shutdownFile, { force: true }); }

child.on("error", (err) => {
  cleanup();
  console.error("Could not start the C++ server:", err.message);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  cleanup();
  process.exit(signal ? 1 : (code ?? 0));
});
