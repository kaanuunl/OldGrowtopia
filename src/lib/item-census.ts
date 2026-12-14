import "server-only";
import type { RowDataPacket } from "mysql2/promise";
import { decodeInventory, gamePool, gameServerStatus } from "@/lib/game-db";

/**
 * THE GAME'S ECONOMY, COUNTED (staff page /panel/admin/census).
 *
 * Read straight from the game database:
 *   - every account's backpack (peer.inventory; the game writes it every 5 s, so online
 *     players are at most a few seconds behind) and gems (peer.gems)
 *   - every world's dropped items (world.objects: u32 0xFFFFFFFF | u32 last uid | u32 n |
 *     n x (i16 id, f32 x, f32 y, i16 count, i32 uid) - world::objects_blob in the game);
 *     dropped gems are item 112, counted as gems
 *   - worlds: all, locked (owner set), loaded now (server_status), with players now
 * Placed blocks are not counted: their tile records need items.dat to read.
 *
 * One count serves every viewer for CACHE_MS, so a page refreshing every few seconds
 * does not read every account and world each time.
 */

export type CensusItem = { id: number; backpacks: number; floors: number; holders: number };
export type Census = {
  at: number;
  ok: boolean;
  accounts: number;
  online: number;
  gemsHeld: number;
  gemsOnFloors: number;
  worlds: number;
  lockedWorlds: number;
  loadedWorlds: number;
  busyWorlds: number;
  serverOnline: boolean;
  items: CensusItem[];
};

const GEMS = 112;
const OBJECTS_V2 = 0xffffffff;
const CACHE_MS = 10_000;

let cached: { at: number; value: Promise<Census> } | null = null;

export function gameCensus(): Promise<Census> {
  const now = Date.now();
  if (cached && now - cached.at < CACHE_MS) return cached.value;
  const value = count(now).catch(() => empty(now));
  cached = { at: now, value };
  return value;
}

function empty(at: number): Census {
  return { at, ok: false, accounts: 0, online: 0, gemsHeld: 0, gemsOnFloors: 0, worlds: 0, lockedWorlds: 0, loadedWorlds: 0, busyWorlds: 0, serverOnline: false, items: [] };
}

/** The dropped items of a world (the game's two record formats). */
function* droppedItems(blob: Buffer | null): Generator<{ id: number; count: number }> {
  if (!blob || blob.length < 4) return;
  let at: number;
  let n: number;
  if (blob.readUInt32LE(0) === OBJECTS_V2) {
    if (blob.length < 12) return;
    n = blob.readUInt32LE(8);
    at = 12;
  } else {
    n = Math.floor((blob.length - 4) / 16); // @note old records: the last uid, then the objects
    at = 4;
  }
  n = Math.min(n, 20_000);
  for (let i = 0; i < n && at + 16 <= blob.length; i++, at += 16) {
    const id = blob.readInt16LE(at);
    const count = blob.readUInt16LE(at + 10);
    if (id > 0 && count > 0) yield { id, count };
  }
}

async function count(now: number): Promise<Census> {
  const pool = gamePool();
  const [[peers], [worldRows], [busy], status] = await Promise.all([
    pool.query<(RowDataPacket & { inventory: Buffer | null; gems: number; online: number })[]>("SELECT inventory, gems, online FROM peer"),
    pool.query<(RowDataPacket & { owner: number; objects: Buffer | null })[]>("SELECT owner, objects FROM world"),
    pool.query<(RowDataPacket & { n: number })[]>("SELECT COUNT(DISTINCT current_world) AS n FROM peer WHERE online = 1 AND current_world IS NOT NULL AND current_world <> ''"),
    gameServerStatus(now),
  ]);

  const items = new Map<number, CensusItem>();
  const entry = (id: number) => {
    let e = items.get(id);
    if (!e) items.set(id, (e = { id, backpacks: 0, floors: 0, holders: 0 }));
    return e;
  };

  let gemsHeld = 0;
  let online = 0;
  for (const p of peers) {
    gemsHeld += Number(p.gems ?? 0);
    if (Number(p.online) === 1) online++;
    const seen = new Set<number>();
    for (const s of decodeInventory(p.inventory).slots) {
      if (s.id <= 0 || s.count <= 0) continue;
      entry(s.id).backpacks += s.count;
      if (!seen.has(s.id)) {
        seen.add(s.id);
        entry(s.id).holders++;
      }
    }
  }

  let gemsOnFloors = 0;
  let lockedWorlds = 0;
  for (const w of worldRows) {
    if (Number(w.owner) > 0) lockedWorlds++;
    for (const d of droppedItems(w.objects)) {
      if (d.id === GEMS) gemsOnFloors += d.count;
      else entry(d.id).floors += d.count;
    }
  }

  return {
    at: now,
    ok: true,
    accounts: peers.length,
    online,
    gemsHeld,
    gemsOnFloors,
    worlds: worldRows.length,
    lockedWorlds,
    loadedWorlds: status.worlds,
    busyWorlds: Number(busy[0]?.n ?? 0),
    serverOnline: status.online,
    items: [...items.values()].sort((a, b) => b.backpacks + b.floors - (a.backpacks + a.floors)),
  };
}
