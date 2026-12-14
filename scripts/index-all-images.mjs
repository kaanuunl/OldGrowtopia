/**
 * Scans ALL images on the Growtopia Wiki and matches them to item names.
 *
 *   node scripts/index-all-images.mjs
 *
 * Besides "<Name> Sprites.png", files like "<Name>.png" are caught too.
 * Result: scripts/image-index.json  ->  { "<normalized name>": [url, ...] }
 *
 * Note: Large images such as screenshots / photos are filtered out by size
 * in the download step (see fetch-sprites.mjs).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(root, "scripts", "image-index.json");

const API = "https://growtopia.fandom.com/api.php";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";

const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Extracts the item name from the file name: "Angel_Wings_Sprites.png" -> "angelwings" */
function keysFor(fileName) {
  const base = fileName.replace(/\.(png|gif|jpg|jpeg|webp)$/i, "").replace(/_/g, " ");
  const keys = new Set([norm(base)]);

  // Drop suffixes like "X Sprites", "X Sprite", "X Render", "X Icon"
  const stripped = base.replace(/\s+(sprites?|render|icon|item|texture)$/i, "");
  if (stripped !== base) keys.add(norm(stripped));

  return [...keys].filter(Boolean);
}

const index = {};
let cursor;
let scanned = 0;
let pages = 0;

console.log("Scanning wiki images...");

while (true) {
  const params = new URLSearchParams({
    action: "query",
    list: "allimages",
    ailimit: "500",
    format: "json",
  });
  if (cursor) params.set("aicontinue", cursor);

  const res = await fetch(`${API}?${params}`, { headers: { "User-Agent": UA } });
  if (!res.ok) {
    console.error(`  API error ${res.status}`);
    break;
  }

  const data = await res.json();
  const images = data?.query?.allimages ?? [];
  scanned += images.length;
  pages++;

  for (const img of images) {
    if (!img.url || !/\.(png|gif)$/i.test(img.name)) continue;
    // Prioritize so that sprite sheets come first
    const isSprite = /_Sprites?\.png$/i.test(img.name);
    for (const key of keysFor(img.name)) {
      if (!index[key]) index[key] = [];
      if (isSprite) index[key].unshift(img.url);
      else index[key].push(img.url);
    }
  }

  cursor = data?.continue?.aicontinue;
  if (pages % 10 === 0) console.log(`  ${scanned} images, ${Object.keys(index).length} keys...`);
  if (!cursor) break;

  await new Promise((r) => setTimeout(r, 120));
}

// Keep at most 3 candidates per key
for (const key of Object.keys(index)) index[key] = index[key].slice(0, 3);

fs.writeFileSync(outFile, JSON.stringify(index), "utf8");
console.log(`\nDone. ${scanned} images scanned, ${Object.keys(index).length} name keys -> scripts/image-index.json`);
