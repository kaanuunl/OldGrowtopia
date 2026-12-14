/**
 * Builds the OldGrowtopia textures that the game client downloads from our CDN.
 *
 *   node scripts/brand-textures.mjs
 *
 * Output (game-overrides/, served before anything else by /cache/...):
 *   interface/large/game_title_themed.rttex  main menu title ("OldGrowtopia" instead of "Growtopia")
 *   GameData/UI/StartScreen.rcss             start screen style: the plain title uses the file above too
 *   (the gazette banners - everyday and per event - come from scripts/event-banners.mjs)
 *   hashes.txt                               "<path>|<hash>" for every file there, read by the game server
 *
 * How it reaches the phones (verified in the official client): at every login
 * the client compares each item's extraFile in items.dat with its cached copy
 * (Proton HashString) and downloads the file from our CDN when the hashes
 * differ; cached files win over the app's own. The game server writes the
 * hashes from hashes.txt into the items.dat it sends (items 12, 13288 and 15476
 * carry these three names), so every client downloads them once.
 *
 * Source: public/brand/logo.png. The texture sizes match the client's own
 * files: a power-of-two texture whose visible part (origWidth x origHeight)
 * starts at the top-left; rows are stored bottom-up (OpenGL), RGBA, zlib
 * packed (RTPACK around RTTXTR - see src/lib/rttex.ts).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { hashString, writeOverrideHashes } from "./pin-cdn-files.mjs";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "game-overrides");
const LOGO = join(ROOT, "public", "brand", "logo.png");

/** RGBA image (display orientation, `width` x `height`) -> RTPACK'ed RTTXTR of `texWidth` x `texHeight`. */
function encodeRttex(rgba, width, height, texWidth, texHeight) {
  const pixels = Buffer.alloc(texWidth * texHeight * 4);
  for (let y = 0; y < height; y++) {
    const target = (texHeight - 1 - y) * texWidth * 4; // @note bottom-up rows
    rgba.copy(pixels, target, y * width * 4, (y + 1) * width * 4);
  }

  const header = Buffer.alloc(124);
  header.write("RTTXTR", 0, "ascii");
  header.writeInt32LE(texHeight, 8);
  header.writeInt32LE(texWidth, 12);
  header.writeInt32LE(5121, 16); // @note GL_UNSIGNED_BYTE
  header.writeInt32LE(height, 20); // @note originalHeight: the visible part
  header.writeInt32LE(width, 24); // @note originalWidth
  header.writeUInt8(1, 28); // @note RGBA
  header.writeUInt8(0, 29);
  header.writeUInt16LE(1, 30);
  header.writeInt32LE(1, 32); // @note one mipmap
  header.writeInt32LE(texHeight, 100);
  header.writeInt32LE(texWidth, 104);
  header.writeInt32LE(pixels.length, 108);

  const body = Buffer.concat([header, pixels]);
  const packed = deflateSync(body, { level: 9 });
  const pack = Buffer.alloc(32);
  pack.write("RTPACK", 0, "ascii");
  pack.writeUInt8(1, 6);
  pack.writeUInt8(1, 7);
  pack.writeUInt32LE(packed.length, 8);
  pack.writeUInt32LE(body.length, 12);
  pack.writeUInt8(1, 16); // @note zlib
  return Buffer.concat([pack, packed]);
}

async function rgba(image) {
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Main menu title: the logo centred in the client's 1024 x 404 title area. */
async function title() {
  const logo = await sharp(LOGO).resize({ width: 1000, height: 396, fit: "inside" }).png().toBuffer();
  const meta = await sharp(logo).metadata();
  const canvas = sharp({ create: { width: 1024, height: 404, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: logo, left: Math.round((1024 - meta.width) / 2), top: Math.round((404 - meta.height) / 2) }]);
  return rgba(canvas);
}

/** The start screen style the CDN serves today (cached copy, else the first upstream that has it). */
async function startScreenStyle() {
  const relative = "GameData/UI/StartScreen.rcss";
  try {
    return await readFile(join(ROOT, ".cache", "growtopia", relative), "utf8");
  } catch {
    const response = await fetch(`https://ubistatic-a.akamaihd.net/0098/150726456789/cache/${relative}`);
    if (!response.ok) throw new Error(`${relative}: HTTP ${response.status}`);
    return response.text();
  }
}

async function write(relative, buffer) {
  const dest = join(OUT, relative);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buffer);
  console.log(`${relative}  ${buffer.length} bytes  hash ${hashString(buffer)}`);
}

const t = await title();
await write("interface/large/game_title_themed.rttex", encodeRttex(t.data, t.width, t.height, 1024, 512));

// No item lists the plain game_title.rttex, so the plain start screen shows the themed file as well
const PLAIN = 'decorator: image("interface/large/game_title.rttex" contain);';
const style = await startScreenStyle();
if (!style.includes(PLAIN)) throw new Error("StartScreen.rcss no longer contains the plain title rule");
await write("GameData/UI/StartScreen.rcss", Buffer.from(style.replace(PLAIN, 'decorator: image("interface/large/game_title_themed.rttex" contain);'), "utf8"));

// hashes.txt covers every file in game-overrides/ (pinned CDN copies included)
console.log(`hashes.txt: ${await writeOverrideHashes(OUT)} files`);
