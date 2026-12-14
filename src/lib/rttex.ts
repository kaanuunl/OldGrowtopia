import { deflateSync } from "node:zlib";

/**
 * Produces an empty (fully transparent) RTTEX texture.
 *
 * WHY IT IS NEEDED
 *
 * Our `items.dat` (v5.47) refers to files such as `game/tiles_page15..17` and
 * some shop and gazette buttons; in the CDN version of Ubisoft we can reach
 * (`0098/CDNContent78`) there is at most `tiles_page14`. So these files exist
 * in NO source.
 *
 * The client DOES NOT GIVE UP when it gets a 404 for a missing file: it asks for
 * the same file twice more, ~5 and ~11 seconds later. Measured from the log:
 *
 *   09:45:19  MISSING store_buttons38.rttex
 *   09:45:24  MISSING store_buttons38.rttex
 *   09:45:35  MISSING store_buttons38.rttex
 *
 * A single missing file means ~16 seconds. The loading screen getting stuck at
 * "35/95" was the sum of these waits - not the 404 being slow, but the 404 ITSELF.
 *
 * Solution: for a texture that cannot be found we return a valid but
 * transparent image. The client accepts it and moves on to the next one at
 * once; empty space is drawn in place of that texture. An invisible shop
 * button is better than a loading screen frozen for minutes.
 *
 * FORMAT
 *
 * An RTTXTR deflated inside an RTPACK wrapper:
 *
 *   RTPACK (32 bytes) -> deflate( RTTXTR header (124 bytes) + RGBA pixels )
 *
 * The field order is exactly the same as the decoder in `game/utils/util/RTTEX.ts`;
 * `scripts/test-rttex.ts` reads what is produced back with that decoder and verifies it.
 */

/** So the same size is not produced over and over. */
const cache = new Map<string, Buffer>();

export function blankRttex(width = 256, height = 256): Buffer {
  const key = `${width}x${height}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const pixels = Buffer.alloc(width * height * 4); // all 0 = transparent black

  const header = Buffer.alloc(124);
  header.write("RTTXTR", 0, "ascii");
  header.writeUInt8(0, 6); // version
  header.writeUInt8(0, 7); // reserved
  header.writeInt32LE(height, 8);
  header.writeInt32LE(width, 12);
  header.writeInt32LE(5121, 16); // format: GL_UNSIGNED_BYTE
  header.writeInt32LE(height, 20); // originalHeight
  header.writeInt32LE(width, 24); // originalWidth
  header.writeUInt8(1, 28); // isAlpha
  header.writeUInt8(0, 29); // isCompressed (no inner compression)
  header.writeUInt16LE(1, 30); // reservedFlags
  header.writeInt32LE(1, 32); // mipmapCount
  // 16 i32 reserved between 36..99 - already zero
  header.writeInt32LE(height, 100); // mipmapHeight
  header.writeInt32LE(width, 104); // mipmapWidth
  header.writeInt32LE(pixels.length, 108); // bufferLength

  const body = Buffer.concat([header, pixels]);
  const compressed = deflateSync(body);

  const pack = Buffer.alloc(32);
  pack.write("RTPACK", 0, "ascii");
  pack.writeUInt8(1, 6); // version
  pack.writeUInt8(1, 7); // reserved
  pack.writeUInt32LE(compressed.length, 8);
  pack.writeUInt32LE(body.length, 12);
  pack.writeUInt8(1, 16); // compressionType: zlib
  // 17..31 reserved - already zero

  const out = Buffer.concat([pack, compressed]);
  cache.set(key, out);
  return out;
}
