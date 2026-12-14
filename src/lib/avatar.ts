import "server-only";
import { deflateSync, inflateSync } from "node:zlib";
import { loadGameAsset } from "@/lib/game-assets";

/**
 * THE IN-GAME PROFILE PICTURE (the head at the top left) - the same image on the site.
 *
 * The game draws the character in layers from its own textures (`player_*`,
 * `particles*`); here the same files are stacked in the same order, in the
 * same window around the head (see `renderAvatar`). Items with a game
 * renderer (GameData/ItemRenderers/*.xml, e.g. the Phoenix Mantle: a 64x64
 * flame behind and a collar in front) are drawn from the renderer's sprites,
 * not from their texture cell (that cell is only the inventory icon).
 *
 * The client draws texture alpha doubled: the flame and wing sheets are
 * stored at alpha 128 and show fully opaque in the game. The skin's own alpha
 * is not doubled. Placements were measured against an in-game screenshot.
 * No external imaging library is used: RTTEX is decoded, composited on RGBA
 * and written out as PNG.
 */

export type Image = { width: number; height: number; data: Buffer }; // RGBA

/** RTTEX (may be wrapped in RTPACK) -> RGBA, top row first. */
export function decodeRttex(file: Buffer): Image | null {
  let img = file;
  if (img.subarray(0, 6).toString() === "RTPACK") img = inflateSync(img.subarray(32));
  if (img.subarray(0, 6).toString() !== "RTTXTR") return null;
  const height = img.readInt32LE(8);
  const width = img.readInt32LE(12);
  const alpha = img.readUInt8(28) !== 0;
  const channels = alpha ? 4 : 3;
  const px = img.subarray(124, 124 + width * height * channels);
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * channels; // @note textures are stored bottom to top
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * channels;
      const d = (y * width + x) * 4;
      data[d] = px[s];
      data[d + 1] = px[s + 1];
      data[d + 2] = px[s + 2];
      data[d + 3] = alpha ? px[s + 3] : 255;
    }
  }
  return { width, height, data };
}

const textures = new Map<string, Image | null>();
async function texture(file: string): Promise<Image | null> {
  if (textures.has(file)) return textures.get(file) ?? null;
  const raw = await loadGameAsset(file);
  const img = raw ? decodeRttex(raw) : null;
  if (img) textures.set(file, img);
  return img;
}

/**
 * Draw a `w` x `h` frame of `src` (frame `cellX`,`cellY` in units of the frame
 * size) at `left`,`top` on the canvas: straight alpha, "over". `tint` is
 * multiplied with RGB; the texture's alpha is doubled, as the client draws it,
 * then multiplied by `opacity`. `rows` limits the frame rows drawn.
 */
function drawCell(
  canvas: Image,
  src: Image,
  cellX: number,
  cellY: number,
  left: number,
  top: number,
  tint?: [number, number, number],
  opacity = 1,
  { w = 32, h = 32, flip = false, rows }: { w?: number; h?: number; flip?: boolean; rows?: [number, number] } = {},
) {
  const [y0, y1] = rows ?? [0, h];
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < w; x++) {
      const sx = cellX * w + (flip ? w - 1 - x : x), sy = cellY * h + y;
      const dx = left + x, dy = top + y;
      if (sx >= src.width || sy >= src.height || dx < 0 || dy < 0 || dx >= canvas.width || dy >= canvas.height) continue;
      const s = (sy * src.width + sx) * 4;
      const a = Math.min(1, (src.data[s + 3] * 2) / 255) * opacity; // @note doubled, as the client draws it
      if (a <= 0) continue;
      let r = src.data[s], g = src.data[s + 1], b = src.data[s + 2];
      if (tint) {
        r = Math.min(255, (r * tint[0]) / 255);
        g = Math.min(255, (g * tint[1]) / 255);
        b = Math.min(255, (b * tint[2]) / 255);
      }
      const d = (dy * canvas.width + dx) * 4;
      const da = canvas.data[d + 3] / 255;
      const oa = a + da * (1 - a);
      const mix = (sc: number, dc: number) => Math.round((sc * a + dc * da * (1 - a)) / oa);
      canvas.data[d] = mix(r, canvas.data[d]);
      canvas.data[d + 1] = mix(g, canvas.data[d + 1]);
      canvas.data[d + 2] = mix(b, canvas.data[d + 2]);
      canvas.data[d + 3] = Math.round(oa * 255);
    }
  }
}

/* ---------------------------- PNG writer ---------------------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function scanlines(img: Image): Buffer {
  const raw = Buffer.alloc((img.width * 4 + 1) * img.height);
  for (let y = 0; y < img.height; y++) {
    raw[y * (img.width * 4 + 1)] = 0;
    img.data.copy(raw, y * (img.width * 4 + 1) + 1, y * img.width * 4, (y + 1) * img.width * 4);
  }
  return raw;
}

function pngHeader(img: Image): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(img.width, 0);
  header.writeUInt32BE(img.height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return header;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function encodePng(img: Image): Buffer {
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", pngHeader(img)),
    chunk("IDAT", deflateSync(scanlines(img))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Animated PNG (APNG): every frame whole, shown `delayMs` each, looping forever. Browsers play it in a plain <img>; others show the first frame. */
function encodeApng(frames: Image[], delayMs: number): Buffer {
  const actl = Buffer.alloc(8);
  actl.writeUInt32BE(frames.length, 0);
  actl.writeUInt32BE(0, 4); // @note 0 = loop forever
  const out = [PNG_SIGNATURE, chunk("IHDR", pngHeader(frames[0])), chunk("acTL", actl)];
  let seq = 0;
  frames.forEach((img, i) => {
    const fctl = Buffer.alloc(26);
    fctl.writeUInt32BE(seq++, 0);
    fctl.writeUInt32BE(img.width, 4);
    fctl.writeUInt32BE(img.height, 8);
    fctl.writeUInt32BE(0, 12);
    fctl.writeUInt32BE(0, 16);
    fctl.writeUInt16BE(Math.max(1, Math.round(delayMs)), 20);
    fctl.writeUInt16BE(1000, 22);
    fctl[24] = 0; // @note dispose: none (every frame is whole)
    fctl[25] = 0; // @note blend: replace
    out.push(chunk("fcTL", fctl));
    const data = deflateSync(scanlines(img));
    if (i === 0) out.push(chunk("IDAT", data));
    else {
      const fdat = Buffer.alloc(4 + data.length);
      fdat.writeUInt32BE(seq++, 0);
      data.copy(fdat, 4);
      out.push(chunk("fdAT", fdat));
    }
  });
  out.push(chunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(out);
}

/** Scale up with nearest neighbour (so pixel art stays sharp). */
function scale(img: Image, factor: number): Image {
  const out: Image = { width: img.width * factor, height: img.height * factor, data: Buffer.alloc(img.width * factor * img.height * factor * 4) };
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const s = (Math.floor(y / factor) * img.width + Math.floor(x / factor)) * 4;
      img.data.copy(out.data, (y * out.width + x) * 4, s, s + 4);
    }
  }
  return out;
}

/** Scale by any factor with nearest neighbour (uneven pixels, as the game draws its 1.5x avatars). */
export function scaleNearest(img: Image, factor: number): Image {
  const width = Math.max(1, Math.round(img.width * factor)), height = Math.max(1, Math.round(img.height * factor));
  const out: Image = { width, height, data: Buffer.alloc(width * height * 4) };
  for (let y = 0; y < height; y++) {
    const sy = Math.min(img.height - 1, Math.floor(y / factor));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x / factor));
      img.data.copy(out.data, (y * width + x) * 4, (sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4);
    }
  }
  return out;
}

/** Crops to the bounds of the filled pixels and puts the result in the centre of a square canvas (small item sprites). */
function centered(img: Image, padding = 2): Image {
  let minX = img.width, minY = img.height, maxX = -1, maxY = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.data[(y * img.width + x) * 4 + 3] > 0) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
  if (maxX < 0) return img;
  const w = maxX - minX + 1, h = maxY - minY + 1;
  const size = Math.max(w, h) + padding * 2;
  const out: Image = { width: size, height: size, data: Buffer.alloc(size * size * 4) };
  const ox = Math.floor((size - w) / 2), oy = Math.floor((size - h) / 2);
  for (let y = 0; y < h; y++)
    img.data.copy(out.data, ((oy + y) * size + ox) * 4, ((minY + y) * img.width + minX) * 4, ((minY + y) * img.width + minX + w) * 4);
  return out;
}

/* ------------------------------ avatar ------------------------------ */

export type AvatarLayer = { textureFile: string; textureX: number; textureY: number };

/** One sprite of an item's game renderer (src/lib/data/item-renderers.json, scripts/gen-item-renderers.py). */
export type RenderPart = {
  layer: "back" | "chestBack" | "backHair" | "backHat" | "shirt" | "chest" | "face" | "hair" | "hat";
  file: string;
  w: number;
  h: number;
  fx: number;
  fy: number;
  /** "DOWN_CENTER", "CENTER", "UPPER_CENTER"... or "" (the player tile's top left) */
  align: string;
  ox: number;
  oy: number;
  flip: boolean;
  /** A looping animation that plays by itself: its frames (in units of the sprite size) and one loop's length */
  anim?: { frames: [number, number][]; ms: number };
};

/** A worn item: its texture cell, or - for an item with a game renderer - the renderer's sprites (its own cell is then only the icon). */
export type Worn = { cell?: AvatarLayer | null; parts?: RenderPart[] };

export type AvatarLook = {
  /** The game's `skin_color` value (BBGGRRAA). */
  skinColor: number;
  hat?: Worn | null;
  shirt?: Worn | null;
  face?: Worn | null;
  back?: Worn | null;
  hair?: Worn | null;
  chest?: Worn | null;
  /** Below the collar: only the full figure (renderAvatarBody) draws them */
  pants?: Worn | null;
  feet?: Worn | null;
  hand?: Worn | null;
};

/** The default skin colour in the game. */
export const DEFAULT_SKIN = 2527912447;

function skinRgb(value: number): [number, number, number] {
  const v = value >>> 0;
  return [(v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
}

/*
  THE PORTRAIT WINDOW, in the player tile's pixels (the head's cell is the
  tile, 0..31): the game's top-left portrait shows 33 x 33 of them, from one
  pixel left of the tile's centre column to 13 above the head and down to the
  collar. Measured on an in-game screenshot (drawn there at 1.5x): the eyes,
  the crown's jewels and the Phoenix Mantle's collar land on the same pixels.
*/
const WIN_X = 0, WIN_Y = -13, WIN = 33;
/* Where a plain (renderer-less) item's cell goes in the tile: hats 16 up, hair 13 up and one left, the rest on the tile */
const CELL_AT = { back: [0, 0], shirt: [0, 0], chest: [0, 0], face: [0, 0], hair: [-1, -13], hat: [0, -16] } as const;
/* The renderer's alignments, against the tile: its centre column is x=17 */
function aligned(p: RenderPart): [number, number] {
  const cx = 17 - p.w / 2;
  const [x, y] =
    p.align === "DOWN_CENTER" ? [cx, 32 - p.h]
    : p.align === "CENTER" ? [cx, 16 - p.h / 2]
    : p.align === "UPPER_CENTER" ? [cx, 0]
    : p.align === "LEFT_CENTER" ? [0, 16 - p.h / 2]
    : p.align === "RIGHT_CENTER" ? [32 - p.w, 16 - p.h / 2]
    : p.align === "DOWN_LEFT" ? [0, 32 - p.h]
    : p.align === "DOWN_RIGHT" ? [32 - p.w, 32 - p.h]
    : [0, 0];
  return [Math.round(x + p.ox), Math.round(y + p.oy)];
}

const rendered = new Map<string, Buffer>();

/**
 * Head portrait as the game's top-left box draws it: 33 x 33 pixels enlarged
 * 4x (132 x 132), transparent PNG (animated when a worn item animates by
 * itself); the page puts it on the game's blue.
 *
 * Back to front, like the game: the back item, the chest's and the hair's
 * and hat's back sprites, the head (tinted with the skin colour and as
 * see-through as the skin's alpha - a phoenix mantle's flames show through a
 * 0xA0 skin in the game too), the eyes, the eyelids and the mouth (eyes sheet
 * 0,4: lids in the skin colour, the mouth in grey, both at the skin's alpha),
 * the shirt, the chest item, the face item, the hair and the hat.
 */
export async function renderAvatar(look: AvatarLook): Promise<Buffer> {
  const key = JSON.stringify(look);
  const hit = rendered.get(key);
  if (hit) return hit;

  /*
    Animated sprites (a mantle's flames loop in the game too): the picture is
    drawn at every step of the fastest animation over the longest loop and
    sent as an animated PNG; without one it is a single picture.
  */
  const anims = [look.back, look.chest, look.hair, look.hat, look.shirt, look.face]
    .flatMap((w) => w?.parts ?? [])
    .flatMap((p) => (p.anim ? [p.anim] : []));
  const step = anims.length ? Math.max(40, Math.min(...anims.map((a) => a.ms / a.frames.length))) : 0;
  const loop = anims.length ? Math.max(...anims.map((a) => a.ms)) : 0;
  const count = anims.length ? Math.min(48, Math.max(1, Math.round(loop / step))) : 1;

  const frames: Image[] = [];
  for (let i = 0; i < count; i++) frames.push(scale(await drawPortrait(look, i * step), 4));
  const png = count > 1 ? encodeApng(frames, step) : encodePng(frames[0]);
  if (rendered.size > 500) rendered.clear();
  rendered.set(key, png);
  return png;
}

/** One picture of the portrait at `t` milliseconds into the animations. */
function drawPortrait(look: AvatarLook, t: number): Promise<Image> {
  return drawAvatar(look, t, { x: WIN_X, y: WIN_Y, w: WIN, h: WIN }, false);
}

/*
  THE FULL FIGURE (the band under a /renderworld picture), facing right in the
  game's idle pose, in the player tile's pixels. Measured on the client's
  sheets and on Growtopia's own world pictures (the bare avatars under them):
  - the head cell holds the head (rows 0-15) and the body (16-27); the legs
    reach the feet through player_extraleg's single row, at (8, 28);
  - a foot is player_feet 0,0 or the shoe's cell, one foot to a cell, drawn
    twice: as it is and 12 px right (where the right leg starts). A feet item
    bigger than a shoe (a horse, a car) is a mount: drawn once;
  - the arms are player_arm's 6 x 10 frame, the back one at (5, 18) behind
    the body and the front one at (21, 18) over it. Shirt cells are 2 px wider
    than the body on each side: their sleeves cover the upper arms;
  - a hand item's cell is held at its (11.5, 7) - a pickaxe's grip, a
    briefcase's handle - in the front hand at (23.5, 25). A long item's
    64 x 32 cell (swords, spears, cannons: the art lies along rows 15-16, the
    grip just before the guard) is held at its (28, 16).
  The window reaches 24 px left and 48 px right of the tile for wings and
  long blades; Growtopia's band draws the figures about 1.6x.
*/
export const FIGURE = { x: -24, y: -16, w: 88, h: 48, scale: 1.6 } as const;
const BACK_ARM = [5, 18], FRONT_ARM = [21, 18], RIGHT_FOOT = 12, LEGS_AT = [8, 28], HAND_CELL_AT = [12, 18], LONG_HAND_CELL_AT = [-5, 9];

/** The bounds of a 32 x 32 cell's filled pixels (null when it is empty). */
function cellBounds(src: Image, cx: number, cy: number): { minX: number; maxX: number; minY: number; maxY: number } | null {
  let minX = 32, minY = 32, maxX = -1, maxY = -1;
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const sx = cx * 32 + x, sy = cy * 32 + y;
      if (sx >= src.width || sy >= src.height || src.data[(sy * src.width + sx) * 4 + 3] === 0) continue;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  return maxX < 0 ? null : { minX, maxX, minY, maxY };
}

/** The avatar inside `win` (player tile pixels), at `t` ms into its animations; `body` adds what is below the collar. */
async function drawAvatar(look: AvatarLook, t: number, win: { x: number; y: number; w: number; h: number }, body: boolean): Promise<Image> {
  const WIN_X = win.x, WIN_Y = win.y;
  const canvas: Image = { width: win.w, height: win.h, data: Buffer.alloc(win.w * win.h * 4) };
  const put = async (file: string, fx: number, fy: number, x: number, y: number, opts: { w?: number; h?: number; flip?: boolean } = {}) => {
    const tex = await texture(file);
    if (tex) drawCell(canvas, tex, fx, fy, x - WIN_X, y - WIN_Y, undefined, 1, opts);
  };
  const parts = async (worn: Worn | null | undefined, layer: RenderPart["layer"]) => {
    for (const p of worn?.parts ?? []) {
      if (p.layer !== layer) continue;
      const [x, y] = aligned(p);
      const [fx, fy] = p.anim ? p.anim.frames[Math.floor(((t % p.anim.ms) / p.anim.ms) * p.anim.frames.length) % p.anim.frames.length] : [p.fx, p.fy];
      await put(p.file, fx, fy, x, y, { w: p.w, h: p.h, flip: p.flip });
    }
  };
  /* The item itself: its renderer's sprites for this layer, or (no renderer) its cell */
  const item = async (worn: Worn | null | undefined, layer: keyof typeof CELL_AT) => {
    if (worn?.parts) return parts(worn, layer);
    if (worn?.cell?.textureFile) await put(worn.cell.textureFile, worn.cell.textureX, worn.cell.textureY, CELL_AT[layer][0], CELL_AT[layer][1]);
  };

  await item(look.back, "back");
  await parts(look.chest, "chestBack");
  await parts(look.hair, "backHair");
  await parts(look.hat, "backHat");

  const skinValue = look.skinColor || DEFAULT_SKIN;
  const skin = skinRgb(skinValue);
  /* The skin's low byte is its alpha, used as it is: 0xA0 lets what is behind the head show through */
  const skinAlpha = (skinValue & 255) / 255 || 1;

  const arm = body ? await texture("player_arm.rttex") : null;
  const shoe = body && look.feet?.cell?.textureFile ? look.feet.cell : null;
  const shoes = shoe ? await texture(shoe.textureFile) : null;
  const shoeBox = shoes && shoe ? cellBounds(shoes, shoe.textureX, shoe.textureY) : null;
  const mount = !!shoeBox && (shoeBox.minY < 26 || shoeBox.maxX - shoeBox.minX > 13);
  if (body) {
    if (arm) drawCell(canvas, arm, 0, 0, BACK_ARM[0] - WIN_X, BACK_ARM[1] - WIN_Y, skin, skinAlpha, { w: 6, h: 10 });
    if (!shoeBox) {
      const feet = await texture("player_feet.rttex");
      for (const dx of [0, RIGHT_FOOT]) if (feet) drawCell(canvas, feet, 0, 0, dx - WIN_X, -WIN_Y, skin, skinAlpha);
    }
    const legs = await texture("player_extraleg.rttex");
    if (legs) drawCell(canvas, legs, 0, 0, LEGS_AT[0] - WIN_X, LEGS_AT[1] - WIN_Y, skin, skinAlpha, { w: 16, h: 1 });
  }

  const head = await texture("player_head_skin1.rttex");
  if (head) drawCell(canvas, head, 0, 0, -WIN_X, -WIN_Y, skin, skinAlpha);
  const eyes = await texture("player_eyes.rttex");
  if (eyes) {
    drawCell(canvas, eyes, 0, 0, -WIN_X, -WIN_Y);
    drawCell(canvas, eyes, 0, 4, -WIN_X, -WIN_Y, skin, skinAlpha, { rows: [0, 9] }); // @note eyelids
    drawCell(canvas, eyes, 0, 4, -WIN_X, -WIN_Y, undefined, skinAlpha, { rows: [9, 32] }); // @note mouth
  }

  if (body) {
    if (look.pants?.cell?.textureFile) await put(look.pants.cell.textureFile, look.pants.cell.textureX, look.pants.cell.textureY, 0, 0);
    if (shoes && shoe) for (const dx of mount ? [0] : [0, RIGHT_FOOT]) drawCell(canvas, shoes, shoe.textureX, shoe.textureY, dx - WIN_X, -WIN_Y);
    if (arm) drawCell(canvas, arm, 0, 0, FRONT_ARM[0] - WIN_X, FRONT_ARM[1] - WIN_Y, skin, skinAlpha, { w: 6, h: 10 });
  }
  await item(look.shirt, "shirt");
  await item(look.chest, "chest");
  await item(look.face, "face");
  /* The hand item: a plain 32 x 32 cell or a long 64 x 32 one (other sheets are not hand sprites and stay out) */
  const held = body ? look.hand?.cell : null;
  if (held?.textureFile && /^player_handitem\d*\.rttex$/.test(held.textureFile)) await put(held.textureFile, held.textureX, held.textureY, HAND_CELL_AT[0], HAND_CELL_AT[1]);
  else if (held?.textureFile && /^player_longhanditem\d*\.rttex$/.test(held.textureFile))
    await put(held.textureFile, held.textureX, held.textureY, LONG_HAND_CELL_AT[0], LONG_HAND_CELL_AT[1], { w: 64, h: 32 });
  await item(look.hair, "hair");
  await item(look.hat, "hat");
  return canvas;
}

const figures = new Map<string, Buffer>();

/**
 * The whole avatar, head to feet, as Growtopia draws it under a world's
 * picture: the idle pose facing right, the FIGURE window (88 x 48 player-tile
 * pixels: room for hats, wings and long blades) enlarged 1.6x (141 x 77),
 * transparent PNG. A single picture: the animations stay on their first frame.
 */
export async function renderAvatarBody(look: AvatarLook): Promise<Buffer> {
  const key = JSON.stringify(look);
  const hit = figures.get(key);
  if (hit) return hit;
  /* Without the base sheets the figure would be a bare outline: fail, so the world's picture is drawn again later (and not kept) */
  const base = await Promise.all(["player_head_skin1.rttex", "player_eyes.rttex", "player_arm.rttex", "player_feet.rttex", "player_extraleg.rttex"].map(texture));
  if (base.some((b) => !b)) throw new Error("avatar textures unavailable");
  const png = encodePng(scaleNearest(await drawAvatar(look, 0, FIGURE, true), FIGURE.scale));
  if (figures.size > 500) figures.clear();
  figures.set(key, png);
  return png;
}

/* ---------------------------- item icon ----------------------------- */

const icons = new Map<string, Buffer>();

/**
 * The in-game picture of a single item (a 32x32 cell, enlarged `factor` times).
 * So that title icons (the Thanksgiving feather, the Award-Winning laurel branch...)
 * show on the site with the picture from the game.
 */
export async function renderItemIcon(layer: AvatarLayer, factor = 2, fit = false): Promise<Buffer | null> {
  const key = `${layer.textureFile}:${layer.textureX}:${layer.textureY}:${factor}:${fit}`;
  const hit = icons.get(key);
  if (hit) return hit;
  const tex = await texture(layer.textureFile);
  if (!tex) return null;
  const canvas: Image = { width: 32, height: 32, data: Buffer.alloc(32 * 32 * 4) };
  drawCell(canvas, tex, layer.textureX, layer.textureY, 0, 0);
  /* `fit`: a small sprite (a hand item sits in a corner of its cell) cropped and enlarged to fill about 32 x factor pixels */
  const art = fit ? centered(canvas, 1) : canvas;
  const times = fit ? Math.max(1, Math.floor((32 * factor) / art.width)) : factor;
  const png = encodePng(times > 1 ? scale(art, times) : art);
  if (icons.size > 200) icons.clear();
  icons.set(key, png);
  return png;
}

