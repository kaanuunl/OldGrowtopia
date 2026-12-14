/**
 * Pins the CDN copies of the files that game clients download at login.
 *
 *   node scripts/pin-cdn-files.mjs <path to the client's Resources folder>
 *   (e.g. Growtopia.app/Contents/Resources from the official Mac client)
 *
 * At every login the client hashes (Proton HashString) its copy of each file an
 * item names in items.dat - texture ("game/" + name) and extraFile - and
 * downloads the file from our CDN when that differs from the hash in items.dat.
 * Our CDN serves other versions of some of those files than the ones items.dat
 * describes, so the downloaded copy never matched and the client fetched the
 * same ~50 files again at every login.
 *
 * For every file whose bundled copy does not match items.dat (so clients
 * download it) this stores the copy our CDN serves under game-overrides/ - the
 * CDN serves that folder first - unless we already replace the file, and then
 * rewrites game-overrides/hashes.txt. The game server writes those hashes into
 * the items.dat it sends, so each client downloads each file once.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { ItemsDat } from "grow-items";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "game-overrides");
const CACHE = join(ROOT, ".cache", "growtopia");
const UPSTREAMS = [
  "https://ubistatic-a.akamaihd.net/0098/150726456789/cache/",
  "https://ubistatic-a.akamaihd.net/0098/CDNContent78/cache/",
  "https://ubistatic-a.akamaihd.net/0098/CDNContent70/cache/",
  "https://ubistatic-a.akamaihd.net/0098/CDNContent63/cache/",
  "https://raw.githubusercontent.com/StileDevs/growserver-cache/main/public/growtopia/",
];

/** Proton HashString - the client's file hash. */
export function hashString(buffer) {
  let acc = 0x55555555;
  for (const byte of buffer) acc = (((acc << 5) | (acc >>> 27)) + byte) >>> 0;
  return acc >>> 0;
}

/** Rewrites hashes.txt for every file in game-overrides/. */
export async function writeOverrideHashes(dir = OUT) {
  const lines = [];
  const walk = async (folder) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue; // @note .DS_Store and friends (macOS) are never served
      const full = join(folder, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (full !== join(dir, "hashes.txt")) lines.push(`${relative(dir, full)}|${hashString(await readFile(full))}`);
    }
  };
  await walk(dir);
  lines.sort();
  await writeFile(join(dir, "hashes.txt"), lines.join("\n") + "\n");
  return lines.length;
}

/** The copy our CDN serves: the shared cache, else the first upstream that has it. */
async function cdnCopy(name) {
  const cached = join(CACHE, name);
  if (existsSync(cached)) return readFile(cached);
  for (const base of UPSTREAMS) {
    try {
      const response = await fetch(base + name, { signal: AbortSignal.timeout(15000) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
    } catch { /* next upstream */ }
  }
  return null;
}

async function main() {
  const bundle = process.argv[2];
  if (!bundle || !existsSync(bundle)) throw new Error("usage: node scripts/pin-cdn-files.mjs <client Resources folder>");

  const dat = new ItemsDat([...readFileSync(join(ROOT, "server", "items.dat"))]);
  await dat.decode();
  const expected = new Map();
  for (const item of dat.meta.items.values()) {
    if (item.texture && item.textureHash) expected.set(`game/${item.texture}`, Number(item.textureHash) >>> 0);
    // .mp3 hashes are zeroed by the server (the client skips them)
    if (item.extraFile && item.extraFileHash && !item.extraFile.endsWith(".mp3")) expected.set(item.extraFile, Number(item.extraFileHash) >>> 0);
  }

  let pinned = 0, matching = 0, ours = 0, missing = 0;
  for (const [name, hash] of expected) {
    const bundled = join(bundle, name);
    if (existsSync(bundled) && hashString(readFileSync(bundled)) === hash) continue; // @note never downloaded
    if (existsSync(join(OUT, name))) { ours++; continue; } // @note we replace it (brand files)
    const copy = await cdnCopy(name);
    if (!copy) { missing++; console.warn(`not on any CDN: ${name}`); continue; }
    if (hashString(copy) === hash) { matching++; continue; } // @note downloaded once already
    await mkdir(dirname(join(OUT, name)), { recursive: true });
    await writeFile(join(OUT, name), copy);
    pinned++;
  }
  const listed = await writeOverrideHashes();
  console.log(JSON.stringify({ referenced: expected.size, pinned, alreadyMatching: matching, replacedByUs: ours, missing, hashesListed: listed }));
}

if (process.argv[1] === new URL(import.meta.url).pathname) await main();
