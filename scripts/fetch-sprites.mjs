/**
 * Downloads Growtopia item sprites from the Growtopia Wiki (Fandom).
 *
 *   node scripts/index-sprites.mjs     # build the index first (once is enough)
 *   node scripts/fetch-sprites.mjs     # download the missing sprites
 *   node scripts/fetch-sprites.mjs --force
 *
 * How it works:
 *   1. scripts/sprite-index.json holds the "<Item Name> -> CDN address" mapping.
 *      This index contains only the real in-game sprite sheets on the wiki
 *      ("<Name> Sprites.png"); files like screenshots or photos are never used.
 *   2. The sheet is downloaded and the first 32x32 tile (the item's icon) is cropped.
 *   3. It is upscaled to 64x64 with nearest-neighbor and saved as public/items/<slug>.png.
 *
 * The images belong to Growtopia (Ubisoft); they are pulled from the community wiki for reference.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";


const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public", "items");
const indexFile = path.join(root, "scripts", "sprite-index.json");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";

const TILE = 32; // Growtopia sprite sheet tile size
const OUT = 64; // size of the saved PNG (2x nearest)

const force = process.argv.includes("--force");

if (!fs.existsSync(indexFile)) {
  console.error("sprite-index.json is missing. Run this first: node scripts/index-sprites.mjs");
  process.exit(1);
}

const index = JSON.parse(fs.readFileSync(indexFile, "utf8"));

const catalogFile = path.join(root, "prisma", "items.generated.json");
const ITEMS = fs.existsSync(catalogFile)
  ? JSON.parse(fs.readFileSync(catalogFile, "utf8"))
  : Object.keys(index).map((name) => ({
      name,
      slug: name.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
    }));
fs.mkdirSync(outDir, { recursive: true });

/** Measures how much of a 32x32 tile is filled (not transparent). */
async function coverage(buffer, left, top, size) {
  const { data, info } = await sharp(buffer)
    .ensureAlpha()
    .extract({ left, top, width: size, height: size })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let on = 0;
  for (let i = 3; i < data.length; i += info.channels) if (data[i] > 16) on++;
  return on / (info.width * info.height);
}

/**
 * Picks the most representative 32x32 tile in the sheet.
 * Uses the first tile if it is filled enough (the canonical icon); otherwise looks for the fullest tile.
 */
async function pickFrame(buffer, w, h) {
  const size = Math.min(TILE, w, h);
  const cols = Math.max(1, Math.floor(w / size));
  const rows = Math.max(1, Math.floor(h / size));

  const first = await coverage(buffer, 0, 0, size);
  if (first >= 0.12) return { left: 0, top: 0, size, coverage: first, frame: "0" };

  let best = { left: 0, top: 0, size, coverage: first, frame: "0" };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === 0 && c === 0) continue;
      const cov = await coverage(buffer, c * size, r * size, size);
      if (cov > best.coverage) best = { left: c * size, top: r * size, size, coverage: cov, frame: `${c},${r}` };
    }
  }
  return best;
}

/** Crops the suitable tile from the sprite sheet and saves it as a PNG. */
async function saveIcon(buffer, dest) {
  const meta = await sharp(buffer).metadata();
  const w = meta.width ?? TILE;
  const h = meta.height ?? TILE;

  let pipeline = sharp(buffer).ensureAlpha();
  let frame = "full";

  if (w > TILE || h > TILE) {
    const pick = await pickFrame(buffer, w, h);
    pipeline = pipeline.extract({ left: pick.left, top: pick.top, width: pick.size, height: pick.size });
    frame = `tile ${pick.frame}`;
  }

  const finish = (p) =>
    p
      .resize(OUT, OUT, { kernel: "nearest", fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toFile(dest);

  // trim() trims blank margins but throws on a fully transparent tile - try safely
  let info;
  try {
    info = await finish(pipeline.clone().trim({ threshold: 1 }));
  } catch {
    info = await finish(pipeline);
  }

  return { source: `${w}x${h}`, frame, bytes: info.size };
}

console.log(`Downloading sprites for ${ITEMS.length} items...\n`);

let ok = 0;
let skipped = 0;
const missing = [];

for (const item of ITEMS) {
  const dest = path.join(outDir, `${item.slug}.png`);
  if (!force && fs.existsSync(dest)) {
    skipped++;
    continue;
  }

  const url = item.spriteUrl ?? index[item.name];
  if (!url) {
    missing.push(item.slug);
    console.log(`  x ${item.slug.padEnd(28)} not in the index (${item.name})`);
    continue;
  }

  try {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`http ${res.status}`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const info = await saveIcon(buffer, dest);
    ok++;
    console.log(`  + ${item.slug.padEnd(28)} ${info.source.padEnd(9)} ${info.frame.padEnd(10)} ${item.name}`);
  } catch (err) {
    missing.push(item.slug);
    console.log(`  x ${item.slug.padEnd(28)} error: ${String(err.message).slice(0, 40)}`);
  }

  await new Promise((r) => setTimeout(r, 150)); // be kind to the wiki
}

console.log(`\ndownloaded: ${ok}   skipped: ${skipped}   missing: ${missing.length}`);
if (missing.length) console.log(`missing: ${missing.join(", ")}`);
console.log("\nTo refresh the image paths in the database: npm run db:seed");
