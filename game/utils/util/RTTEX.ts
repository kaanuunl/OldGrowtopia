import { deflateSync, inflateSync } from "zlib";
import { RTPack, RTTXTR } from "../../types/index";
import { ExtendBuffer } from "./ExtendBuffer";

export class RTTEX {
  public image: Buffer;
  public type: string | undefined;

  constructor(image: Buffer) {
    if (!Buffer.isBuffer(image)) throw new Error("Please use buffer instead.");
    if (
      image.subarray(0, 6).toString() === "RTPACK" ||
      image.subarray(0, 6).toString() === "RTTXTR"
    ) {
      // ignore
    } else throw new Error("File header must be a RTPACK or RTTXTR");

    this.image = image;
    this.type = image.subarray(0, 6).toString() || undefined;
  }

  private static getLowestPowerOf2(value: number): number {
    return 1 << Math.ceil(Math.log2(value));
  }

  public parseRTPACK(): RTPack {
    if (this.type !== "RTPACK") throw new TypeError("Invalid type of RTPACK");
    const data: RTPack = {
      type: this.image.subarray(0, 6).toString(),
      version: this.image.readUint8(6),
      reserved: this.image.readUint8(7),
      compressedSize: this.image.readUInt32LE(8),
      decompressedSize: this.image.readUInt32LE(12),
      compressionType: this.image.readUint8(16),
      reserved2: new Int8Array(16),
    };

    for (let i = 17; i <= 31; i++) {
      data.reserved2[i - 17] = this.image.readUint8(i);
    }

    return data;
  }

  public parseRTTXTR(): RTTXTR {
    let img = this.image;

    if (this.type === "RTPACK") {
      img = inflateSync(this.image.subarray(32));
    }

    if (img.subarray(0, 6).toString() !== "RTTXTR")
      throw new TypeError("Invalid type of RTTXTR");

    const data: RTTXTR = {
      type: img.subarray(0, 6).toString(),
      version: img.readUint8(6),
      reserved: img.readUint8(7),
      /*
       * Order: HEIGHT first, then width.
       *
       * In the original source these two fields were labelled the wrong way
       * round; `decode` in the same file (`new ImageV2(readUInt16LE(12),
       * readUInt16LE(8))`) and the deleted `encode` both wrote the height at @8.
       * The labels were fixed - `scripts/test-rttex.ts` verifies this.
       */
      height: img.readInt32LE(8),
      width: img.readInt32LE(12),
      format: img.readInt32LE(16),
      originalHeight: img.readInt32LE(20),
      originalWidth: img.readInt32LE(24),
      isAlpha: img.readUint8(28),
      isCompressed: img.readUint8(29),
      reservedFlags: img.readUint16LE(30),
      mipmap: {
        height: img.readInt32LE(100),
        width: img.readInt32LE(104),
        bufferLength: img.readInt32LE(108),
        count: img.readInt32LE(32),
      },
      reserved2: new Int32Array(16),
    };

    let pos = 36;
    for (let i = 0; i < 16; i++) {
      data.reserved2[i] = img.readInt32LE(pos);
      pos += 4;
    }

    return data;
  }

  public static hash(buf: Buffer): number {
    let hash = 0x55555555;
    buf.forEach((x) => (hash = (hash >>> 27) + (hash << 5) + x));
    return hash >>> 0;
  }

  /*
   * `decode` / `encode` were removed.
   *
   * GrowServer uses them to produce custom item textures and installed the
   * `imagescript` package for that. We have no custom items; textures come
   * straight from the Growtopia CDN. An unused image library was not worth
   * pulling into the game process.
   *
   * The remaining `hash` produces the items.dat hash in the login packet -
   * the client compares this number with its own file.
   */
}
