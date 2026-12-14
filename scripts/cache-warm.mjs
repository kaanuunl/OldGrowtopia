/**
 * Pre-fills the Growtopia asset cache.
 *
 *   node scripts/cache-warm.mjs           # download the missing ones
 *   node scripts/cache-warm.mjs --force   # download everything again
 *   node scripts/cache-warm.mjs --list    # only write the list, no download
 *
 * WHY IT IS NEEDED
 *
 * At login the client downloads textures on the "Updating items... (n/95)"
 * screen. These files live on Ubisoft's CDN and are fetched one by one from
 * the player's phone: some take 5-35 seconds, some do not exist in that
 * version at all and the client waits for the timeout before moving on. The
 * result is minutes stuck on the loading screen.
 *
 * Solution: download the files ONCE to here and serve them from our own
 * server through the `/cache/[...]` endpoint. The first player does not
 * wait, the files are already on disk.
 *
 * WHERE THE LIST COMES FROM
 *
 * It is not made up: the `texture`, `extraFile`, `texture2` and
 * `extraTexture` fields of every item in `data/items.dat` are read - this is
 * the exact list of files the game really asks for. On top of that come the
 * interface and sound files the client fetches in every case.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { ItemsDat } from "grow-items";

const ROOT = process.cwd();
const CACHE_DIR = join(ROOT, ".cache", "growtopia");

const FORCE = process.argv.includes("--force");
const LIST_ONLY = process.argv.includes("--list");

/**
 * CDN versions to try.
 *
 * Newest first. If a file is missing in one version it may exist in an
 * older one; since the client waits for a timeout on a missing file, this
 * fallback directly shortens the loading time.
 *
 * 0098/150726456789: the path that matches OUR items.dat VERSION.
 * It came out of the C++ server sources and almost everything we were
 * missing is here: tiles_page15+, shop buttons, the event bar and the mp3
 * files that caused the "A download failed" error.
 * CDNContent63..78 stayed OLDER than our items.dat (v5.47) version, so
 * none of those files were there.
 *
 * StileDevs/growserver-cache: the asset repository the GrowServer team
 * keeps CURRENT. Akamai stayed OLDER than our `items.dat` (v5.47) version -
 * there is nothing newer under `0098/CDNContent63..78`, and 1000+ files such
 * as `tiles_page15`, the shop buttons and the event bar are not there at
 * all. This repository has them. It is put last: Akamai is faster, so it is
 * tried first.
 */
const UPSTREAMS = [
  "https://ubistatic-a.akamaihd.net/0098/150726456789/cache/",
  "https://ubistatic-a.akamaihd.net/0098/CDNContent78/cache/",
  "https://ubistatic-a.akamaihd.net/0098/CDNContent70/cache/",
  "https://ubistatic-a.akamaihd.net/0098/CDNContent63/cache/",
  "https://raw.githubusercontent.com/StileDevs/growserver-cache/main/public/growtopia/",
];

/** Files the client asks for independently of the item textures. */
const ALWAYS = [
  "audio/door_open.wav",
  "audio/door_shut.wav",
  "audio/teleport.wav",
  "audio/punch.wav",
  "audio/dig.wav",
  "audio/hit.wav",
  "audio/change_clothes.wav",
  "audio/construct.wav",
  "audio/harvest.wav",
  "audio/success.wav",
  "audio/cant_place_tile.wav",
  "audio/steps.wav",
  "audio/water_move.wav",
  "audio/bgm.wav",
  "audio/mp3/about_theme.mp3",
];

/** Collects all texture paths in items.dat. */
async function texturePaths() {
  const datPath = join(ROOT, "data", "items.dat");
  if (!existsSync(datPath)) {
    console.error(`data/items.dat missing: ${datPath}`);
    process.exit(1);
  }

  const dat = new ItemsDat(Array.from(readFileSync(datPath)));
  await dat.decode();

  const paths = new Set(ALWAYS);

  for (const [, item] of dat.meta.items) {
    for (const key of ["texture", "extraFile", "texture2", "extraTexture", "itemRenderer"]) {
      const value = item[key];
      // There are empty and meaningless values; we expect at least one dot and one slash
      if (typeof value !== "string") continue;
      const clean = value.trim().replace(/^\/+/, "");
      if (clean.length < 5 || !clean.includes(".")) continue;
      if (clean.includes("..") || clean.includes("\\")) continue;
      paths.add(clean);
    }
  }

  return [...paths].sort();
}

/**
 * Path forms to try.
 *
 * items.dat writes some textures without a folder (`tiles_page9.rttex`);
 * on the CDN they live under `game/`. Since the client faces the same
 * ambiguity, both forms are tried.
 */
function variants(relative) {
  if (relative.includes("/")) return [relative];
  return [`game/${relative}`, relative];
}

/** Downloads a single file; cycles through the path forms and CDN versions. */
async function fetchOne(relative) {
  for (const path of variants(relative)) {
    for (const base of UPSTREAMS) {
      let res;
      try {
        res = await fetch(base + path, { redirect: "follow" });
      } catch {
        continue;
      }
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 0) return { buf, base, path };
      }
    }
  }
  return null;
}

async function main() {
  const list = await texturePaths();
  console.log(`${list.length} file paths extracted from items.dat`);

  if (LIST_ONLY) {
    for (const p of list) console.log(p);
    return;
  }

  let downloaded = 0;
  let cached = 0;
  let missing = 0;
  let bytes = 0;

  /*
   * Concurrent downloads.
   *
   * Downloading one by one takes hours for 3000+ files; Akamai handles
   * parallel requests comfortably. 12 concurrent requests is a reasonable
   * balance.
   */
  const CONCURRENCY = 12;
  let index = 0;
  const missingList = [];

  async function worker() {
    for (;;) {
      const i = index++;
      if (i >= list.length) return;

      const relative = list[i];
      const local = join(CACHE_DIR, relative.includes("/") ? relative : `game/${relative}`);

      if (!FORCE && existsSync(local) && statSync(local).size > 0) {
        cached++;
        continue;
      }

      const got = await fetchOne(relative);

      if (!got) {
        missing++;
        missingList.push(relative);
        continue;
      }

      /*
       * Written to the path where it was found.
       *
       * `tiles_page9.rttex` lives on the CDN as `game/tiles_page9.rttex`; it is
       * written under both names so the client finds it whichever form it asks
       * for.
       */
      for (const target of new Set([relative, got.path])) {
        const dest = join(CACHE_DIR, target);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, got.buf);
      }
      downloaded++;
      bytes += got.buf.length;

      if (downloaded % 100 === 0) {
        console.log(`  ${downloaded} downloaded, ${cached} already present, ${missing} not found`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  console.log(
    `\nDone: ${downloaded} downloaded (${(bytes / 1024 / 1024).toFixed(1)} MB), ` +
      `${cached} already present, ${missing} not at the source`,
  );

  /*
   * The missing list is written to disk.
   *
   * The `/cache/[...]` endpoint reads this at startup and returns a
   * placeholder directly; so every time the server restarts, the source is
   * not asked again for the same ~50 files (~1.5 seconds per file).
   */
  const missPath = join(ROOT, ".cache", "missing.json");
  mkdirSync(dirname(missPath), { recursive: true });
  writeFileSync(missPath, JSON.stringify(missingList.sort(), null, 1));
  console.log(`\nMissing list written: ${missPath} (${missingList.length} entries)`);

  if (missingList.length) {
    console.log("\nNot found at the source (the client uses its own bundled copies of these):");
    for (const p of missingList.slice(0, 20)) console.log(`  ${p}`);
    if (missingList.length > 20) console.log(`  ... and ${missingList.length - 20} more`);
  }

  console.log(`\nCache: ${CACHE_DIR}`);
}

await main();
