/**
 * Makes the background of the brand images transparent.
 *
 *   node scripts/prepare-brand.mjs
 *
 * The source files come WITHOUT AN ALPHA CHANNEL: the logo sits on a black,
 * the token on a white rectangle. On a dark green background both look
 * like boxes.
 *
 * A simple colour key (delete all the blacks) WILL NOT WORK: the logo's body
 * also has dark shadows and the token has white highlights inside;
 * deleting them all leaves the image full of holes.
 *
 * Instead a FLOOD FILL FROM THE EDGES is done: only the background pixels
 * reachable by walking in from the outside become transparent, the pixels
 * of the same colour inside stay in place.
 */
import sharp from "sharp";
import { existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

/** Source, target and background colour. */
const JOBS = [
  { file: "logo.png", bg: [0, 0, 0], tolerance: 42, inset: 0 },
  // oldtoken.png (23 October 2026) already has transparency; its 64/128 versions are
  // scaled from it directly, so it no longer goes through this background removal.
];

/** Is the squared distance of two colours within the tolerance? */
function near(data, i, bg, tolerance) {
  const dr = data[i] - bg[0];
  const dg = data[i + 1] - bg[1];
  const db = data[i + 2] - bg[2];
  return dr * dr + dg * dg + db * db <= tolerance * tolerance * 3;
}

/**
 * Makes the background transparent by flooding inwards from the edges.
 *
 * Stack-based, non-recursive: on a 1590x672 image recursion overflows the
 * call stack.
 */
function clearBackground(data, width, height, bg, tolerance) {
  const seen = new Uint8Array(width * height);
  const stack = [];

  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = y * width + x;
    if (seen[p]) return;
    seen[p] = 1;
    stack.push(p);
  };

  // Start from the four edges
  for (let x = 0; x < width; x++) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    push(0, y);
    push(width - 1, y);
  }

  let cleared = 0;

  while (stack.length) {
    const p = stack.pop();
    const i = p * 4;

    if (!near(data, i, bg, tolerance)) continue;

    data[i + 3] = 0;
    cleared++;

    const x = p % width;
    const y = (p - x) / width;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }

  return cleared;
}

/**
 * Edge softening.
 *
 * The sharp boundary between transparent and filled looks slightly jagged.
 * Pixels close to the background but not exactly it are made nearly half
 * transparent.
 */
function softenEdges(data, width, height, bg, tolerance) {
  const outer = tolerance * 2;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    if (!near(data, i, bg, outer)) continue;

    const dr = data[i] - bg[0];
    const dg = data[i + 1] - bg[1];
    const db = data[i + 2] - bg[2];
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    const ratio = Math.min(1, dist / (outer * 1.4));
    data[i + 3] = Math.round(data[i + 3] * ratio);
  }
  void width;
  void height;
}

for (const job of JOBS) {
  const path = join(ROOT, "public", "brand", job.file);

  if (!existsSync(path)) {
    console.log(`skipped (missing): ${job.file}`);
    continue;
  }

  const meta = await sharp(path).metadata();
  const inset = job.inset ?? 0;

  const image = sharp(path)
    .extract({
      left: inset,
      top: inset,
      width: (meta.width ?? 0) - inset * 2,
      height: (meta.height ?? 0) - inset * 2,
    })
    .ensureAlpha();

  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });

  const cleared = clearBackground(data, info.width, info.height, job.bg, job.tolerance);
  softenEdges(data, info.width, info.height, job.bg, job.tolerance);

  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    // Trim fully transparent margins - so the image is centred everywhere
    .trim({ threshold: 0 })
    .png({ compressionLevel: 9 })
    .toFile(path + ".tmp");

  const { rename } = await import("node:fs/promises");
  await rename(path + ".tmp", path);

  const percent = ((cleared / (info.width * info.height)) * 100).toFixed(1);
  console.log(`${job.file}: ${info.width}x${info.height}, ${percent}% of the background made transparent`);
}

console.log("\nDone. Images are under public/brand/.");
