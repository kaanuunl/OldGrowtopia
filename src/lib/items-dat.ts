import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * THE GAME'S ITEM TABLE (data/items.dat) - only what drawing a world needs.
 *
 * The field order follows the game server's own reader
 * (server/include/database/items.cpp); the file is the same one the server
 * sends to every client (v26). Read once and kept in memory.
 */
export type ItemArt = {
  /** e.g. "tiles_page1.rttex" */
  texture: string;
  /** texture cell (32 px units) */
  x: number;
  y: number;
  /** how the cell is picked from the neighbours (1 single, 2 smart edge, 3 horizontal, 5 four ways, 7 vertical...) */
  spread: number;
  /** 1 = solid (players stand on it) */
  collision: number;
  /** action type (0x13 = seed) */
  type: number;
  /** seeds: tree trunk and leaves sprites and their colours */
  treeBase: number;
  treeLeaves: number;
  seedColor: number;
  seedOverlayColor: number;
};

function parse(d: Buffer): Map<number, ItemArt> {
  const version = d.readUInt16LE(0);
  const count = d.readUInt32LE(2);
  let pos = 6;
  const u8 = () => d[pos++];
  const u32 = () => { const v = d.readUInt32LE(pos); pos += 4; return v; };
  const str = () => { const n = d.readInt16LE(pos); pos += 2; const s = d.toString("latin1", pos, pos + n); pos += n; return s; };
  const skipStr = () => { const n = d.readInt16LE(pos); pos += 2 + n; };

  const items = new Map<number, ItemArt>();
  for (let i = 0; i < count; i++) {
    const id = u32();
    pos += 2; // editable flags, category
    const type = u8();
    pos += 1; // hit sound
    skipStr(); // name (XOR-encoded; not needed here)
    const texture = str();
    pos += 4 + 1 + 4; // texture hash, item kind, val1
    const x = u8(), y = u8(), spread = u8();
    pos += 1; // stripey wallpaper
    const collision = u8();
    pos += 1 + 4 + 1 + 2 + 1; // break hits, drop chance, clothing type, rarity, max amount
    skipStr(); pos += 4 + 4; // extra file, its hash, audio volume
    for (let k = 0; k < 4; k++) skipStr(); // pet name, prefix, suffix, ability
    pos += 2; // seed base, seed overlay
    const treeBase = u8(), treeLeaves = u8();
    const seedColor = u32(), seedOverlayColor = u32();
    pos += 4 + 4 + 2 + 2; // ingredient, grow time, val2, is rayman
    skipStr(); skipStr(); skipStr(); // extra options, texture 2, extra options 2
    pos += 80;
    if (version >= 11) skipStr();
    if (version >= 12) pos += 4 + 9;
    if (version >= 13) pos += 4;
    if (version >= 14) pos += 4;
    if (version >= 15) { pos += 25; skipStr(); }
    if (version >= 16) skipStr();
    if (version >= 17) pos += 4;
    if (version >= 18) pos += 4;
    if (version >= 19) pos += 9;
    if (version >= 21) pos += 2;
    if (version >= 22) skipStr();
    if (version >= 23) pos += 4;
    if (version >= 24) pos += 1;
    if (version >= 25) { const n = d.readInt16LE(pos); pos += 2; if (n > 6) pos += n; pos += 4; }
    if (version === 26) pos += 1;
    items.set(id, { texture, x, y, spread, collision, type, treeBase, treeLeaves, seedColor, seedOverlayColor });
  }
  return items;
}

declare global {
  // eslint-disable-next-line no-var
  var __itemArt: Promise<Map<number, ItemArt>> | undefined;
}

/** id -> how the item is drawn. */
export function itemArt(): Promise<Map<number, ItemArt>> {
  if (!globalThis.__itemArt) {
    globalThis.__itemArt = readFile(join(process.cwd(), "data", "items.dat")).then(parse);
    globalThis.__itemArt.catch(() => { globalThis.__itemArt = undefined; }); // @note a failed read is retried next time
  }
  return globalThis.__itemArt;
}
