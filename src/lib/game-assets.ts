import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * GAME ASSETS (textures, sounds) - cache folder and source CDNs.
 *
 * The `/cache/...` endpoint (files the client downloads) and the avatar
 * rendering on the site use the same files; both read from the same list.
 */

/**
 * Source CDN versions; if the first does not have a file, the others are tried.
 * For details see: src/app/cache/[...segments]/route.ts
 */
export const UPSTREAMS = (
  process.env.GAME_CDN_UPSTREAM ??
  [
    "https://ubistatic-a.akamaihd.net/0098/150726456789/cache/",
    "https://ubistatic-a.akamaihd.net/0098/CDNContent78/cache/",
    "https://ubistatic-a.akamaihd.net/0098/CDNContent70/cache/",
    "https://ubistatic-a.akamaihd.net/0098/CDNContent63/cache/",
    // The GrowServer team's up-to-date asset repository - 1000+ files that are
    // not on Akamai (tiles_page15+, shop buttons, the event bar) are here.
    "https://raw.githubusercontent.com/StileDevs/growserver-cache/main/public/growtopia/",
  ].join(",")
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export const CACHE_DIR = join(process.cwd(), ".cache", "growtopia");

/** In-memory cache - so the same texture is not read again for every avatar. */
const memory = new Map<string, Buffer | null>();

/**
 * Fetches a game file: first from disk, otherwise from the source (and writes it to disk).
 * `null` if it cannot be found.
 */
export async function loadGameAsset(relative: string): Promise<Buffer | null> {
  if (relative.includes("..")) return null;
  if (memory.has(relative)) return memory.get(relative) ?? null;

  const candidates = relative.includes("/") ? [relative] : [`game/${relative}`, relative];
  for (const candidate of candidates) {
    try {
      const body = await readFile(join(CACHE_DIR, candidate));
      if (body.length) {
        memory.set(relative, body);
        return body;
      }
    } catch {
      // try the source
    }
  }

  for (const candidate of candidates) {
    for (const base of UPSTREAMS) {
      try {
        const response = await fetch(base + candidate, { cache: "no-store", signal: AbortSignal.timeout(8000) });
        if (!response.ok) continue;
        const body = Buffer.from(await response.arrayBuffer());
        if (!body.length) continue;
        try {
          const dest = join(CACHE_DIR, candidate);
          await mkdir(dirname(dest), { recursive: true });
          await writeFile(dest, body);
        } catch {
          // used even if it could not be written to disk
        }
        memory.set(relative, body);
        return body;
      } catch {
        // next source
      }
    }
  }
  return null; // @note a not-found result is not saved: it is retried once the network recovers
}
