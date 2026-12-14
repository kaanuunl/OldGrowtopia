/**
 * Paints our own store buttons into the store button sheets the game client
 * downloads from our CDN.
 *
 *   node scripts/store-frames.mjs
 *
 * A store button image is one 256 x 160 frame of a sheet
 * (interface/large/store_buttons/store_buttonsN.rttex); `add_button` names the
 * sheet and the frame's column|row. The client only downloads a sheet that an
 * item in items.dat names, so new art goes into a sheet clients already take
 * from us (game-overrides/), in a frame no store button uses. The sheet keeps
 * its size and every other frame. hashes.txt is rewritten, so the game server
 * puts the new hash in items.dat and each client downloads the sheet once.
 *
 * No dependencies (runs outside Docker too): the PNG reader and the hash list
 * below are the same as sharp's output and scripts/pin-cdn-files.mjs.
 *
 * Frames:
 *   store_buttons.rttex 1|2  Starter Farmer Pack (was "EARN FREE GEMS!", the
 *                            offer wall the server never had). Growtopia's own
 *                            Farm Pack picture (store_buttons5.rttex 0|0: the
 *                            farmers, the cow, the chicken and the tractor) with
 *                            its title rewritten "Starter Farmer Pack" in the
 *                            client's own Century Gothic Bold and dark shadow, as
 *                            the store's long titles: scripts/assets/store_starter_farmer_pack.png
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { deflateSync, inflateSync } from "node:zlib";
import { dirname, join, relative } from "node:path";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(ROOT, "game-overrides");
const FRAME_W = 256, FRAME_H = 160;

const FRAMES = [
  { sheet: "interface/large/store_buttons/store_buttons.rttex", col: 1, row: 2, png: "scripts/assets/store_starter_farmer_pack.png" },
];

/** 8-bit RGBA, non-interlaced PNG -> { data, width, height } (what our frame files are). */
function readPng(file) {
  if (file.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  let width = 0, height = 0;
  const idat = [];
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at), type = file.toString("ascii", at + 4, at + 8);
    const chunk = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = chunk.readUInt32BE(0); height = chunk.readUInt32BE(4);
      if (chunk[8] !== 8 || chunk[9] !== 6 || chunk[12] !== 0) throw new Error("PNG must be 8-bit RGBA, not interlaced");
    } else if (type === "IDAT") idat.push(chunk);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = width * 4, data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[y * stride + x - 4] : 0, b = y > 0 ? data[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? data[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predictor = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      data[y * stride + x] = (line[x] + predictor) & 0xff;
    }
  }
  return { data, width, height };
}

/** Proton HashString - the client's file hash (scripts/pin-cdn-files.mjs). */
function hashString(buffer) {
  let acc = 0x55555555;
  for (const byte of buffer) acc = (((acc << 5) | (acc >>> 27)) + byte) >>> 0;
  return acc >>> 0;
}

/** game-overrides/hashes.txt, as scripts/pin-cdn-files.mjs writeOverrideHashes() writes it. */
async function writeOverrideHashes(dir = OUT) {
  const lines = [];
  const walk = async (folder) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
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

/** RTPACK'ed RTTXTR -> { pack header, RTTXTR body }. */
function unpack(file) {
  if (file.subarray(0, 6).toString("ascii") !== "RTPACK") throw new Error("not an RTPACK file");
  const body = inflateSync(file.subarray(32));
  if (body.subarray(0, 6).toString("ascii") !== "RTTXTR") throw new Error("not an RTTXTR texture");
  return { pack: Buffer.from(file.subarray(0, 32)), body };
}

function repack(pack, body) {
  const packed = deflateSync(body, { level: 9 });
  const head = Buffer.from(pack);
  head.writeUInt32LE(packed.length, 8);
  head.writeUInt32LE(body.length, 12);
  return Buffer.concat([head, packed]);
}

for (const { sheet, col, row, png } of FRAMES) {
  const path = join(OUT, sheet);
  const { pack, body } = unpack(await readFile(path));
  const texH = body.readInt32LE(8), texW = body.readInt32LE(12);
  const shownH = body.readInt32LE(20), shownW = body.readInt32LE(24);
  if (body[28] !== 1) throw new Error(`${sheet}: not RGBA`);
  const x0 = col * FRAME_W, y0 = row * FRAME_H;
  if (x0 + FRAME_W > shownW || y0 + FRAME_H > shownH) throw new Error(`${sheet}: frame ${col}|${row} is outside the visible ${shownW}x${shownH}`);

  const { data, ...info } = readPng(await readFile(join(ROOT, png)));
  if (info.width !== FRAME_W || info.height !== FRAME_H) throw new Error(`${png}: must be ${FRAME_W}x${FRAME_H}`);
  for (let y = 0; y < FRAME_H; y++) {
    const target = 124 + ((texH - 1 - (y0 + y)) * texW + x0) * 4; // @note rows are stored bottom-up
    data.copy(body, target, y * FRAME_W * 4, (y + 1) * FRAME_W * 4);
  }
  await writeFile(path, repack(pack, body));
  console.log(`${sheet} ${col}|${row} <- ${png}`);
}
console.log(`hashes.txt: ${await writeOverrideHashes()} files`);
