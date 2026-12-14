import { blankRttex } from "@/lib/rttex";

/**
 * Produces placeholders for game assets that cannot be found.
 *
 * BASIC RULE: the `/cache/[...]` endpoint NEVER RETURNS 404.
 *
 * When the client gets a 404 for a missing file it first tries two more times
 * (~5 and ~11 seconds later), then ends the loading screen with
 * **"A download failed. Please try again."** Measured:
 *
 *   11:25:17  MISSING audio/mp3/choir2.mp3
 *   11:25:32  "A download failed"        <- 15 seconds later, three attempts
 *
 * Returning a transparent RTTEX was enough for textures and loading went from
 * 35/95 to 83/95; the remaining error was the SOUND files - they still got a 404.
 *
 * Why these files are missing everywhere: our `items.dat` (v5.47) is newer
 * than the CDN versions we can reach. `tiles_page15..17`, some shop buttons
 * and 12 music tracks are not found in any source.
 */

/** Generated once, then served from memory. */
const cache = new Map<string, Buffer>();

function memo(key: string, make: () => Buffer): Buffer {
  const hit = cache.get(key);
  if (hit) return hit;
  const made = make();
  cache.set(key, made);
  return made;
}

/**
 * Silent WAV.
 *
 * RIFF/PCM header + zero samples. The format is fully specified: no
 * decoder rejects it.
 */
export function silentWav(seconds = 1, sampleRate = 22050): Buffer {
  return memo(`wav:${seconds}:${sampleRate}`, () => {
    const channels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * channels * bitsPerSample) / 8;
    const blockAlign = (channels * bitsPerSample) / 8;
    const dataSize = byteRate * seconds;

    const buf = Buffer.alloc(44 + dataSize); // the samples are already zero = silence

    buf.write("RIFF", 0, "ascii");
    buf.writeUInt32LE(36 + dataSize, 4);
    buf.write("WAVE", 8, "ascii");

    buf.write("fmt ", 12, "ascii");
    buf.writeUInt32LE(16, 16); // length of the fmt block
    buf.writeUInt16LE(1, 20); // PCM
    buf.writeUInt16LE(channels, 22);
    buf.writeUInt32LE(sampleRate, 24);
    buf.writeUInt32LE(byteRate, 28);
    buf.writeUInt16LE(blockAlign, 32);
    buf.writeUInt16LE(bitsPerSample, 34);

    buf.write("data", 36, "ascii");
    buf.writeUInt32LE(dataSize, 40);

    return buf;
  });
}

/**
 * Silent MP3.
 *
 * MPEG-1 Layer III, 44100 Hz, 128 kbps stereo frames. Everything after the
 * frame header is zero: since `part2_3_length` in the side info is zero there
 * is no Huffman data, so this is a valid and silent frame.
 *
 * Frame length = floor(144 * bitrate / sample rate) = 417 bytes.
 */
export function silentMp3(frames = 40): Buffer {
  return memo(`mp3:${frames}`, () => {
    const FRAME_BYTES = Math.floor((144 * 128000) / 44100); // 417

    /*
     * FF FB 90 04
     *   FF F     : frame sync
     *   B        : MPEG-1, Layer III, no CRC
     *   9        : 128 kbps
     *   0        : 44100 Hz, no padding
     *   04       : stereo, original
     */
    const header = Buffer.from([0xff, 0xfb, 0x90, 0x04]);

    const frame = Buffer.alloc(FRAME_BYTES);
    header.copy(frame, 0);

    return Buffer.concat(Array.from({ length: frames }, () => frame));
  });
}

/**
 * Placeholder by file type.
 *
 * An EMPTY BODY IS NOT RETURNED for sound files: a decoder can treat empty data
 * as an error and make the download fail. Instead a truly silent but valid file
 * is produced.
 */
export function placeholderFor(path: string): { body: Buffer; type: string } {
  if (path.endsWith(".rttex")) {
    /*
     * Tile pages are 1024x1024: the client reads tile coordinates in 32-pixel
     * steps, and if a small texture is given it would run past it.
     */
    const isTilePage = /tiles_page\d+\.rttex$/.test(path);
    return {
      body: isTilePage ? blankRttex(1024, 1024) : blankRttex(256, 256),
      type: "application/octet-stream",
    };
  }

  if (path.endsWith(".wav")) {
    return { body: silentWav(), type: "audio/wav" };
  }

  if (path.endsWith(".mp3")) {
    return { body: silentMp3(), type: "audio/mpeg" };
  }

  if (path.endsWith(".png")) {
    return { body: transparentPng(), type: "image/png" };
  }

  /*
   * UI scripts, definition files and anything we do not recognise.
   *
   * Returns 200 with an empty body. What matters is NOT returning 404: the client
   * counts a 404 as a download error and abandons loading altogether.
   */
  return { body: Buffer.alloc(0), type: "text/plain; charset=utf-8" };
}

/** 1x1 transparent PNG - fixed and valid. */
export function transparentPng(): Buffer {
  return memo("png", () =>
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
}
