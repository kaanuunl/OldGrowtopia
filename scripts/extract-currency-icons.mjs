/**
 * Cuts the real game sprites of the four currencies out of the texture sheets.
 *
 *   node scripts/extract-currency-icons.mjs [texture-folder]
 *
 * The site shows World Lock, Diamond Lock, Blue Gem Lock and Gems with the
 * game's own images. The older `make-lock-variants.mjs` only hue-shifted the
 * World Lock, so its Diamond Lock / Blue Gem Lock / Gems looked wrong.
 *
 * Texture sheets are the .rttex files the game server caches from the
 * Growtopia CDN (default `.cache/growtopia/game`). Coordinates are the items.dat
 * values (textureFile / textureX / textureY, in 32-pixel tiles).
 *
 * Output: public/currency/<name>.png. Empty tile margins are cut off, the sprite
 * is centred on a square and enlarged by a whole factor to at least 64 pixels
 * (no smoothing). The page shows every icon at the same size, so the gem
 * (25 pixels in its tile) fills the icon like the 32-pixel locks do.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = process.argv[2] ?? path.join(root, ".cache", "growtopia", "game");
const outDir = path.join(root, "public", "currency");

const TILE = 32;
const MIN_OUT = 64;

/** items.dat: item id, texture sheet, tile column/row. */
const ICONS = [
  { name: "world-lock", itemId: 242, sheet: "tiles_page1.rttex", x: 0, y: 12 },
  { name: "diamond-lock", itemId: 1796, sheet: "tiles_page3.rttex", x: 0, y: 6 },
  { name: "blue-gem-lock", itemId: 7188, sheet: "tiles_page12.rttex", x: 8, y: 4 },
  /*
   * Gems (item 112) sits at column 22 (yellow); columns 23-26 of the same row
   * are its blue, red, green and purple drops. The purple one is the site's
   * gem colour.
   */
  { name: "gems-purple", itemId: 112, sheet: "tiles_page1.rttex", x: 26, y: 1 },
];

/**
 * RTTEX -> raw RGBA, top row first.
 *
 * RTPACK is a zlib wrapper around RTTXTR. RTTXTR has a 124-byte header (height
 * at 8, width at 12, format at 16, alpha flag at 28), then uncompressed pixels
 * stored bottom row first, as OpenGL uploads them.
 */
function decode(file) {
  let buf = fs.readFileSync(file);
  if (buf.subarray(0, 6).toString() === "RTPACK") buf = zlib.inflateSync(buf.subarray(32));
  if (buf.subarray(0, 6).toString() !== "RTTXTR") throw new Error(`${file}: not an RTTXTR texture`);

  const height = buf.readInt32LE(8);
  const width = buf.readInt32LE(12);
  const format = buf.readInt32LE(16);
  const channels = buf.readUInt8(28) ? 4 : 3;
  if (format !== 5121 || buf.readUInt8(29)) throw new Error(`${file}: unsupported texture format ${format}`);

  const row = width * channels;
  const pixels = buf.subarray(124, 124 + row * height);
  if (pixels.length !== row * height) throw new Error(`${file}: truncated pixel data`);

  const flipped = Buffer.alloc(pixels.length);
  for (let y = 0; y < height; y++) pixels.copy(flipped, (height - 1 - y) * row, y * row, (y + 1) * row);
  return { width, height, channels, data: flipped };
}

fs.mkdirSync(outDir, { recursive: true });
const sheets = new Map();

for (const icon of ICONS) {
  const file = path.join(srcDir, icon.sheet);
  if (!sheets.has(file)) sheets.set(file, decode(file));
  const sheet = sheets.get(file);

  const tile = await sharp(sheet.data, { raw: { width: sheet.width, height: sheet.height, channels: sheet.channels } })
    .extract({ left: icon.x * TILE, top: icon.y * TILE, width: TILE, height: TILE })
    .ensureAlpha()
    .raw()
    .toBuffer();

  // Bounding box of the visible pixels.
  let left = TILE, top = TILE, right = -1, bottom = -1;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      if (tile[(y * TILE + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) throw new Error(`${icon.name}: the tile is empty`);
  const width = right - left + 1;
  const height = bottom - top + 1;
  const side = Math.max(width, height);
  const scale = Math.ceil(MIN_OUT / side);

  // Two steps: sharp applies extend after resize within one pipeline.
  const square = await sharp(tile, { raw: { width: TILE, height: TILE, channels: 4 } })
    .extract({ left, top, width, height })
    .extend({
      left: Math.floor((side - width) / 2), right: Math.ceil((side - width) / 2),
      top: Math.floor((side - height) / 2), bottom: Math.ceil((side - height) / 2),
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .raw()
    .toBuffer();
  await sharp(square, { raw: { width: side, height: side, channels: 4 } })
    .resize(side * scale, side * scale, { kernel: sharp.kernel.nearest })
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, `${icon.name}.png`));
  console.log(`${icon.name}.png  <- ${icon.sheet} (${icon.x}, ${icon.y}), ${width}x${height} px, x${scale} = ${side * scale} px`);
}
