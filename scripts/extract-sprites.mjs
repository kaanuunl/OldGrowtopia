/**
 * Cuts ALL item sprites out of the game's texture sheets.
 *
 *   node scripts/extract-sprites.mjs <texture-folder> [--force]
 *
 * For every item, items.dat holds the texture file name and the tile
 * coordinates (example: World Lock -> tiles_page1.rttex, x=0, y=12) but not
 * the image itself. The images are in the .rttex files in the game's cache
 * folder.
 *
 * Usage:
 *   1. Convert the .rttex files in the Growtopia cache folder to PNG
 *      (for example with Nenkai/RTPackConverter or a similar tool).
 *      The result is files like tiles_page1.png, player_hair.png ...
 *   2. Run this script, giving it that folder:
 *      node scripts/extract-sprites.mjs C:\\growtopia\\cache-png
 *
 * For every item a 32x32 tile is cut and written as a 64x64 PNG under
 * public/items/<slug>.png. textureFile / textureX / textureY in the database
 * are used.
 *
 * Note: The texture files are game assets and are not distributed in this
 * repository; use your own server's files.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public", "items");
const db = new PrismaClient();

const TILE = 32; // In the Growtopia texture sheets one tile is 32x32
const OUT = 64;

const srcDir = process.argv[2];
const force = process.argv.includes("--force");

if (!srcDir || srcDir.startsWith("--")) {
  console.error("Usage: node scripts/extract-sprites.mjs <texture-folder> [--force]");
  console.error("The folder must contain PNGs converted from .rttex files (like tiles_page1.png).");
  process.exit(1);
}
if (!fs.existsSync(srcDir)) {
  console.error(`Folder not found: ${srcDir}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

/** tiles_page1.rttex -> tiles_page1.png in the folder (whatever the extension) */
const available = fs.readdirSync(srcDir);
function findSheet(textureFile) {
  const base = textureFile.replace(/\.rttex$/i, "").toLowerCase();
  const hit = available.find((f) => f.replace(/\.[^.]+$/, "").toLowerCase() === base);
  return hit ? path.join(srcDir, hit) : null;
}

// Pages are opened once and kept in memory
const sheetCache = new Map();
async function loadSheet(file) {
  if (sheetCache.has(file)) return sheetCache.get(file);
  const buf = fs.readFileSync(file);
  const meta = await sharp(buf).metadata();
  const entry = { buf, width: meta.width ?? 0, height: meta.height ?? 0 };
  sheetCache.set(file, entry);
  return entry;
}

const items = await db.item.findMany({
  where: { textureFile: { not: "" } },
  select: { slug: true, name: true, textureFile: true, textureX: true, textureY: true },
  orderBy: { slug: "asc" },
});

console.log(`Cutting sprites for ${items.length} items...\n`);

let done = 0;
let skipped = 0;
const missingSheets = new Set();
let outOfBounds = 0;

for (const item of items) {
  const dest = path.join(outDir, `${item.slug}.png`);
  if (!force && fs.existsSync(dest)) {
    skipped++;
    continue;
  }

  const sheetPath = findSheet(item.textureFile);
  if (!sheetPath) {
    missingSheets.add(item.textureFile);
    continue;
  }

  try {
    const sheet = await loadSheet(sheetPath);
    const left = item.textureX * TILE;
    const top = item.textureY * TILE;

    if (left + TILE > sheet.width || top + TILE > sheet.height) {
      outOfBounds++;
      continue;
    }

    await sharp(sheet.buf)
      .ensureAlpha()
      .extract({ left, top, width: TILE, height: TILE })
      .resize(OUT, OUT, { kernel: "nearest", fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toFile(dest);

    done++;
    if (done % 500 === 0) console.log(`  ${done} sprites cut...`);
  } catch (err) {
    console.log(`  x ${item.slug}: ${String(err.message).slice(0, 60)}`);
  }
}

console.log(`\ncut: ${done}   skipped (already present): ${skipped}`);
if (outOfBounds) console.log(`coordinates outside the sheet: ${outOfBounds}`);
if (missingSheets.size) {
  console.log(`\nmissing texture sheets (${missingSheets.size}):`);
  for (const s of [...missingSheets].slice(0, 20)) console.log(`  ${s}`);
}

console.log("\nTo refresh the image paths in the database: npm run db:seed");
await db.$disconnect();
