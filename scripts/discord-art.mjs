/**
 * THE DISCORD PICTURES (and the website's favicon, which is the same face).
 *
 *   (in the site image, see scripts/art-kit.mjs)  node scripts/discord-art.mjs
 *
 *   public/brand/discord-icon.png       512 x 512  the bot's picture, the server icon (static), the :ogt: emoji
 *   public/brand/discord-icon.gif       320 x 320  the server icon, animated (Server Boost level 1)
 *   public/brand/discord-splash.png    1920 x 1080 the invite background (Server Boost level 1)
 *   public/brand/discord-banner.png     960 x 540  the server banner (Server Boost level 2)
 *   public/brand/discord-welcome.png   1100 x 360  under every welcome message
 *   public/brand/discord-goodbye.png   1100 x 260  under every goodbye message
 *   public/brand/discord-rules.png     1100 x 300  above the rules
 *   public/brand/emoji/<item>.png       128 x 128  extra custom emojis (discord-bot/lib/plan.mjs EMOJIS)
 *   public/brand/stickers/*.png         320 x 320  server stickers (plan.mjs STICKERS)
 *   src/app/icon.png, src/app/apple-icon.png, public/favicon.ico,
 *   public/brand/icon-192.png, icon-512.png, og.png   the website's icons and link preview
 *
 * The icon is the real logo as big as the circle allows, on a Growtopia day:
 * a glowing sky with turning sun rays, and the game's own grass and dirt tiles
 * with a World Lock and a Diamond Lock on them. The same face is the site's
 * favicon, home-screen icon and link preview (og.png).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT, loadSharp, seeded, linear, radial, rays, cloud, hills, sparkle, title, sprite, logoWithShadow } from "./art-kit.mjs";

const BRAND = join(ROOT, "public", "brand");

/* ---------------- the icon ---------------- */

/*
  THE FACE OF OLDGROWTOPIA (bot, server icon, favicon, home-screen icon,
  link preview): the real logo on a Growtopia day - sky, sun rays and a glow
  behind the logo, clouds, sparkles, and the game's own grass and dirt tiles
  with a World Lock and a Diamond Lock standing on them.
*/

/** The sky part (SVG): `t` (0..1) turns the rays and twinkles the sparkles (the GIF's frames). */
function skySvg(W, H, { t = 0, cx = W / 2, cy = H * 0.43, clouds = true, sparkles = [] } = {}) {
  const k = Math.min(W, H) / 512;
  const tw = (phase) => (0.3 + 0.7 * Math.abs(Math.sin(Math.PI * (t * 2 + phase)))).toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      ${linear("sky", [[0, "#2aa6f0"], [0.55, "#6fcbf8"], [1, "#c9ecfb"]])}
      ${radial("glow", [[0, "#ffffff", 0.95], [0.45, "#fff6c0", 0.55], [1, "#fff6c0", 0]])}
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    ${rays(cx, cy, 32, Math.max(W, H) * 1.1, "#ffffff", 0.2, t * 22.5)}
    <ellipse cx="${cx}" cy="${cy}" rx="${Math.min(W * 0.48, 250 * k * (W / Math.min(W, H)))}" ry="${210 * k}" fill="url(#glow)"/>
    ${clouds ? `${cloud(W * 0.15, H * 0.13, 1.05 * k, "#ffffff", 0.95)}${cloud(W * 0.84, H * 0.1, 0.85 * k, "#ffffff", 0.9)}` : ""}
    ${sparkles.map(([x, y, r, ph], i) => sparkle(x * W, y * H, r * k, i % 2 ? "#fff8c0" : "#ffffff", tw(ph))).join("")}
  </svg>`;
}

/** The game's floor: a row of Dirt blocks with their grass (item 2) on plain dirt, pixel-sharp, `W` wide from `top` down. */
async function pixelFloor(sharp, W, H, top, tile) {
  const dirt = await sharp(join(ROOT, "public", "items", "dirt.png")).resize(tile, tile, { kernel: "nearest" }).png().toBuffer();
  const block = await sharp(join(ROOT, "public", "items", "id", "2.png")).resize(tile, tile, { kernel: "nearest" }).png().toBuffer();
  const under = Math.max(0, H - top - Math.round(tile * 0.5));
  const rows = Math.ceil(under / tile) * tile; // @note a tile can't be taller than what it is laid on: lay whole rows, then cut
  const dirtStrip = under ? await sharp(await sharp({ create: { width: W, height: rows, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: dirt, tile: true, top: 0, left: 0 }]).png().toBuffer()).extract({ left: 0, top: 0, width: W, height: under }).png().toBuffer() : null;
  const blockRow = await sharp({ create: { width: W, height: tile, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: block, tile: true, top: 0, left: 0 }]).png().toBuffer();
  const shadeH = Math.max(1, H - top - tile);
  const shade = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${shadeH}"><defs>${linear("s", [[0, "#000", 0], [1, "#000", 0.3]])}</defs><rect width="${W}" height="${shadeH}" fill="url(#s)"/></svg>`);
  return [...(dirtStrip ? [{ input: dirtStrip, left: 0, top: top + Math.round(tile * 0.5) }] : []), { input: blockRow, left: 0, top }, ...(H - top > tile ? [{ input: shade, left: 0, top: top + tile }] : [])];
}

/** A Growtopia scene: sky, floor, items standing or floating, the logo; one frame at `t`. */
async function growScene(sharp, W, H, { t = 0, logoW, logoCy, floorTop, tile, items = [], sparkles = [], text = [], bob = 0 } = {}) {
  const layers = [...(await pixelFloor(sharp, W, H, floorTop, tile))];
  for (const [id, x, y, size] of items) layers.push(...(await sprite(sharp, id, size, Math.round(x - size / 2), Math.round(y - size / 2))));
  const logoH = Math.round(logoW / (1282 / 550));
  const dy = Math.round(Math.sin(t * Math.PI * 2) * bob);
  const lg = await logoWithShadow(sharp, logoH, 0, 0, { blur: Math.max(2, logoH / 40), dy: Math.max(2, logoH / 30), opacity: 0.5 });
  const left = Math.round((W - lg.width) / 2), top = Math.round(logoCy - lg.height / 2) + dy;
  for (const l of lg.layers) layers.push({ ...l, left: l.left + left, top: l.top + top });
  if (text.length) layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${text.join("")}</svg>`), left: 0, top: 0 });
  return sharp(Buffer.from(skySvg(W, H, { t, cy: logoCy, sparkles }))).composite(layers).png({ compressionLevel: 9 }).toBuffer();
}

const ICON_SPARKLES = [[0.12, 0.42, 15, 0], [0.9, 0.4, 13, 0.33], [0.76, 0.16, 11, 0.66], [0.24, 0.17, 10, 0.5], [0.5, 0.08, 9, 0.15]];

/** The square face at `S` px (Discord crops it to a circle: everything stays inside). */
function iconScene(sharp, S, t = 0) {
  const k = S / 512;
  return growScene(sharp, S, S, {
    t, logoW: Math.round(478 * k), logoCy: Math.round(226 * k), floorTop: Math.round(424 * k), tile: Math.round(64 * k), bob: 5 * k,
    items: [[242, 150 * k, 392 * k, Math.round(56 * k)], [1796, 362 * k, 392 * k, Math.round(56 * k)]],
    sparkles: ICON_SPARKLES,
  });
}

/** A .ico of PNG images (the browsers' favicon.ico). */
function ico(images) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const dir = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([head, ...dir, ...images.map((i) => i.data)]);
}

async function icons(sharp) {
  await mkdir(join(BRAND, "emoji"), { recursive: true });
  const png = await iconScene(sharp, 512);
  await writeFile(join(BRAND, "discord-icon.png"), png);
  await writeFile(join(BRAND, "icon-512.png"), png);
  await writeFile(join(BRAND, "emoji", "ogt.png"), await sharp(png).resize(128, 128).png({ compressionLevel: 9 }).toBuffer()); // @note :ogt: (emojis: 256 KB at most)
  await writeFile(join(BRAND, "icon-192.png"), await sharp(png).resize(192, 192).png({ compressionLevel: 9 }).toBuffer());
  await writeFile(join(ROOT, "src", "app", "icon.png"), await sharp(png).resize(256, 256).png({ compressionLevel: 9 }).toBuffer());
  await writeFile(join(ROOT, "src", "app", "apple-icon.png"), await sharp(png).resize(180, 180).flatten({ background: "#2aa6f0" }).removeAlpha().png().toBuffer());

  /* favicon.ico: the logo fills the square (at 16-48 px the sky and floor would only make it smaller) */
  const fav = async (size) => {
    const lg = await sharp(join(BRAND, "logo.png")).resize({ width: Math.round(size * 0.98), height: size, fit: "inside" }).png().toBuffer();
    const m = await sharp(lg).metadata();
    const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><defs>${linear("b", [[0, "#2aa6f0"], [1, "#9fdcfa"]])}</defs><rect width="${size}" height="${size}" rx="${size * 0.18}" fill="url(#b)"/><rect y="${size * 0.82}" width="${size}" height="${size * 0.18}" fill="#5cc93a"/></svg>`);
    return sharp(bg).composite([{ input: lg, left: Math.round((size - m.width) / 2), top: Math.round((size * 0.86 - m.height) / 2) }]).png().toBuffer();
  };
  await writeFile(join(ROOT, "public", "favicon.ico"), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await fav(size) })))));

  /* The animated server icon: the rays turn 1/16 of a circle (looks endless), the sparkles twinkle, the logo bobs */
  const FRAMES = 24, S = 320;
  const frames = [];
  for (let i = 0; i < FRAMES; i++) frames.push(await iconScene(sharp, S, i / FRAMES));
  const gif = await sharp(frames, { join: { animated: true } }).gif({ loop: 0, delay: Array(FRAMES).fill(70), effort: 10, dither: 0.6 }).toBuffer();
  await writeFile(join(BRAND, "discord-icon.gif"), gif);

  /* The link preview (Google, Discord, WhatsApp...) */
  const og = await growScene(sharp, 1200, 630, {
    logoW: 860, logoCy: 268, floorTop: 540, tile: 64,
    items: [[242, 120, 500, 72], [1796, 1080, 500, 72], [7188, 210, 160, 64], [1784, 1010, 150, 80], [1458, 300, 506, 56], [2978, 900, 506, 56]],
    sparkles: [[0.08, 0.4, 16, 0], [0.93, 0.45, 14, 0.4], [0.5, 0.06, 12, 0.7]],
    text: [title(600, 600, "oldgrowtopia.com", { size: 40, fill: "#ffffff", stroke: "#1d3f9e", strokeWidth: 9, id: "og" })],
  });
  await writeFile(join(BRAND, "og.png"), og);
  console.log(`icon ${png.length} bytes, animated ${gif.length} bytes, og ${og.length} bytes`);
}

/* ---------------- the scenes ---------------- */

/** A wide Growtopia day: sky, sun rays, clouds, hills and the grass-and-dirt floor. */
function sceneSvg(W, H, { seed = 3, dusk = false, floor = true } = {}) {
  const r = seeded(seed);
  const sky = dusk ? [[0, "#2a2f7a"], [0.55, "#8a5ab8"], [1, "#ffb37a"]] : [[0, "#3db6f5"], [0.6, "#9fd8fa"], [1, "#d2c8f6"]];
  const sunX = W * 0.86, sunY = H * 0.2;
  const g = H / 540;
  let clouds = "";
  for (let i = 0; i < 6; i++) clouds += cloud(r() * W, H * (0.08 + r() * 0.3), (0.7 + r() * 0.9) * g, "#ffffff", dusk ? 0.35 : 0.85);
  let sp = "";
  for (let i = 0; i < 18; i++) sp += sparkle(r() * W, r() * H * 0.6, (4 + r() * 8) * g, "#ffffff", 0.4 + r() * 0.6);
  const ground = H * 0.84;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>${linear("sky", sky)}${radial("sun", [[0, "#fffbd0"], [0.7, "#ffe44d"], [1, "#f5c935"]])}${radial("glow", [[0, "#ffffff", 0.7], [1, "#ffffff", 0]])}</defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    ${rays(sunX, sunY, 30, W * 1.2, "#ffffff", dusk ? 0.08 : 0.14)}
    <circle cx="${sunX}" cy="${sunY}" r="${110 * g}" fill="#fff6a8" opacity="0.3"/><circle cx="${sunX}" cy="${sunY}" r="${68 * g}" fill="url(#sun)"/>
    ${clouds}${sp}
    <ellipse cx="${W / 2}" cy="${H * 0.42}" rx="${W * 0.36}" ry="${H * 0.3}" fill="url(#glow)"/>
    ${hills(W, H, ground - 90 * g, 70 * g, 6, dusk ? "#6a4a9a" : "#a497e6", r)}
    ${hills(W, H, ground - 40 * g, 50 * g, 7, dusk ? "#523883" : "#8c72d6", r)}
    ${floor ? `<rect y="${ground}" width="${W}" height="${H - ground}" fill="#7a4a24"/>
      ${Array.from({ length: Math.ceil(W / (64 * g)) }, (_, i) => `<rect x="${i * 64 * g + 10 * g}" y="${ground + 30 * g}" width="${26 * g}" height="${12 * g}" rx="${5 * g}" fill="#5a3418" opacity="0.5"/><rect x="${i * 64 * g + 40 * g}" y="${ground + 58 * g}" width="${18 * g}" height="${10 * g}" rx="${4 * g}" fill="#5a3418" opacity="0.5"/>`).join("")}
      <rect y="${ground - 6 * g}" width="${W}" height="${20 * g}" fill="#5cc93a"/><rect y="${ground + 12 * g}" width="${W}" height="${5 * g}" fill="#3f9e2a"/>` : ""}
  </svg>`;
}

/** Item sprites standing on the floor and floating round the logo. */
async function props(sharp, W, H, list) {
  const out = [];
  for (const [id, fx, fy, size] of list) out.push(...(await sprite(sharp, id, size, Math.round(fx * W - size / 2), Math.round(fy * H - size / 2))));
  return out;
}

async function scene(sharp, W, H, { logoH, logoTop, text = [], items = [], dusk = false, seed } = {}) {
  /* The game's own grass and dirt tiles as the floor, scaled by whole steps */
  const tile = Math.max(32, Math.round((H / 540) * 2) * 32);
  const layers = [...(await pixelFloor(sharp, W, H, Math.round(H * 0.84), tile))];
  layers.push(...(await props(sharp, W, H, items)));
  if (logoH) {
    const lg = await logoWithShadow(sharp, logoH, 0, 0, { blur: 10 * (H / 540), dy: 10 * (H / 540) });
    const left = Math.round((W - lg.width) / 2);
    for (const l of lg.layers) layers.push({ ...l, left: l.left + left, top: l.top + logoTop });
  }
  if (text.length) layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${text.join("")}</svg>`), left: 0, top: 0 });
  return sharp(Buffer.from(sceneSvg(W, H, { seed, dusk, floor: false }))).composite(layers).png({ compressionLevel: 9 }).toBuffer();
}

/** The game's 32 px item art, scaled by whole steps (pixel-sharp) into a transparent square. */
async function pixelItem(sharp, id, size) {
  const step = Math.floor((size * 0.9) / 32);
  const img = await sharp(join(ROOT, "public", "items", "id", `${id}.png`)).resize(32 * step, 32 * step, { kernel: "nearest" }).png().toBuffer();
  const pad = Math.floor((size - 32 * step) / 2);
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: img, left: pad, top: pad }]).png({ compressionLevel: 9 }).toBuffer();
}

async function emojisAndStickers(sharp) {
  await mkdir(join(BRAND, "emoji"), { recursive: true });
  await mkdir(join(BRAND, "stickers"), { recursive: true });
  for (const id of [1486, 1458, 1784, 1460, 1674, 900, 1836, 1438, 2978, 1680, 718, 4, 5640, 1950, 1738, 1204]) await writeFile(join(BRAND, "emoji", `${id}.png`), await pixelItem(sharp, id, 128));
  for (const id of [242, 1796, 7188, 1784, 1458, 112]) await writeFile(join(BRAND, "stickers", `${id}.png`), await pixelItem(sharp, id, 320));
  const lg = await sharp(join(BRAND, "logo.png")).resize({ width: 310, height: 310, fit: "inside" }).png().toBuffer();
  const meta = await sharp(lg).metadata();
  await writeFile(join(BRAND, "stickers", "logo.png"), await sharp({ create: { width: 320, height: 320, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: lg, left: Math.round((320 - meta.width) / 2), top: Math.round((320 - meta.height) / 2) }]).png({ compressionLevel: 9 }).toBuffer());
  const gg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">${sparkle(52, 70, 22, "#ffe680")}${sparkle(270, 250, 18, "#ffe680")}${sparkle(266, 60, 12, "#ffffff")}
    ${title(160, 205, "GG!", { size: 150, fill: "#fffbe0", fill2: "#ffc531", stroke: "#24543a", id: "gg" })}</svg>`;
  await writeFile(join(BRAND, "stickers", "gg.png"), await sharp(Buffer.from(gg)).png({ compressionLevel: 9 }).toBuffer());
}

async function main() {
  const sharp = await loadSharp();
  await icons(sharp);
  await emojisAndStickers(sharp);

  /* The invite background: big, the logo in the middle, the game's locks and wings round it */
  const SPLASH = [[242, 0.16, 0.3, 128], [1796, 0.84, 0.32, 128], [7188, 0.1, 0.62, 112], [1784, 0.9, 0.62, 140], [1458, 0.24, 0.8, 96], [2978, 0.76, 0.8, 96]];
  await writeFile(join(BRAND, "discord-splash.png"), await scene(sharp, 1920, 1080, { logoH: 440, logoTop: 230, items: SPLASH, seed: 5,
    text: [title(960, 840, "oldgrowtopia.com", { size: 72, fill: "#ffffff", stroke: "#1d3f9e", id: "s" })] }));
  await writeFile(join(BRAND, "discord-banner.png"), await scene(sharp, 960, 540, { logoH: 230, logoTop: 96, items: SPLASH.map(([i, x, y, s]) => [i, x, y, Math.round(s / 2)]), seed: 6,
    text: [title(480, 424, "oldgrowtopia.com", { size: 38, fill: "#ffffff", stroke: "#1d3f9e", id: "b" })] }));

  /* Welcome / goodbye / rules: the words carry the picture, the logo sits small at the left */
  const side = (W, H) => [[242, 0.06, 0.72, 64], [1796, 0.94, 0.72, 64]];
  await writeFile(join(BRAND, "discord-welcome.png"), await scene(sharp, 1100, 360, { seed: 7, items: side(1100, 360),
    logoH: 120, logoTop: 26,
    text: [title(550, 232, "Welcome to OldGrowtopia!", { size: 68, fill: "#fffbe0", fill2: "#ffd23c", stroke: "#24543a", id: "w" }),
      title(550, 288, "Read the rules, link your GrowID and start growing", { size: 28, fill: "#ffffff", stroke: "#1d3f9e", strokeWidth: 7, id: "w2" })] }));
  await writeFile(join(BRAND, "discord-goodbye.png"), await scene(sharp, 1100, 260, { seed: 8, dusk: true, items: [[1458, 0.08, 0.66, 64], [242, 0.92, 0.66, 64]],
    text: [title(550, 128, "See you soon!", { size: 72, fill: "#ffffff", fill2: "#ffd8f0", stroke: "#2a1a5a", id: "g" }),
      title(550, 182, "The worlds will be waiting for you", { size: 28, fill: "#ffffff", stroke: "#2a1a5a", strokeWidth: 7, id: "g2" })] }));
  await writeFile(join(BRAND, "discord-rules.png"), await scene(sharp, 1100, 300, { seed: 9, items: [[3402, 0.07, 0.62, 72], [7188, 0.93, 0.62, 72]],
    text: [title(550, 150, "Server Rules", { size: 92, fill: "#fffbe0", fill2: "#ffd23c", stroke: "#24543a", id: "r" }),
      title(550, 212, "Read them, then press Accept below to unlock the server", { size: 28, fill: "#ffffff", stroke: "#1d3f9e", strokeWidth: 7, id: "r2" })] }));

  for (const f of ["discord-splash.png", "discord-banner.png", "discord-welcome.png", "discord-goodbye.png", "discord-rules.png"])
    console.log(f, (await readFile(join(BRAND, f))).length, "bytes");
}

if (process.argv[1] === new URL(import.meta.url).pathname) await main();
