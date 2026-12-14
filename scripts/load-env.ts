import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Loads the .env files into the Node environment.
 *
 * Next.js and `game/env.ts` do this themselves; it is needed for
 * standalone scripts. The order is the SAME as Next.js: `.env.local` wins,
 * `.env` stays underneath, and a value given from the shell overrides both.
 *
 * ---------------------------------------------------------------------
 * WHY "leave it alone if it is already set" IS NOT ENOUGH
 *
 * As soon as `@prisma/client` is imported it loads the `.env` file into
 * process.env ITSELF - and only `.env`, not `.env.local`.
 * Measurement:
 *
 *     node -e "console.log(process.env.GAME_PUBLIC_HOST);
 *              require('@prisma/client');
 *              console.log(process.env.GAME_PUBLIC_HOST)"
 *     -> undefined
 *     -> 203.0.113.10        (production value in .env)
 *
 * Scripts put the `loadEnv()` call at the very top, but ESM imports are
 * evaluated BEFORE the module body: Prisma's load always happens first.
 * The old condition (`if (!process.env[key])`) saw the value as set and
 * skipped `.env.local`; the result was that on a local setup the tests
 * silently ran against the PRODUCTION addresses:
 *
 *     GAME_PUBLIC_HOST = 203.0.113.10      (.env.local: 127.0.0.1)
 *     LOGIN_HOST       = oldgrowtopia.com    (.env.local: localhost:3111)
 *
 * So the rule is: if the value in process.env comes from a LOWER-priority
 * env file (meaning another loader stamped it), it is overridden with the
 * value of the higher-priority file. Values coming from the shell are not
 * found in any env file, so they are left untouched -
 * `SMOKE_BASE=... npm run test:smoke` keeps working.
 * ---------------------------------------------------------------------
 *
 * The path is derived from the script's own location: run from any folder,
 * not only through `npm run`, it still finds the right file.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Parses one env file. Returns an empty map if the file does not exist. */
function parse(file: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!fs.existsSync(file)) return out;

  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;

    const key = trimmed.slice(0, eq).trim();
    const value = trimmed
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");

    // For a key repeated in the same file the first line wins - like dotenv
    if (!out.has(key)) out.set(key, value);
  }
  return out;
}

/**
 * @param files Env files in priority order; the first has the highest priority.
 *   If left empty, `.env.local` and `.env` are read.
 */
export function loadEnv(...files: string[]) {
  const list = files.length ? files : [".env.local", ".env"];
  const parsed = list.map((name) => parse(path.isAbsolute(name) ? name : path.join(ROOT, name)));

  for (let i = 0; i < parsed.length; i++) {
    for (const [key, value] of parsed[i]) {
      const current = process.env[key];

      // Not defined at all: write directly. `=== undefined` on purpose -
      // `!current` would also count the empty string as "undefined" and a setting
      // deliberately left empty (GAME_MAINTENANCE="") would be filled from the file underneath.
      if (current === undefined) {
        process.env[key] = value;
        continue;
      }

      // Set, but the value comes from a LOWER-priority env file: another
      // loader (Prisma) stamped it, so overwrite it.
      const fromLowerPriorityFile = parsed.slice(i + 1).some((m) => m.get(key) === current);
      if (fromLowerPriorityFile) process.env[key] = value;
    }
  }
}
