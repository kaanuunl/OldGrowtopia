import { NextResponse } from "next/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { placeholderFor } from "@/lib/placeholder";
import { CACHE_DIR, UPSTREAMS } from "@/lib/game-assets";
import { ipFromHeaders } from "@/lib/rate-limit";
import { createCacheWriteBudget, readAssetBody } from "../asset-limits";

/**
 * Endpoint that serves the game assets.
 *
 * On the "Updating items... (n/95)" screen at login the client downloads
 * texture, interface and sound files. The address is announced in the login
 * accept packet (`game/config.ts`).
 *
 * WHY FROM OUR OWN SERVER
 *
 * When we redirected straight to Ubisoft's CDN, loading took minutes: some of
 * the files do NOT exist in that version and the client waits for a timeout on
 * every missing file. With `scripts/cache-warm.mjs` the files are downloaded
 * once into `.cache/growtopia/` and served from disk here. If a file we do
 * not have is asked for, it is fetched from the source and written to disk as
 * well - the second player does not wait.
 *
 * THE UPSTREAM ADDRESS IS KEPT SEPARATE
 *
 * `GAME_CDN_HOST` is the address we ANNOUNCE to the client; if, once it is
 * pointed at our own domain, the source of this endpoint were set equal to it
 * as well, the server would call itself and loop forever. So the source is
 * read from a separate variable whose default is always the real CDN.
 */

export const dynamic = "force-dynamic";

/**
 * Source CDN versions; if the first does not have a file, the others are tried.
 *
 * 0098/150726456789: the path matching OUR items.dat VERSION. It came out of
 * the C++ server's sources and nearly all of the files we were missing are
 * here: tiles_page15+, shop buttons, the event bar and the mp3 files that
 * caused the "A download failed" error. CDNContent63..78 stayed OLDER than
 * our items.dat (v5.47) version, so none of those files were there.
 *
 * StileDevs/growserver-cache: the asset repository the GrowServer team keeps
 * UP TO DATE. Akamai fell BEHIND our `items.dat` (v5.47) version -
 * there is nothing newer under `0098/CDNContent63..78`, and 1000+ files such
 * as `tiles_page15`, shop buttons and the event bar are not there at all.
 * They exist in this repository. It is placed last: Akamai is faster, so it
 * is tried first.
 */
// The source list and the cache folder are shared with avatar rendering: src/lib/game-assets.ts

const DEBUG = process.env.GAME_DEBUG === "1";

/** Longest wait when fetching from the source. */
const UPSTREAM_TIMEOUT_MS = 8000;

/** Content type by file type. */
function contentType(path: string): string {
  if (path.endsWith(".wav")) return "audio/wav";
  if (path.endsWith(".mp3")) return "audio/mpeg";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".xml")) return "text/xml; charset=utf-8";
  if (path.endsWith(".txt")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

/**
 * Path safety.
 *
 * A request containing `..` could read and write outside the cache folder;
 * the request comes from outside, so nothing touches the disk without being validated.
 */
function safeRelative(parts: string[]): string | null {
  const joined = parts.join("/");
  if (!joined || joined.includes("\0")) return null;

  const normalized = normalize(joined).replace(/\\/g, "/");
  if (normalized.startsWith("..") || normalized.includes("../")) return null;
  if (normalized.startsWith("/")) return null;

  return normalized;
}

/**
 * Short-lived memory of files that were not found.
 *
 * The client asks for the same missing file several times. Instead of going
 * to the source every time, it is remembered as "missing" for a while; the
 * second request is answered instantly.
 */
const missCache = new Map<string, number>();
const MISS_TTL_MS = 60 * 60 * 1000;

/**
 * Known missing files are loaded at startup.
 *
 * `npm run cache:warm` writes the files not found at the source into
 * `.cache/missing.json`. Without this list the server asked the source again
 * for the same ~50 files on every restart, and the first player waited
 * ~1.5 seconds per file.
 */
(function seedKnownMisses() {
  const path = join(process.cwd(), ".cache", "missing.json");
  if (!existsSync(path)) return;

  try {
    const list = JSON.parse(readFileSync(path, "utf8")) as string[];
    // Known missing files count as permanent; the TTL is a far-off date
    const forever = Date.now() + 365 * 24 * 60 * 60 * 1000;
    for (const entry of list) if (typeof entry === "string") missCache.set(entry, forever);
    console.log(`[cache] loaded ${list.length} known missing files`);
  } catch (e) {
    console.warn("[cache] could not read missing.json:", e);
  }
})();

/*
 * ABUSE LIMITS - this endpoint is public and fetches from the Ubisoft CDN.
 *
 *   - only the file types and path shapes the client really asks for
 *     (measured: the longest path is under 100 characters, 5 folders deep);
 *   - a budget of source lookups per address and in total (10 minutes): random
 *     names cannot turn the server into a request cannon against the CDN;
 *   - nothing over 32 MB is read, and at most 4 GB is written to disk per
 *     process: a scripted crawl of the whole CDN cannot fill the disk.
 */
const ALLOWED_EXT = new Set(["rttex", "wav", "mp3", "ogg", "xml", "txt", "rcss", "rml", "yaml", "yml", "png", "jpg", "jpeg", "ttf", "otf", "json", "fnt", "dat"]);
const SAFE_PATH = /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/;
const MAX_PATH = 160;
const MAX_DEPTH = 8;

function shapeOk(path: string): boolean {
  return path.length <= MAX_PATH && SAFE_PATH.test(path) && path.split("/").length <= MAX_DEPTH;
}

function typeOk(path: string): boolean {
  return ALLOWED_EXT.has(path.slice(path.lastIndexOf(".") + 1).toLowerCase());
}

const BUDGET_WINDOW_MS = 10 * 60_000;
const GLOBAL_BUDGET = 1500;
const ADDRESS_BUDGET = 400;
const budget = { since: Date.now(), total: 0, byAddress: new Map<string, number>() };

function spendBudget(address: string): boolean {
  const now = Date.now();
  if (now - budget.since > BUDGET_WINDOW_MS) {
    budget.since = now;
    budget.total = 0;
    budget.byAddress.clear();
  }
  const used = budget.byAddress.get(address) ?? 0;
  if (budget.total >= GLOBAL_BUDGET || used >= ADDRESS_BUDGET) return false;
  budget.total++;
  if (budget.byAddress.size < 50_000) budget.byAddress.set(address, used + 1);
  return true;
}

const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_WRITTEN_BYTES = 4 * 1024 * 1024 * 1024;
const writeWithinBudget = createCacheWriteBudget(MAX_WRITTEN_BYTES);

function rememberMiss(path: string) {
  // Do not grow without limit: drop the oldest
  if (missCache.size > 5000) {
    const oldest = missCache.keys().next().value;
    if (oldest) missCache.delete(oldest);
  }
  missCache.set(path, Date.now() + MISS_TTL_MS);
}

/**
 * The file was not found anywhere.
 *
 * THIS ENDPOINT NEVER RETURNS 404.
 *
 * The client does not give up on a 404: it asks for the same file twice more,
 * after ~5 and ~11 seconds, and when the third attempt comes up empty it
 * abandons loading with "A download failed. Please try again." Measured from
 * the log:
 *
 *   11:25:17  MISSING audio/mp3/choir2.mp3
 *   11:25:32  "A download failed"
 *
 * At first we only put placeholders in for textures; loading went from 35/95
 * to 83/95, but SOUND files still got a 404 and the screen broke there. Now a
 * valid answer is produced whatever the type: a transparent texture, a
 * silent sound, an empty script. A piece of music nobody hears is better than
 * a loading that stops halfway.
 *
 * Why these files are missing everywhere: our `items.dat` (v5.47) is newer
 * than the CDN versions we can reach. `tiles_page15..17` and 12 music tracks
 * are not found in any source.
 */
function missing(path: string) {
  const placeholder = placeholderFor(path);

  if (DEBUG) {
    console.log(`[cache] placeholder: ${path} (${placeholder.body.length} bytes)`);
  }

  return new NextResponse(new Uint8Array(placeholder.body), {
    status: 200,
    headers: {
      "Content-Type": placeholder.type,
      "Content-Length": String(placeholder.body.length),
      // Not put in the permanent cache in case the real file appears later
      "Cache-Control": "public, max-age=3600",
    },
  });
}

function serve(body: Buffer, path: string, from: string, maxAge?: number) {
  if (DEBUG) console.log(`[cache] ${from}: ${path} (${body.length} bytes)`);

  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": contentType(path),
      "Content-Length": String(body.length),
      // Asset files never change; the client should not ask again. Our own
      // replacements can be rebuilt, so they are cached for a short time only.
      "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "public, max-age=31536000, immutable",
    },
  });
}

/** Files we replace (same relative paths as the CDN), checked before the cache and the upstreams. */
const OVERRIDE_DIR = join(process.cwd(), "game-overrides");

export async function GET(
  request: Request,
  { params }: { params: Promise<{ segments: string[] }> },
) {
  const { segments } = await params;
  const relative = safeRelative(segments);

  if (!relative || !shapeOk(relative)) {
    return new NextResponse(null, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  // A file type the client never asks for: the harmless placeholder, no lookup
  if (!typeOk(relative)) return missing(relative);

  /*
   * The same file can be requested under two names.
   *
   * items.dat writes some textures without a folder (`tiles_page9.rttex`),
   * while on the CDN they are under `game/`. The cache was written under both
   * names; even so, the other form of the incoming request is tried as well.
   */
  const candidates = relative.includes("/")
    ? [relative]
    : [relative, `game/${relative}`];

  // 0. Our own replacements (OldGrowtopia title, gazette banner - see scripts/brand-textures.mjs)
  for (const candidate of candidates) {
    try {
      const own = await readFile(join(OVERRIDE_DIR, candidate));
      if (own.length) return serve(own, relative, "override", 3600);
    } catch {
      // not replaced
    }
  }

  // 1. From disk
  for (const candidate of candidates) {
    try {
      const cached = await readFile(join(CACHE_DIR, candidate));
      if (cached.length) return serve(cached, relative, "disk");
    } catch {
      // try the next candidate
    }
  }

  // 2. If it was asked for before and not found, do not bother at all
  const missUntil = missCache.get(relative);
  if (missUntil !== undefined) {
    if (missUntil > Date.now()) return missing(relative);
    missCache.delete(relative);
  }

  // Out of lookups for now: answer with the placeholder but do not remember it as missing
  if (!spendBudget(ipFromHeaders(request.headers))) return missing(relative);

  /*
   * 3. From the source - all AT THE SAME TIME.
   *
   * Trying the candidates (two path forms) and the CDN versions one after
   * another meant 6 consecutive timeouts for a missing file: a single request
   * took 4 seconds. With the client waiting that long on every missing file,
   * the loading screen hung for minutes. All of them are sent in parallel and
   * the first successful answer wins.
   */
  const attempts: Array<{ candidate: string; url: string }> = [];
  for (const candidate of candidates) {
    for (const base of UPSTREAMS) attempts.push({ candidate, url: base + candidate });
  }

  const results = await Promise.all(
    attempts.map(async ({ candidate, url }) => {
      try {
        const response = await fetch(url, {
          cache: "no-store",
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
        const body = await readAssetBody(response, MAX_FILE_BYTES);
        return body ? { candidate, body } : null;
      } catch {
        return null;
      }
    }),
  );

  const hit = results.find((r) => r !== null);

  if (hit) {
    // Write to disk - keep serving the request even if we cannot write (or the disk quota is used up)
    try {
      await writeWithinBudget(hit.body.length, async () => {
        const dest = join(CACHE_DIR, hit.candidate);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, hit.body);
      });
    } catch (e) {
      console.warn(`[cache] could not write to disk: ${hit.candidate}`, e);
    }

    return serve(hit.body, relative, "upstream");
  }

  // Mark it so we do not look again
  rememberMiss(relative);

  return missing(relative);
}
