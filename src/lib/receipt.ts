/**
 * Payment image (receipt) rules.
 *
 * A top-up request now carries the payment IMAGE instead of a HAND-WRITTEN
 * transaction reference. The reason is simple: a typed reference proved
 * nothing - it could be made up or mistyped, and the founder still had to look
 * at the bank/wallet. A screenshot can be verified at a glance.
 *
 * The image lives in the database as binary data in the `TopUpRequest.receipt`
 * field. The database was chosen over disk because the record and the file move
 * together: when a request is deleted the image goes too, and when a backup is
 * taken the two do not fall apart.
 */

/** Accepted types. No HEIC: most browsers cannot render it. */
export const RECEIPT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

/** Largest file size. A phone screenshot is typically 0.5-2 MB. */
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

/** Filter shown in the file picker. */
export const RECEIPT_ACCEPT = RECEIPT_TYPES.join(",");

/** Smallest side of a real screenshot; icons and tracking pixels are not receipts. */
export const RECEIPT_MIN_SIDE = 32;
/** Longest side (a long scrolling screenshot stays below this). */
export const RECEIPT_MAX_SIDE = 30_000;
/** Decoded size limit: 50 megapixels is about 200 MB of RGBA in the browser. */
export const RECEIPT_MAX_PIXELS = 50_000_000;

export type ReceiptCheck =
  | { ok: true; bytes: Uint8Array<ArrayBuffer>; mime: string; name: string }
  /**
   * Returns the KEY of the error, not its TEXT.
   *
   * This validation runs on the server but the user sees the message;
   * if we produced the text here it would stay outside the language choice.
   * The caller turns the key into text in the request's language with `msg()`.
   */
  | { ok: false; error: string; vars?: Record<string, string | number> };

/**
 * Validates the uploaded file.
 *
 * The MIME type is NOT TRUSTED: the value the browser reports comes from the
 * client. So the signature in the file's first bytes is checked too - a
 * request that sends an `.exe` file as `image/png` stops here.
 */
export async function readReceipt(file: unknown): Promise<ReceiptCheck> {
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "receiptRequired" };
  }

  if (file.size > RECEIPT_MAX_BYTES) {
    const mb = Math.round((RECEIPT_MAX_BYTES / 1024 / 1024) * 10) / 10;
    return { ok: false, error: "receiptTooBig", vars: { n: mb } };
  }

  if (!(RECEIPT_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, error: "receiptWrongType" };
  }

  /*
   * Copied into our own buffer.
   *
   * Prisma's `Bytes` field expects `Uint8Array<ArrayBuffer>`; `arrayBuffer()`
   * can return a shared buffer.
   */
  const raw = new Uint8Array(await file.arrayBuffer());
  const bytes = new Uint8Array(new ArrayBuffer(raw.byteLength));
  bytes.set(raw);
  const sniffed = sniff(bytes);

  if (!sniffed) {
    return { ok: false, error: "receiptNotImage" };
  }

  if (sniffed !== file.type) {
    // The extension and the content do not match - we trust the file itself,
    // not what the browser reports.
    return { ok: false, error: "receiptTypeMismatch" };
  }

  /*
   * Dimensions from the image header.
   *
   * A few kilobytes of PNG can declare a 50 000 x 50 000 canvas; the
   * founder's browser would try to decode billions of pixels when the
   * receipt is opened. A header without readable dimensions is not an image.
   */
  const size = imageSize(bytes, sniffed);
  if (!size) return { ok: false, error: "receiptNotImage" };
  if (size.width < RECEIPT_MIN_SIDE || size.height < RECEIPT_MIN_SIDE) {
    return { ok: false, error: "receiptNotImage" };
  }
  if (
    size.width > RECEIPT_MAX_SIDE ||
    size.height > RECEIPT_MAX_SIDE ||
    size.width * size.height > RECEIPT_MAX_PIXELS
  ) {
    return { ok: false, error: "receiptDimensions", vars: { n: RECEIPT_MAX_PIXELS / 1_000_000 } };
  }

  return {
    ok: true,
    bytes,
    mime: sniffed,
    name: file.name.slice(0, 120),
  };
}

/** Reads the real file type from the first bytes (magic number). */
export function sniff(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

/**
 * Width and height from a PNG, JPEG or WEBP header, or null when the header
 * is missing or malformed. Reads only the header, never decodes pixels.
 */
export function imageSize(bytes: Uint8Array, mime: string): { width: number; height: number } | null {
  const u16be = (i: number) => (bytes[i] << 8) | bytes[i + 1];
  const u32be = (i: number) => ((bytes[i] << 24) >>> 0) + (bytes[i + 1] << 16) + (bytes[i + 2] << 8) + bytes[i + 3];
  const u16le = (i: number) => bytes[i] | (bytes[i + 1] << 8);
  const u24le = (i: number) => bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16);
  const ascii = (i: number, text: string) => [...text].every((c, k) => bytes[i + k] === c.charCodeAt(0));
  const valid = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);

  if (mime === "image/png") {
    // Signature (8) + IHDR length (4) + "IHDR" (4) + width (4) + height (4)
    if (bytes.length < 24 || !ascii(12, "IHDR")) return null;
    return valid(u32be(16), u32be(20));
  }

  if (mime === "image/jpeg") {
    // Walk the marker segments up to the first frame header (SOFn)
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      if (marker === 0xff) { i++; continue; } // fill byte
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      if (marker === 0xd9 || marker === 0xda) return null; // image data before any frame header
      const length = u16be(i + 2);
      if (length < 2) return null;
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) return valid(u16be(i + 7), u16be(i + 5));
      i += 2 + length;
    }
    return null;
  }

  if (mime === "image/webp") {
    if (bytes.length < 30) return null;
    if (ascii(12, "VP8X")) return valid(u24le(24) + 1, u24le(27) + 1);
    if (ascii(12, "VP8L")) {
      if (bytes[20] !== 0x2f) return null;
      const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
      return valid((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (ascii(12, "VP8 ")) {
      // Key frame start code 9D 01 2A, then 14-bit width and height
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
      return valid(u16le(26) & 0x3fff, u16le(28) & 0x3fff);
    }
    return null;
  }

  return null;
}

/** Converts a size to a human-readable form ("1.4 MB"). */
export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
}
