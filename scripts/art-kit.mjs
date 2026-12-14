/**
 * Drawing kit for the OldGrowtopia brand art (scripts/event-banners.mjs,
 * scripts/discord-art.mjs): SVG pieces in the game's look (sky, sun rays,
 * puffy clouds, rolling hills, sparkles...), the game's own item sprites
 * scaled up pixel-sharp, and the logo.
 *
 * Run the scripts in the site image (it has sharp with librsvg + Pango):
 *
 *   docker run --rm --platform linux/amd64 \
 *     -v "$PWD/scripts:/app/scripts" -v "$PWD/public:/app/public" -v "$PWD/game-overrides:/app/game-overrides" \
 *     -w /app --entrypoint node oldgrowtopia-mac-site:latest scripts/event-banners.mjs
 *
 * Text uses Fredoka Bold (scripts/assets/fonts, OFL - the website's font as a
 * static TTF): fontconfig is pointed at that folder before sharp loads.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
export const FONT = "Fredoka OGT";

/** sharp, with fontconfig seeing only our font (set before libvips starts). */
export async function loadSharp() {
  const conf = join(tmpdir(), "ogt-fonts.conf");
  writeFileSync(conf, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${join(ROOT, "scripts", "assets", "fonts")}</dir><cachedir>${join(tmpdir(), "ogt-fc")}</cachedir></fontconfig>`);
  process.env.FONTCONFIG_FILE = conf;
  return (await import("sharp")).default;
}

/** Seeded random numbers: the same art every run. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ---------------- SVG pieces ---------------- */

export function linear(id, stops, vertical = true) {
  const s = stops.map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`).join("");
  return `<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${s}</linearGradient>`;
}

export function radial(id, stops, cx = 0.5, cy = 0.5, r = 0.5) {
  const s = stops.map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`).join("");
  return `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${s}</radialGradient>`;
}

/** Sun rays: `n` wedges round (cx, cy), every other one lit. */
export function rays(cx, cy, n, len, color = "#ffffff", opacity = 0.16, rotate = 0) {
  let out = "";
  for (let i = 0; i < n; i += 2) {
    const a0 = ((i / n) * 360 + rotate) * (Math.PI / 180);
    const a1 = (((i + 1) / n) * 360 + rotate) * (Math.PI / 180);
    out += `<path d="M${cx} ${cy} L${(cx + Math.cos(a0) * len).toFixed(1)} ${(cy + Math.sin(a0) * len).toFixed(1)} L${(cx + Math.cos(a1) * len).toFixed(1)} ${(cy + Math.sin(a1) * len).toFixed(1)} Z"/>`;
  }
  return `<g fill="${color}" opacity="${opacity}">${out}</g>`;
}

/** A puffy Growtopia cloud (flat bottom). */
export function cloud(x, y, s = 1, fill = "#ffffff", opacity = 0.95) {
  return `<g transform="translate(${x} ${y}) scale(${s})" fill="${fill}" opacity="${opacity}">
    <rect x="-46" y="-6" width="92" height="22" rx="11"/>
    <circle cx="-20" cy="-6" r="17"/><circle cx="8" cy="-14" r="22"/><circle cx="32" cy="-2" r="14"/>
  </g>`;
}

/** Rolling hills from `baseY` down to the bottom. */
export function hills(W, H, baseY, amp, waves, fill, rand, extra = "") {
  const step = W / waves;
  let d = `M0 ${H} L0 ${(baseY + (rand() - 0.5) * amp * 0.4).toFixed(1)}`;
  for (let i = 0; i < waves; i++) {
    const x1 = step * i + step / 2, y1 = baseY - amp * (0.55 + rand() * 0.7);
    const x2 = step * (i + 1), y2 = baseY + (rand() - 0.3) * amp * 0.35;
    d += ` Q${x1.toFixed(1)} ${y1.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  return `<path d="${d} L${W} ${H} Z" fill="${fill}" ${extra}/>`;
}

/** A 4-point sparkle. */
export function sparkle(x, y, r, fill = "#ffffff", opacity = 1) {
  const k = r * 0.22;
  return `<path d="M${x} ${y - r} Q${x + k} ${y - k} ${x + r} ${y} Q${x + k} ${y + k} ${x} ${y + r} Q${x - k} ${y + k} ${x - r} ${y} Q${x - k} ${y - k} ${x} ${y - r} Z" fill="${fill}" opacity="${opacity}"/>`;
}

export function star(x, y, r, fill, opacity = 1, rot = 0) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2 + (rot * Math.PI) / 180;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(x + Math.cos(a) * rr).toFixed(1)},${(y + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(" ")}" fill="${fill}" opacity="${opacity}"/>`;
}

export function heart(x, y, s, fill, opacity = 1, rot = 0) {
  return `<path transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" d="M0 6 C-2 2 -10 -2 -10 -8 C-10 -13 -4 -15 0 -10 C4 -15 10 -13 10 -8 C10 -2 2 2 0 6 Z" fill="${fill}" opacity="${opacity}"/>`;
}

export function snowflake(x, y, r, stroke = "#ffffff", opacity = 0.9) {
  let arms = "";
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    const ex = x + Math.cos(a) * r, ey = y + Math.sin(a) * r;
    const mx = x + Math.cos(a) * r * 0.55, my = y + Math.sin(a) * r * 0.55;
    const b1 = a + 0.6, b2 = a - 0.6;
    arms += `M${x} ${y} L${ex.toFixed(1)} ${ey.toFixed(1)} M${mx.toFixed(1)} ${my.toFixed(1)} L${(mx + Math.cos(b1) * r * 0.32).toFixed(1)} ${(my + Math.sin(b1) * r * 0.32).toFixed(1)} M${mx.toFixed(1)} ${my.toFixed(1)} L${(mx + Math.cos(b2) * r * 0.32).toFixed(1)} ${(my + Math.sin(b2) * r * 0.32).toFixed(1)} `;
  }
  return `<path d="${arms}" stroke="${stroke}" stroke-width="${Math.max(1.2, r * 0.14).toFixed(1)}" stroke-linecap="round" fill="none" opacity="${opacity}"/>`;
}

/** A maple leaf. */
export function leaf(x, y, s, fill, rot = 0, opacity = 1) {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" opacity="${opacity}">
    <path d="M0 -12 L3 -6 L8 -8 L6 -2 L11 0 L6 3 L7 7 L2 5 L1 10 L-1 10 L-2 5 L-7 7 L-6 3 L-11 0 L-6 -2 L-8 -8 L-3 -6 Z" fill="${fill}"/>
    <path d="M0 -6 L0 13" stroke="#6b3a12" stroke-width="1.2" opacity="0.6"/>
  </g>`;
}

export function clover(x, y, s, fill = "#3fae3a", rot = 0, opacity = 1) {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" fill="${fill}" opacity="${opacity}">
    <circle cx="0" cy="-6" r="5.5"/><circle cx="6" cy="0" r="5.5"/><circle cx="0" cy="6" r="5.5"/><circle cx="-6" cy="0" r="5.5"/>
    <path d="M0 0 Q4 10 8 14" stroke="${fill}" stroke-width="2" fill="none"/>
  </g>`;
}

export function confetti(x, y, w, h, fill, rot, opacity = 0.95) {
  return `<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" rx="1.5" fill="${fill}" opacity="${opacity}" transform="rotate(${rot} ${x} ${y})"/>`;
}

export function bat(x, y, s, fill = "#1a0f24", opacity = 1) {
  return `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -3 C2 -6 4 -6 5 -3 C8 -8 14 -8 18 -4 C14 -3 12 0 12 3 C9 0 6 1 5 3 C3 1 1 2 0 4 C-1 2 -3 1 -5 3 C-6 1 -9 0 -12 3 C-12 0 -14 -3 -18 -4 C-14 -8 -8 -8 -5 -3 C-4 -6 -2 -6 0 -3 Z" fill="${fill}" opacity="${opacity}"/>`;
}

export function lantern(x, y, s, body = "#e8332b", trim = "#f7c843", opacity = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})" opacity="${opacity}">
    <line x1="0" y1="-40" x2="0" y2="-14" stroke="#3a2412" stroke-width="1.5"/>
    <rect x="-7" y="-16" width="14" height="4" rx="1" fill="${trim}"/>
    <ellipse cx="0" cy="0" rx="15" ry="13" fill="${body}"/>
    <path d="M-8 -11 Q-12 0 -8 11 M0 -13 L0 13 M8 -11 Q12 0 8 11" stroke="#00000033" stroke-width="1.4" fill="none"/>
    <ellipse cx="-5" cy="-5" rx="4" ry="3" fill="#ffffff" opacity="0.35"/>
    <rect x="-7" y="12" width="14" height="4" rx="1" fill="${trim}"/>
    <path d="M-4 16 L-5 26 M0 16 L0 28 M4 16 L5 26" stroke="${trim}" stroke-width="1.5"/>
  </g>`;
}

export function balloon(x, y, s, fill, opacity = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})" opacity="${opacity}">
    <path d="M0 16 Q-4 26 2 34 Q6 42 0 50" stroke="#ffffff" stroke-width="1" fill="none" opacity="0.7"/>
    <ellipse cx="0" cy="0" rx="12" ry="15" fill="${fill}"/>
    <path d="M-2 15 L2 15 L0 18 Z" fill="${fill}"/>
    <ellipse cx="-4" cy="-6" rx="3" ry="5" fill="#ffffff" opacity="0.4"/>
  </g>`;
}

/** A firework burst. */
export function burst(x, y, r, color, opacity = 0.95, n = 14) {
  let out = "";
  for (let i = 0; i < n; i++) {
    const a = ((Math.PI * 2) / n) * i;
    const x1 = x + Math.cos(a) * r * 0.25, y1 = y + Math.sin(a) * r * 0.25;
    const x2 = x + Math.cos(a) * r, y2 = y + Math.sin(a) * r;
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
    out += `<circle cx="${(x + Math.cos(a) * r * 1.12).toFixed(1)}" cy="${(y + Math.sin(a) * r * 1.12).toFixed(1)}" r="${(r * 0.05).toFixed(1)}" fill="${color}" stroke="none"/>`;
  }
  return `<g stroke="${color}" stroke-width="${Math.max(1.5, r * 0.06).toFixed(1)}" stroke-linecap="round" opacity="${opacity}">${out}</g>`;
}

/** Bunting: a sagging string with triangle flags from (x1,y1) to (x2,y2). */
export function bunting(x1, y1, x2, y2, sag, colors, flag = 22) {
  const n = Math.max(2, Math.floor(Math.hypot(x2 - x1, y2 - y1) / (flag * 1.15)));
  const at = (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + Math.sin(Math.PI * t) * sag];
  let flags = "";
  for (let i = 0; i < n; i++) {
    const [ax, ay] = at((i + 0.1) / n), [bx, by] = at((i + 0.9) / n), [cx, cy] = at((i + 0.5) / n);
    flags += `<path d="M${ax.toFixed(1)} ${ay.toFixed(1)} L${bx.toFixed(1)} ${by.toFixed(1)} L${cx.toFixed(1)} ${(cy + flag).toFixed(1)} Z" fill="${colors[i % colors.length]}"/>`;
  }
  const [mx, my] = at(0.5);
  return `<path d="M${x1} ${y1} Q${mx.toFixed(1)} ${(my + sag).toFixed(1)} ${x2} ${y2}" stroke="#3a2412" stroke-width="1.5" fill="none" opacity="0.7"/>${flags}`;
}

export function pine(x, y, s, fill = "#1f6b45", snow = null) {
  const tiers = [[0, 26], [-14, 20], [-26, 14]];
  let out = `<rect x="-3" y="0" width="6" height="8" fill="#5a3418"/>`;
  for (const [ty, w] of tiers) {
    out += `<path d="M${-w} ${ty + 2} L0 ${ty - 22} L${w} ${ty + 2} Z" fill="${fill}"/>`;
    if (snow) out += `<path d="M${-w * 0.55} ${ty - 9} L0 ${ty - 22} L${w * 0.55} ${ty - 9} Q0 ${ty - 4} ${-w * 0.55} ${ty - 9} Z" fill="${snow}"/>`;
  }
  return `<g transform="translate(${x} ${y}) scale(${s})">${out}</g>`;
}

export function palm(x, y, s) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <path d="M0 0 Q4 -30 -2 -62" stroke="#8a5a2b" stroke-width="7" fill="none" stroke-linecap="round"/>
    <g fill="#2f9e44">
      <path d="M-2 -62 Q-30 -70 -46 -50 Q-26 -60 -2 -58 Z"/><path d="M-2 -62 Q26 -74 44 -54 Q22 -62 -2 -58 Z"/>
      <path d="M-2 -62 Q-18 -86 -40 -84 Q-18 -76 -4 -60 Z"/><path d="M-2 -62 Q14 -88 36 -86 Q16 -76 0 -60 Z"/>
    </g>
  </g>`;
}

export function egg(x, y, s, fill, stripe, rot = 0) {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">
    <ellipse cx="0" cy="0" rx="10" ry="13" fill="${fill}"/>
    <path d="M-9.6 -2 Q-5 -6 0 -2 Q5 2 9.6 -2" stroke="${stripe}" stroke-width="2.4" fill="none"/>
    <path d="M-9 5 Q-4 1 0 5 Q4 9 9 5" stroke="${stripe}" stroke-width="2" fill="none"/>
    <ellipse cx="-4" cy="-6" rx="2.5" ry="3.5" fill="#ffffff" opacity="0.45"/>
  </g>`;
}

export function radiation(x, y, r, fill = "#1b2a12", bg = "#d8f53a", opacity = 1) {
  let blades = "";
  for (let i = 0; i < 3; i++) {
    const a0 = ((i * 120 - 90 - 30) * Math.PI) / 180, a1 = ((i * 120 - 90 + 30) * Math.PI) / 180;
    const ri = r * 0.28, ro = r * 0.85;
    blades += `<path d="M${(x + Math.cos(a0) * ri).toFixed(1)} ${(y + Math.sin(a0) * ri).toFixed(1)} L${(x + Math.cos(a0) * ro).toFixed(1)} ${(y + Math.sin(a0) * ro).toFixed(1)} A${ro} ${ro} 0 0 1 ${(x + Math.cos(a1) * ro).toFixed(1)} ${(y + Math.sin(a1) * ro).toFixed(1)} L${(x + Math.cos(a1) * ri).toFixed(1)} ${(y + Math.sin(a1) * ri).toFixed(1)} A${ri} ${ri} 0 0 0 ${(x + Math.cos(a0) * ri).toFixed(1)} ${(y + Math.sin(a0) * ri).toFixed(1)} Z"/>`;
  }
  return `<g opacity="${opacity}"><circle cx="${x}" cy="${y}" r="${r}" fill="${bg}"/><g fill="${fill}">${blades}<circle cx="${x}" cy="${y}" r="${(r * 0.18).toFixed(1)}"/></g></g>`;
}

/** Text in the logo's style: a light fill with a thick dark outline and a soft drop shadow. */
export function title(x, y, text, { size = 64, fill = "#fff6c8", fill2 = null, stroke = "#3b2a0a", strokeWidth = null, anchor = "middle", id = "t" } = {}) {
  const sw = strokeWidth ?? Math.max(4, size * 0.16);
  const grad = fill2 ? `<defs>${linear(`${id}g`, [[0, fill], [1, fill2]])}</defs>` : "";
  const paint = fill2 ? `url(#${id}g)` : fill;
  return `${grad}<g font-family="${FONT}" font-weight="700" font-size="${size}" text-anchor="${anchor}">
    <text x="${x}" y="${y + size * 0.07}" fill="#000000" opacity="0.35" stroke="#000000" stroke-width="${sw}" stroke-linejoin="round">${esc(text)}</text>
    <text x="${x}" y="${y}" fill="${paint}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" paint-order="stroke">${esc(text)}</text>
  </g>`;
}

/* ---------------- pictures ---------------- */

/** An item's sprite from public/items/id, scaled pixel-sharp, with a soft shadow under it. Returns composite entries. */
export async function sprite(sharp, id, size, left, top, { shadow = true, rotate = 0 } = {}) {
  const file = join(ROOT, "public", "items", "id", `${id}.png`);
  let img = sharp(file).resize(size, size, { kernel: "nearest" });
  if (rotate) img = sharp(await img.png().toBuffer()).rotate(rotate, { background: { r: 0, g: 0, b: 0, alpha: 0 } });
  const png = await img.png().toBuffer();
  const meta = await sharp(png).metadata();
  const out = [];
  if (shadow) {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) { data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = Math.round(data[i + 3] * 0.4); }
    const sh = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).blur(2.2).png().toBuffer();
    out.push({ input: sh, left: Math.round(left + size * 0.05), top: Math.round(top + size * 0.08) });
  }
  out.push({ input: png, left: Math.round(left - (meta.width - size) / 2), top: Math.round(top - (meta.height - size) / 2) });
  return out;
}

/** The logo at a height, with a soft glow round it. */
export async function logo(sharp, height) {
  return sharp(join(ROOT, "public", "brand", "logo.png")).resize({ height, fit: "inside" }).png().toBuffer();
}

/** Same as logo() plus a drop shadow (returns [shadow, logo] composites at left/top). */
export async function logoWithShadow(sharp, height, left, top, { blur = 6, opacity = 0.45, dy = 6 } = {}) {
  dy = Math.round(dy);
  const png = await logo(sharp, height);
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) { data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = Math.round(data[i + 3] * opacity); }
  const pad = Math.ceil(blur * 3);
  const sh = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .blur(blur).png().toBuffer();
  return { width: info.width, height: info.height, layers: [{ input: sh, left: left - pad, top: top - pad + dy }, { input: png, left, top }] };
}

/* ---------------- game texture ---------------- */

/**
 * RGBA image (display orientation, `width` x `height`) -> RTPACK'ed RTTXTR of
 * `texWidth` x `texHeight`, the client's own layout: a power-of-two texture
 * whose visible part starts at the top-left, rows stored bottom-up (OpenGL),
 * zlib packed (see src/lib/rttex.ts).
 */
export function encodeRttex(rgba, width, height, texWidth, texHeight, deflateSync) {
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
