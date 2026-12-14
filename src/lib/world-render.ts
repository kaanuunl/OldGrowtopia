import "server-only";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement as h } from "react";
import { ImageResponse } from "next/og";
import { decodeRttex, encodePng, FIGURE, scaleNearest, type Image } from "@/lib/avatar";
import { avatarBodyPng } from "@/lib/avatar-of";
import { loadGameAsset } from "@/lib/game-assets";
import { worldRenderedAt, worldSnapshot, type WorldSnapshot } from "@/lib/game-db";
import { itemArt, type ItemArt } from "@/lib/items-dat";

/**
 * /renderworld PICTURES (Growtopia's world renders).
 *
 * Growtopia's own renders are 16 pixels a tile (1600 x 960 for a 100 x 60
 * world): the sky, the background blocks, the foreground blocks, and over
 * the bottom rows a dark band with everyone who has access and "Visit
 * "WORLD" in Growtopia". This draws the same from the snapshot the game
 * keeps (`world_render`), with the game's own textures.
 *
 * Which cell of a block's texture is drawn depends on its neighbours, like
 * in the game. The tables below were read off the game's own sheets (Wooden
 * Background and Clouds show every inner corner, the plumbing every pipe
 * end, the fences and pillars their end pieces):
 *
 *   spread 2  smart edge, 8 x 6 cells (47 used): open sides + inner corners
 *   spread 3  horizontal, 4 cells: right-connected, both, left-connected, alone
 *   spread 5  four ways, 8 x 2 cells: one per combination of joined sides
 *   spread 7  vertical, 4 cells: joined above, both, joined below, alone
 *   spread 4/9  clings to a solid neighbour, 4 cells: left, top, right, bottom
 *   spread 6  one of 4 cells by position
 *
 * A block joins only the same block; the world's edge counts as joined.
 */

const TILE = 16; // @note pixels per tile in the picture
const BAND = 96; // @note the names band over the bottom rows (Growtopia: 96 px)
/* avatarBodyPng's picture: FIGURE's window enlarged; the body's centre (tile x 16) and the feet (its bottom) place it */
const FIGURE_W = Math.round(FIGURE.w * FIGURE.scale), FIGURE_H = Math.round(FIGURE.h * FIGURE.scale);
const FIGURE_CENTRE = Math.round((16 - FIGURE.x) * FIGURE.scale);

/* ---------- textures ---------- */

const sheets = new Map<string, Promise<Image | null>>();
function sheet(file: string): Promise<Image | null> {
  let p = sheets.get(file);
  if (!p) {
    p = loadGameAsset(file.includes("/") ? file : `game/${file}`).then((raw) => (raw ? decodeRttex(raw) : null)).catch(() => null);
    p.then((img) => { if (!img) sheets.delete(file); }); // @note a sheet the CDN didn't give is asked for again next time
    sheets.set(file, p);
  }
  return p;
}

/** A 32 x 32 cell of `src` shrunk to 16 x 16 (premultiplied 2 x 2 average), optionally tinted. */
const cells = new Map<string, Image | null>();
function cell(src: Image, file: string, cx: number, cy: number, tint = 0): Image | null {
  const key = `${file}:${cx}:${cy}:${tint}`;
  const hit = cells.get(key);
  if (hit !== undefined) return hit;
  const x0 = cx * 32, y0 = cy * 32;
  if (x0 < 0 || y0 < 0 || x0 + 32 > src.width || y0 + 32 > src.height) {
    cells.set(key, null);
    return null;
  }
  const tr = tint ? (tint >>> 8) & 255 : 255, tg = tint ? (tint >>> 16) & 255 : 255, tb = tint ? (tint >>> 24) & 255 : 255;
  const out: Image = { width: TILE, height: TILE, data: Buffer.alloc(TILE * TILE * 4) };
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const s = ((y0 + y * 2 + dy) * src.width + (x0 + x * 2 + dx)) * 4;
          const al = src.data[s + 3];
          r += src.data[s] * al;
          g += src.data[s + 1] * al;
          b += src.data[s + 2] * al;
          a += al;
        }
      }
      const d = (y * TILE + x) * 4;
      if (a > 0) {
        out.data[d] = Math.round(((r / a) * tr) / 255);
        out.data[d + 1] = Math.round(((g / a) * tg) / 255);
        out.data[d + 2] = Math.round(((b / a) * tb) / 255);
        out.data[d + 3] = Math.round(a / 4);
      }
    }
  }
  if (cells.size > 20000) cells.clear();
  cells.set(key, out);
  return out;
}

/** `src` over `dst` at `left`,`top` (straight alpha). */
function blit(dst: Image, src: Image, left: number, top: number) {
  for (let y = 0; y < src.height; y++) {
    const ty = top + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = left + x;
      if (tx < 0 || tx >= dst.width) continue;
      const s = (y * src.width + x) * 4;
      const a = src.data[s + 3];
      if (a === 0) continue;
      const d = (ty * dst.width + tx) * 4;
      if (a === 255) {
        src.data.copy(dst.data, d, s, s + 4);
        continue;
      }
      const da = dst.data[d + 3] / 255, sa = a / 255;
      const oa = sa + da * (1 - sa);
      for (let c = 0; c < 3; c++) dst.data[d + c] = Math.round((src.data[s + c] * sa + dst.data[d + c] * da * (1 - sa)) / oa);
      dst.data[d + 3] = Math.round(oa * 255);
    }
  }
}

/* ---------- which cell: the neighbour rules ---------- */

const N = 1, E = 2, S = 4, W = 8; // @note side bits
const NE = 1, SE = 2, SW = 4, NW = 8; // @note inner corner bits

/** Smart edge (spread 2): open sides -> {inner corners that matter -> cell}. */
const SMART: Record<number, Record<number, number>> = {
  0: { 0: 0, [NW]: 13, [NE]: 14, [SW]: 15, [SE]: 16, [NE | NW]: 17, [SE | SW]: 18, [SW | NW]: 19, [NE | SE]: 20, [SE | NW]: 21, [NE | SW]: 22,
       [NE | SE | SW]: 23, [SE | SW | NW]: 24, [NE | SE | NW]: 25, [NE | SW | NW]: 26, [NE | SE | SW | NW]: 27 },
  [N]: { 0: 1, [SW]: 37, [SE]: 38, [SE | SW]: 39 },
  [S]: { 0: 2, [NW]: 40, [NE]: 41, [NE | NW]: 42 },
  [W]: { 0: 3, [NE]: 31, [SE]: 32, [NE | SE]: 33 },
  [E]: { 0: 4, [NW]: 34, [SW]: 35, [NW | SW]: 36 },
  [N | W]: { 0: 5, [SE]: 45 },
  [N | E]: { 0: 6, [SW]: 46 },
  [S | W]: { 0: 7, [NE]: 43 },
  [E | S]: { 0: 8, [NW]: 44 },
  [E | W]: { 0: 9 },
  [N | E | W]: { 0: 10 },
  [E | S | W]: { 0: 11 },
  [N | E | S | W]: { 0: 12 },
  [N | S]: { 0: 28 },
  [N | S | W]: { 0: 29 },
  [N | E | S]: { 0: 30 },
};

/** Four ways (spread 5): joined sides -> cell. */
const FOUR: Record<number, number> = {
  [N | E | S | W]: 0, [E | S | W]: 1, [N | E | W]: 2, [N | E | S]: 3, [N | S | W]: 4, [E | S]: 5, [S | W]: 6, [N | E]: 7,
  [N | W]: 8, [N | S]: 9, [S]: 10, [N]: 11, 0: 12, [E | W]: 13, [E]: 14, [W]: 15,
};

type Layer = Uint16Array;

/** The cell (column, row offset from the item's texture cell) for the tile at x,y of `layer`. */
function pick(art: ItemArt, layer: Layer, fg: Layer, items: Map<number, ItemArt>, w: number, hgt: number, x: number, y: number): [number, number] {
  const id = layer[y * w + x];
  const same = (tx: number, ty: number) => tx < 0 || ty < 0 || tx >= w || ty >= hgt || layer[ty * w + tx] === id;
  const solid = (tx: number, ty: number) => {
    if (tx < 0 || ty < 0 || tx >= w || ty >= hgt) return true;
    const other = fg[ty * w + tx];
    return other !== 0 && items.get(other)?.collision === 1;
  };
  switch (art.spread) {
    case 2: {
      const n = same(x, y - 1), e = same(x + 1, y), s = same(x, y + 1), wst = same(x - 1, y);
      const open = (n ? 0 : N) | (e ? 0 : E) | (s ? 0 : S) | (wst ? 0 : W);
      let corners = 0;
      if (n && e && !same(x + 1, y - 1)) corners |= NE;
      if (s && e && !same(x + 1, y + 1)) corners |= SE;
      if (s && wst && !same(x - 1, y + 1)) corners |= SW;
      if (n && wst && !same(x - 1, y - 1)) corners |= NW;
      const i = SMART[open][corners] ?? SMART[open][0];
      return [i % 8, Math.floor(i / 8)];
    }
    case 5: {
      const joined = (same(x, y - 1) ? N : 0) | (same(x + 1, y) ? E : 0) | (same(x, y + 1) ? S : 0) | (same(x - 1, y) ? W : 0);
      const i = FOUR[joined];
      return [i % 8, Math.floor(i / 8)];
    }
    case 3:
    case 8: {
      const l = x > 0 && layer[y * w + x - 1] === id, r = x < w - 1 && layer[y * w + x + 1] === id;
      return [l && r ? 1 : r ? 0 : l ? 2 : 3, 0];
    }
    case 7: {
      const up = y > 0 && layer[(y - 1) * w + x] === id, down = y < hgt - 1 && layer[(y + 1) * w + x] === id;
      return [up && down ? 1 : up ? 0 : down ? 2 : 3, 0];
    }
    case 4:
    case 9:
      return [solid(x, y + 1) ? 3 : solid(x - 1, y) ? 0 : solid(x + 1, y) ? 2 : solid(x, y - 1) ? 1 : 3, 0];
    case 6:
      return [((x * 73856093) ^ (y * 19349663)) >>> 0 & 3, 0];
    default:
      return [0, 0];
  }
}

/* ---------- the sky ---------- */

/** `src` region scaled into `dst` (bilinear), each texel's colour replaced by `tint` scaled by its brightness against `mean`. */
function stretch(dst: Image, src: Image, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, tint?: [number, number, number], mean = 1) {
  const layer: Image = { width: dw, height: dh, data: Buffer.alloc(dw * dh * 4) };
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1.001, Math.max(0, ((y + 0.5) * sh) / dh - 0.5));
    const y0 = Math.floor(fy), wy = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1.001, Math.max(0, ((x + 0.5) * sw) / dw - 0.5));
      const x0 = Math.floor(fx), wx = fx - x0;
      const at = (ax: number, ay: number) => ((sy + ay) * src.width + (sx + ax)) * 4;
      const p = [at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)];
      const k = [(1 - wx) * (1 - wy), wx * (1 - wy), (1 - wx) * wy, wx * wy];
      let a = 0, r = 0, g = 0, b = 0;
      for (let i = 0; i < 4; i++) {
        const al = src.data[p[i] + 3] * k[i];
        a += al;
        r += src.data[p[i]] * al;
        g += src.data[p[i] + 1] * al;
        b += src.data[p[i] + 2] * al;
      }
      const d = (y * dw + x) * 4;
      if (a <= 0) continue;
      r /= a; g /= a; b /= a;
      if (tint) {
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / mean;
        r = tint[0] * lum; g = tint[1] * lum; b = tint[2] * lum;
      }
      layer.data[d] = Math.min(255, Math.round(r));
      layer.data[d + 1] = Math.min(255, Math.round(g));
      layer.data[d + 2] = Math.min(255, Math.round(b));
      layer.data[d + 3] = Math.min(255, Math.round(a));
    }
  }
  blit(dst, layer, dx, dy);
}

function meanLuma(img: Image): number {
  let sum = 0, n = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] < 128) continue;
    sum += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    n++;
  }
  return n ? sum / n : 1;
}

/**
 * The default sky (weather 0/23): flat blue, the sun, clouds and three
 * rows of green hills - the game tints its hills1-3 sheets green; the
 * colours were measured on Growtopia's own render of START.
 */
const skies = new Map<string, Promise<{ img: Image; complete: boolean }>>();
function sky(width: number, height: number): Promise<{ img: Image; complete: boolean }> {
  const key = `${width}x${height}`;
  let p = skies.get(key);
  if (!p) {
    p = (async () => {
      const img: Image = { width, height, data: Buffer.alloc(width * height * 4) };
      for (let i = 0; i < img.data.length; i += 4) {
        img.data[i] = 36; img.data[i + 1] = 130; img.data[i + 2] = 242; img.data[i + 3] = 255;
      }
      const [sun, cloud, h1, h2, h3] = await Promise.all(["sun.rttex", "cloud.rttex", "hills1.rttex", "hills2.rttex", "hills3.rttex"].map(sheet));
      const sx = width / 1600;
      /* The halo is the sheet's own half-transparent yellow: over this blue it is the same grey-green as in Growtopia's render of START */
      if (sun) stretch(img, sun, 0, 0, 160, 160, Math.round(1180 * sx), Math.round(70 * sx), Math.round(240 * sx), Math.round(240 * sx));
      if (cloud) {
        for (const [cx, cy, s] of [[120, 300, 1], [600, 150, 1.2], [1380, 330, 0.9], [960, 60, 0.8], [330, 70, 0.7]] as const)
          stretch(img, cloud, 0, 0, 200, 112, Math.round(cx * sx), Math.round(cy * sx), Math.round(200 * s * sx), Math.round(112 * s * sx));
      }
      if (h3) stretch(img, h3, 0, 0, h3.width, h3.height, 0, height - Math.round(width / 2), width, Math.round(width / 2), [0, 168, 37], meanLuma(h3));
      if (h2) stretch(img, h2, 0, 0, h2.width, h2.height, 0, height - Math.round(width / 2.6), width, Math.round(width / 2.6), [0, 150, 34], meanLuma(h2));
      if (h1) stretch(img, h1, 0, 0, h1.width, h1.height, 0, height - Math.round(width / 5), width, Math.round(width / 5), [0, 90, 30], meanLuma(h1));
      return { img, complete: Boolean(sun && cloud && h1 && h2 && h3) };
    })();
    skies.set(key, p);
    p.then((r) => { if (!r.complete) skies.delete(key); }, () => skies.delete(key)); // @note a sky missing a sheet is drawn again next time
  }
  return p;
}

/* ---------- the world ---------- */

function layers(snapshot: WorldSnapshot): { fg: Layer; bg: Layer } | null {
  const count = snapshot.width * snapshot.height;
  if (!/^[0-9a-f]*$/.test(snapshot.tiles) || snapshot.tiles.length < count * 8) return null;
  const bytes = Buffer.from(snapshot.tiles.slice(0, count * 8), "hex");
  const fg = new Uint16Array(count), bg = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    fg[i] = bytes.readUInt16LE(i * 4);
    bg[i] = bytes.readUInt16LE(i * 4 + 2);
  }
  return { fg, bg };
}

const SEED = 0x13;

/** The world's blocks over the sky; `complete` is false when a texture couldn't be loaded. */
async function drawWorld(snapshot: WorldSnapshot): Promise<{ img: Image; complete: boolean } | null> {
  const { width: w, height: hgt } = snapshot;
  if (w < 1 || hgt < 1 || w > 300 || hgt > 200) return null;
  const tiles = layers(snapshot);
  if (!tiles) return null;
  const items = await itemArt();
  const backdrop = await sky(w * TILE, hgt * TILE);
  const canvas: Image = { ...backdrop.img, data: Buffer.from(backdrop.img.data) };

  /* Every sheet the world needs, loaded once */
  const files = new Set<string>();
  for (const layer of [tiles.bg, tiles.fg])
    for (const id of layer) {
      const art = id ? items.get(id) : undefined;
      if (art) files.add(art.type === SEED ? "tiles_page1.rttex" : art.texture);
    }
  const loaded = new Map<string, Image | null>();
  await Promise.all([...files].map(async (f) => loaded.set(f, await sheet(f))));

  for (const layer of [tiles.bg, tiles.fg]) {
    for (let y = 0; y < hgt; y++) {
      for (let x = 0; x < w; x++) {
        const id = layer[y * w + x];
        if (!id) continue;
        const art = items.get(id);
        if (!art) continue;
        if (art.type === SEED) {
          /* A tree: its trunk and leaves (tiles_page1 rows 19 and 18), in the seed's two colours */
          const page = loaded.get("tiles_page1.rttex");
          if (!page) continue;
          const trunk = cell(page, "tiles_page1.rttex", art.treeBase & 7, 19, art.seedColor);
          const leaves = cell(page, "tiles_page1.rttex", art.treeLeaves & 7, 18, art.seedOverlayColor);
          if (trunk) blit(canvas, trunk, x * TILE, y * TILE);
          if (leaves) blit(canvas, leaves, x * TILE, y * TILE);
          continue;
        }
        const src = loaded.get(art.texture);
        if (!src) continue;
        const [dx, dy] = pick(art, layer, tiles.fg, items, w, hgt, x, y);
        const c = cell(src, art.texture, art.x + dx, art.y + dy);
        if (c) blit(canvas, c, x * TILE, y * TILE);
      }
    }
  }
  return { img: canvas, complete: backdrop.complete && [...loaded.values()].every(Boolean) };
}

/* ---------- the band and the finished picture ---------- */

/** A flag before a name (interface/flags/<code>.rttex: 16 x 11 in a 16 x 16 sheet), 1.25x as in Growtopia's band; "" when there is none. */
const flagUrls = new Map<string, string>();
async function flagUrl(code: string): Promise<string> {
  const hit = flagUrls.get(code);
  if (hit !== undefined) return hit;
  const raw = await loadGameAsset(`interface/flags/${code}.rttex`).catch(() => null);
  const sheet = raw ? decodeRttex(raw) : null;
  if (!sheet) return ""; // @note not kept: asked again next time (the picture itself is kept, so an unknown code costs little)
  const flag: Image = { width: 16, height: 11, data: Buffer.alloc(16 * 11 * 4) };
  for (let y = 0; y < 11 && y < sheet.height; y++) sheet.data.copy(flag.data, y * 64, y * sheet.width * 4, y * sheet.width * 4 + Math.min(16, sheet.width) * 4);
  const url = `data:image/png;base64,${encodePng(scaleNearest(flag, 1.25)).toString("base64")}`;
  if (flagUrls.size > 300) flagUrls.clear();
  flagUrls.set(code, url);
  return url;
}

/**
 * The finished picture (PNG) of a snapshot; null when the snapshot is
 * unusable. `complete` is false when a texture, a head or the logo couldn't
 * be loaded (the CDN was unreachable): such a picture must not be kept.
 */
export async function renderSnapshot(snapshot: WorldSnapshot): Promise<{ png: Buffer; complete: boolean } | null> {
  const drawn = await drawWorld(snapshot);
  if (!drawn) return null;
  const world = drawn.img;
  const width = world.width, height = world.height;
  const worldUrl = `data:image/png;base64,${encodePng(world).toString("base64")}`;

  let logoUrl = "";
  try {
    logoUrl = `data:image/png;base64,${(await readFile(join(process.cwd(), "public", "brand", "logo-640.png"))).toString("base64")}`;
  } catch {
    // @note the band still shows the names
  }
  const people = await Promise.all(
    snapshot.people.map(async (p) => {
      const [figure, flag] = await Promise.all([avatarBodyPng(p.name).catch(() => null), p.flag ? flagUrl(p.flag) : Promise.resolve("")]);
      return { ...p, figure: figure ? `data:image/png;base64,${figure.toString("base64")}` : "", flagSrc: flag };
    }),
  );
  const room = width - 360;
  const step = Math.max(64, Math.min(120, Math.floor(room / Math.max(1, people.length))));
  const shown = people.slice(0, Math.max(1, Math.floor(room / step)));
  const shadow = "0 2px 0 #000, 0 -1px 0 #000, 1px 0 0 #000, -1px 0 0 #000";

  const band = h(
    "div",
    { style: { position: "absolute", left: 0, top: height - BAND, width, height: BAND, display: "flex", alignItems: "flex-start", background: "rgba(24,20,26,0.9)" } },
    /*
      Each person as in Growtopia's band (measured on its world pictures): the
      flag and the name on top (the owner's in green), the whole avatar below,
      centred under them with the feet 9 px above the bottom - its hat room
      reaches up behind the name, wings and long blades past the column.
    */
    ...shown.map((p, i) =>
      h(
        "div",
        { key: i, style: { width: step, height: BAND, display: "flex", position: "relative" } },
        p.figure ? h("img", { src: p.figure, width: FIGURE_W, height: FIGURE_H, style: { position: "absolute", left: Math.round(step / 2) - FIGURE_CENTRE, top: BAND - 9 - FIGURE_H } }) : null,
        h(
          "div",
          { style: { position: "absolute", left: 0, top: 7, width: step, display: "flex", justifyContent: "center", alignItems: "center" } },
          p.flagSrc ? h("img", { src: p.flagSrc, width: 20, height: 14, style: { marginRight: 4 } }) : null,
          h("div", { style: { fontSize: 14, color: p.owner ? "#7dff68" : "#ffffff", textShadow: shadow, maxWidth: step - 30, overflow: "hidden", whiteSpace: "nowrap" } }, p.name),
        ),
      ),
    ),
    h(
      "div",
      { style: { position: "absolute", right: 14, top: 4, display: "flex", flexDirection: "column", alignItems: "flex-end" } },
      h(
        "div",
        { style: { display: "flex", fontSize: 25, color: "#ffffff", textShadow: shadow } },
        h("span", { style: { color: "#ff7ae0", marginRight: 8 } }, "Visit"),
        h("span", {}, `"${snapshot.world}" in`),
      ),
      logoUrl ? h("img", { src: logoUrl, width: 140, height: 60 }) : null,
    ),
  );
  const root = h(
    "div",
    { style: { width, height, display: "flex", position: "relative" } },
    h("img", { src: worldUrl, width, height, style: { position: "absolute", left: 0, top: 0 } }),
    band,
  );
  const res = new ImageResponse(root, { width, height });
  return { png: Buffer.from(await res.arrayBuffer()), complete: drawn.complete && Boolean(logoUrl) && people.every((p) => p.figure) };
}

const CACHE = join(process.cwd(), ".cache", "worlds");
const memory = new Map<string, Buffer>();
const pending = new Map<string, Promise<{ png: Buffer; complete: boolean } | null>>();

/** Pictures kept on disk; past this the least recently drawn go (they are drawn again when asked for). */
const DISK_PICTURES = 400;

/*
 * One picture is drawn at a time. Drawing holds a few full-size images and a
 * second or so of CPU; the address is public, so a burst of requests for many
 * different worlds (with an empty cache, say) must queue instead of drawing
 * them all at once and running the site out of memory.
 */
let drawing: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = drawing.then(work, work);
  drawing = run.catch(() => undefined);
  return run;
}

async function pruneDisk(world: string, keep: string) {
  const files = (await readdir(CACHE).catch(() => [] as string[])).filter((f) => f.endsWith(".png"));
  /* Only the latest picture of a world is kept (names are letters and digits: "<WORLD>-" is unique) */
  const stale = files.filter((f) => f.startsWith(`${world}-`) && f !== keep);
  const rest = files.filter((f) => !stale.includes(f));
  if (rest.length > DISK_PICTURES) {
    const aged = await Promise.all(rest.map(async (f) => ({ f, at: (await stat(join(CACHE, f)).catch(() => null))?.mtimeMs ?? 0 })));
    aged.sort((a, b) => a.at - b.at);
    stale.push(...aged.slice(0, rest.length - DISK_PICTURES).map((e) => e.f).filter((f) => f !== keep));
  }
  await Promise.all(stale.map((f) => rm(join(CACHE, f), { force: true }).catch(() => undefined)));
}

/**
 * The world's picture (PNG) as of its last /renderworld, or null when it was
 * never rendered. Drawn once per render and kept (memory, then disk); a
 * picture drawn without all its textures is served but not kept
 * (`complete: false`), so the next request draws it again.
 */
export async function worldPicture(world: string): Promise<{ png: Buffer; renderedAt: number; complete: boolean } | null> {
  const renderedAt = await worldRenderedAt(world);
  if (renderedAt === null) return null;
  const key = `${world}-${renderedAt}`;
  const hit = memory.get(key);
  if (hit) return { png: hit, renderedAt, complete: true };

  let job = pending.get(key);
  if (!job) {
    job = (async () => {
      const file = join(CACHE, `${key}.png`);
      const disk = await readFile(file).catch(() => null);
      if (disk?.length) return { png: disk, complete: true };
      const snapshot = await worldSnapshot(world);
      if (!snapshot || snapshot.renderedAt !== renderedAt) return null;
      const drawn = await oneAtATime(() => renderSnapshot(snapshot));
      if (drawn?.complete) {
        await mkdir(CACHE, { recursive: true }).then(() => writeFile(file, drawn.png)).catch(() => undefined);
        await pruneDisk(world, `${key}.png`);
      }
      return drawn;
    })().finally(() => pending.delete(key));
    pending.set(key, job);
  }
  const drawn = await job;
  if (!drawn) return null;
  if (drawn.complete) {
    if (memory.size >= 12) memory.delete(memory.keys().next().value as string);
    memory.set(key, drawn.png);
  }
  return { ...drawn, renderedAt };
}
