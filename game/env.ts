import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Environment variables of the game server.
 *
 * Next.js reads `.env` itself; the game server is a standalone Node
 * process and does not. The login token signature must be verified with
 * the SAME AUTH_SECRET as the site - if this file is not loaded, a real
 * client can never get in.
 *
 * This module is imported FIRST for its side effect: it runs before the
 * others and fills in the variables.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

for (const name of [".env.local", ".env"]) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) continue;

  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;

    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");

    /*
     * The first definition wins: a value coming from pm2 must not be overridden
     * by .env, and `.env.local` overrides `.env` (list order above).
     *
     * The check is `=== undefined`, NOT `!process.env[key]`: the latter also
     * treated the empty string as "undefined". A setting deliberately left
     * empty in `.env.local` (example: GAME_MAINTENANCE="" to turn maintenance
     * mode off) was therefore filled from the non-empty value in `.env`, and
     * the local server started with the maintenance message - the line written
     * to turn it off did the opposite.
     */
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
