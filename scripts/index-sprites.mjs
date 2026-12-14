/**
 * Scans all "<Item> Sprites.png" files on the Growtopia Wiki and writes
 * them to scripts/sprite-index.json.
 *
 *   node scripts/index-sprites.mjs
 *
 * This file determines which items have a real in-game sprite;
 * fetch-sprites.mjs uses this index.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(root, "scripts", "sprite-index.json");

const API = "https://growtopia.fandom.com/api.php";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";

const sprites = {};
let cursor = undefined;
let pages = 0;
let scanned = 0;

console.log("Scanning the Growtopia Wiki image index...");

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
    console.error(`  API error ${res.status}, stopping`);
    break;
  }

  const data = await res.json();
  const images = data?.query?.allimages ?? [];
  scanned += images.length;
  pages++;

  for (const img of images) {
    const m = /^(.+?)_Sprites\.png$/i.exec(img.name);
    if (!m || !img.url) continue;
    const itemName = m[1].replace(/_/g, " ");
    sprites[itemName] = img.url;
  }

  cursor = data?.continue?.aicontinue;
  if (pages % 10 === 0) {
    console.log(`  ${scanned} images scanned, ${Object.keys(sprites).length} sprites found...`);
  }
  if (!cursor) break;

  await new Promise((r) => setTimeout(r, 120));
}

const sorted = Object.fromEntries(Object.entries(sprites).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(outFile, JSON.stringify(sorted, null, 2), "utf8");

console.log(`\nDone. ${scanned} images scanned.`);
console.log(`${Object.keys(sorted).length} item sprites found -> scripts/sprite-index.json`);
