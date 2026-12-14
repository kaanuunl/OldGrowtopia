import "./load-env";
import { readReceipt, sniff, humanSize, RECEIPT_MAX_BYTES, RECEIPT_TYPES } from "../src/lib/receipt";

/**
 * Payment receipt image validation.
 *
 * This path is the founder's only proof of seeing the money; everything that
 * passes through here is written to the database as binary data and later
 * served to the browser. A file whose type is validated wrongly would be a
 * way to put content on the site that runs in someone else's browser.
 */

let passed = 0;
let failed = 0;

function ok(name: string, condition: boolean, detail = "") {
  if (condition) {
    passed++;
    console.log(`  + ${name}`);
  } else {
    failed++;
    console.log(`  - ${name}${detail ? ` -> ${detail}` : ""}`);
  }
}

function section(title: string) {
  console.log(`\n${title}`);
}

/** Fake files with valid headers. */
function png(size = 64): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  b.set([0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 0, 0, 0, 1, 0], 8);
  return b;
}

function jpeg(size = 64): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3]);
  return b;
}

function webp(size = 64): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  b.set([86, 80, 56, 88, 10, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 255, 0, 0], 12);
  return b;
}

function file(bytes: Uint8Array, type: string, name = "dekont.png"): File {
  // `File` expects a view with its own buffer
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return new File([copy], name, { type });
}

async function main() {
  /* ---------------------------------------------------------------- */
  section("File signature");

  ok("PNG recognized", sniff(png()) === "image/png");
  ok("JPEG recognized", sniff(jpeg()) === "image/jpeg");
  ok("WEBP recognized", sniff(webp()) === "image/webp");
  ok("empty data is not recognized", sniff(new Uint8Array(4)) === null);
  ok("random data is not recognized", sniff(new Uint8Array(32).fill(0x41)) === null);

  // PDF header: must not pass even when declared as an image
  const pdf = new Uint8Array(32);
  pdf.set([0x25, 0x50, 0x44, 0x46]);
  ok("PDF does not count as an image", sniff(pdf) === null);

  /* ---------------------------------------------------------------- */
  section("Upload validation");

  const good = await readReceipt(file(png(), "image/png"));
  ok("valid PNG accepted", good.ok);
  ok("MIME type was read from the content", good.ok && good.mime === "image/png");
  ok("file name is carried over", good.ok && good.name === "dekont.png");

  ok(
    "valid JPEG accepted",
    (await readReceipt(file(jpeg(), "image/jpeg", "a.jpg"))).ok,
  );
  ok(
    "valid WEBP accepted",
    (await readReceipt(file(webp(), "image/webp", "a.webp"))).ok,
  );

  ok("rejected if there is no file", !(await readReceipt(undefined)).ok);
  ok("an empty file is rejected", !(await readReceipt(file(new Uint8Array(0), "image/png"))).ok);

  const big = await readReceipt(file(png(RECEIPT_MAX_BYTES + 1), "image/png"));
  ok("a file that is too large is rejected", !big.ok);

  const pdfUpload = await readReceipt(file(pdf, "application/pdf", "a.pdf"));
  ok("PDF is rejected", !pdfUpload.ok);

  /*
   * The most important rule: the type reported by the browser and the file's
   * CONTENT must match. Otherwise any kind of file could be sent as "image/png".
   */
  const lying = await readReceipt(file(pdf, "image/png", "sahte.png"));
  ok("a false MIME type is rejected", !lying.ok, lying.ok ? "" : lying.error);

  const mismatched = await readReceipt(file(jpeg(), "image/png", "karisik.png"));
  ok("a JPEG sent as PNG is rejected", !mismatched.ok);

  const truncated = png().slice(0, 16);
  ok("signature without dimensions is rejected", !(await readReceipt(file(truncated, "image/png"))).ok);
  const oversized = png();
  new DataView(oversized.buffer).setUint32(16, 50000);
  new DataView(oversized.buffer).setUint32(20, 50000);
  ok("decompression-sized canvas is rejected", !(await readReceipt(file(oversized, "image/png"))).ok);
  const tiny = png();
  new DataView(tiny.buffer).setUint32(16, 1);
  ok("tracking pixel is rejected", !(await readReceipt(file(tiny, "image/png"))).ok);

  /* ---------------------------------------------------------------- */
  section("Settings");

  ok("three types are accepted", RECEIPT_TYPES.length === 3);
  ok("limit is 5 MB", RECEIPT_MAX_BYTES === 5 * 1024 * 1024);
  ok("size text is readable", humanSize(1536) === "2 KB", humanSize(1536));
  ok("MB threshold is correct", humanSize(5 * 1024 * 1024) === "5 MB", humanSize(5 * 1024 * 1024));
  ok("byte threshold is correct", humanSize(512) === "512 B");
}

main()
  .then(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
  })
  .catch((e) => {
    console.error("Test could not run:", e);
    process.exit(1);
  });
