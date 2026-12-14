/**
 * pm2 process definitions (Windows VDS).
 *
 *   npm run build                        # build FIRST (outside pm2)
 *   npx pm2 start ecosystem.config.cjs   # start everything
 *   npx pm2 logs game-server             # game server logs
 *   npx pm2 restart site-80              # a single process
 *   npx pm2 stop all                     # stop everything
 *
 * Game server choice (each needs UDP 17091, only one runs at a time):
 *
 *   GAME_SERVER="cpp"     the C++ game server, MariaDB (default)
 *   GAME_SERVER="dev"     the TypeScript dev server, SQLite (local development; "oyun" still works)
 *
 * Next.js listens only on loopback 3000 for the Cloudflare tunnel.
 * The restricted proxy exposes game discovery/configuration on 80 and 443.
 *
 * Renamed 2026-10-03 (English names): run `npx pm2 delete oyun-sunucusu oyun`
 * once on a machine that still has the old process names.
 */
const path = require("node:path");
const fs = require("node:fs");

/**
 * Reads one value from .env.
 *
 * pm2 does not load dotenv files; the site reads its own through Next.js,
 * but the C++ server is a native binary and needs the value as an
 * environment variable.
 */
function envValue(key) {
  return config[key] ?? "";
}

// Native/proxy processes need the same environment precedence as Next.js.
const config = {};
for (const name of [".env", ".env.local"]) {
  const file = path.join(__dirname, name);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/);
    if (match) config[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}

/*
 * Next runs through the `scripts/next.cjs` wrapper, not directly: on
 * Node 24 + Windows, building and running break with EISDIR on random
 * files without its `readlink` patch. Details in that file.
 */
const next = path.join(__dirname, "scripts", "next.cjs");
const tsx = path.join(__dirname, "node_modules", "tsx", "dist", "cli.mjs");

/** The same site on another port. */
const site = (name, port) => ({
  name,
  script: next,
  args: `start -p ${port} --hostname 127.0.0.1`,
  cwd: __dirname,
  env: { ...config, NODE_ENV: "production", GAME_DEBUG: "0" },
  autorestart: true,
  max_restarts: 10,
  time: true,
});

/*
 * Which game server?
 *
 * Each one needs UDP 17091, so ONLY ONE can run at a time. pm2 starts every
 * app of this list unless `--only` is given, so the choice is a variable:
 *
 *     npx pm2 start ecosystem.config.cjs                 # C++ game server (default)
 *     $env:GAME_SERVER="dev"; npx pm2 start ecosystem.config.cjs
 */
const chosen = (process.env.GAME_SERVER || envValue("GAME_SERVER") || "cpp").toLowerCase();
const GAME_SERVER = chosen === "oyun" ? "dev" : chosen; // @note "oyun" = the old name of "dev"

module.exports = {
  apps: [
    site("site-3000", 3000),
    {
      // Terminates TLS on 443 and forwards to site-3000: encrypts the leg
      // between Cloudflare and this server.
      name: "proxy",
      script: path.join(__dirname, "proxy", "tls.mjs"),
      cwd: __dirname,
      env: {
        ...config, NODE_ENV: "production", TLS_TARGET_HOST: "127.0.0.1", TLS_TARGET_PORT: "3000", GAME_DEBUG: "0",
        TLS_ALLOW: "^/(growtopia/server_data\\.php|api/config/(surge|shadowrocket|quantumult|loon|hosts))/?$",
        HTTP_PORTS: "80",
        HTTP_ALLOW: "^/(growtopia/server_data\\.php|api/config/(surge|shadowrocket|quantumult|loon|hosts))/?$",
      },
      autorestart: true,
      max_restarts: 10,
      time: true,
    },
    {
      /*
        Security watch and log keeper (scripts/ops-monitor.mjs): Windows events,
        the RDP guard, PM2 health and resources -> security_events / ops_status /
        ops_metrics, and the daily logs under logs/<game|site|system|vps>.
        Opens no port; runs as the stack task's account (needed for the Security log).
      */
      name: "ops-monitor",
      script: path.join(__dirname, "scripts", "ops-monitor.mjs"),
      cwd: __dirname,
      env: { ...config, NODE_ENV: "production" },
      autorestart: true,
      max_restarts: 10,
      time: true,
    },
    {
      /*
        Automatic backups and rollback (scripts/ops-backup.mjs): the game and
        site databases, settings and VPS configuration every 3 hours into
        data/backups (Administrators + SYSTEM only), and the founder panel's
        signed rollback requests. Opens no port.
      */
      name: "ops-backup",
      script: path.join(__dirname, "scripts", "ops-backup.mjs"),
      cwd: __dirname,
      env: { ...config, NODE_ENV: "production" },
      autorestart: true,
      max_restarts: 10,
      time: true,
    },
    ...(GAME_SERVER === "dev" ? [] : [{
      name: "game-server",
      script: path.join(__dirname, "scripts", "server.cjs"),
      cwd: __dirname,
      shutdown_with_message: true,
      kill_timeout: 40000,
      env: { ...config, NODE_ENV: "production", GAME_SERVER, AUTH_SECRET: process.env.AUTH_SECRET || envValue("AUTH_SECRET") },
      autorestart: true,
      max_restarts: 10,
      time: true,
    }]),
    ...(GAME_SERVER === "dev" ? [{
      /*
        TypeScript game server (a GrowServer port).

        Production runs the C++ game server; this entry starts only with
        GAME_SERVER="dev". It uses the site's SQLite file as its database and
        needs no MariaDB, which makes it handy for local development.
      */
      name: "dev-game",
      script: tsx,
      args: "game/server.ts",
      cwd: __dirname,
      env: {
        NODE_ENV: "production",
        /*
         * Log level: "debug" prints every packet (hundreds of lines per
         * second); keep "info" outside of debugging.
         */
        GAME_LOG_LEVEL: "info",
        /*
         * Asset CDN: empty uses the default in `game/config.ts` (Growtopia's
         * own CDN). For our own domain set GAME_CDN_HOST and
         * GAME_CDN_PATH="cache/"; requests then go through the `/cache/[...]`
         * route and are cached on disk.
         */
        // GAME_CDN_HOST: "oldgrowtopia.com",
        // GAME_CDN_PATH: "cache/",
      },
      autorestart: true,
      max_restarts: 10,
      time: true,
    }] : []),
  ],
};
