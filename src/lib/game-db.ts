import "server-only";
import { effectiveTitles } from "@/lib/titles";
import mysql from "mysql2/promise";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";

/**
 * GAME DATABASE - THE MAIN SOURCE.
 *
 * Gems, level, XP, inventory and worlds are produced IN THE GAME and live in
 * the game's MariaDB table (`oldgrowtopia.peer`). The site READS from here; it
 * does not treat its own copy as real.
 *
 * Before, the two sides wrote to separate databases: the panel showed 0 gems
 * while the player had 1588 in their pocket. A single source of truth is a must.
 *
 * The REVERSE DIRECTION is open for two things:
 *
 *   MODERATION  a ban/mute issued from the panel is written to the same row;
 *               the game server refreshes it every 10 seconds and applies it.
 *   DELIVERY    gems/items bought on the site are written to a `grant_queue`
 *               row. Writing straight to the `peer` row LOSES them: if the
 *               player is online the values sit in memory and are overwritten
 *               on logout.
 *
 * The site must keep working while the game is down - every read error
 * returns `null` and the caller falls back to the site's own record.
 */

declare global {
  // eslint-disable-next-line no-var
  var __gamePool: Pool | undefined;
}

/** Must be the same as the values in the game server's `mysql_login.txt` file. */
export function gamePool(): Pool {
  if (!globalThis.__gamePool) {
    globalThis.__gamePool = mysql.createPool({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      port: Number(process.env.GAME_DB_PORT ?? 3306),
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
      connectionLimit: 4,
      // If the game is down, the page should not hang waiting
      connectTimeout: 3000,
      waitForConnections: true,
      queueLimit: 0,
    });
  }
  return globalThis.__gamePool;
}

const pool = gamePool;

/**
 * Run the query; if there is no game database return `null`.
 *
 * Half of the panel shows game data - the whole page crashing while MariaDB
 * is down is not acceptable.
 */
async function query<T extends RowDataPacket>(sql: string, params: unknown[] = []): Promise<T[] | null> {
  try {
    const [rows] = await pool().query<T[]>(sql, params);
    return rows;
  } catch {
    return null;
  }
}

async function write(sql: string, params: unknown[] = []): Promise<boolean> {
  try {
    await pool().query(sql, params);
    return true;
  } catch {
    return false;
  }
}

export type GameSlot = { id: number; count: number };

export type GamePeer = {
  uid: number;
  growId: string;
  gems: number;
  level: number;
  xp: number;
  /** The game's numeric role: 0 PLAYER, 1 MODERATOR, 2 DEVELOPER */
  role: number;
  slotSize: number;
  inventory: GameSlot[];
  myWorlds: string[];
  recentWorlds: string[];
  online: boolean;
  lastSeen: Date | null;
  bannedUntil: Date | null;
  /** Permanent ban - there is no end date. */
  bannedForever: boolean;
  banReason: string | null;
  mutedUntil: Date | null;
  mutedForever: boolean;
};

/**
 * Decodes the inventory blob.
 *
 * The format is the same as the game's `peer::serialize_inventory` function:
 *   i32 slot_size | i16 count | count * (i16 id, i16 amount)
 * Little endian - both sides use the same order on the same machine.
 */
export function decodeInventory(blob: Buffer | null | undefined): {
  slotSize: number;
  slots: GameSlot[];
} {
  if (!blob || blob.length < 6) return { slotSize: 0, slots: [] };

  const slotSize = blob.readInt32LE(0);
  const count = blob.readInt16LE(4);

  const slots: GameSlot[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 4;
    if (at + 4 > blob.length) break;
    slots.push({ id: blob.readInt16LE(at), count: blob.readInt16LE(at + 2) });
  }
  return { slotSize, slots };
}

/** World lists are stored as text, line by line. */
function lines(blob: Buffer | string | null | undefined): string[] {
  if (!blob) return [];
  const text = Buffer.isBuffer(blob) ? blob.toString("utf8") : blob;
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** 0 = none, -1 = permanent, otherwise unix seconds. */
function stamp(value: number | bigint | null): { at: Date | null; forever: boolean } {
  const n = Number(value ?? 0);
  if (n < 0) return { at: null, forever: true };
  if (n === 0) return { at: null, forever: false };
  return { at: new Date(n * 1000), forever: false };
}

type PeerRow = RowDataPacket & {
  uid: number;
  growid: string;
  gems: number;
  level: number;
  xp: number;
  role: number;
  inventory: Buffer | null;
  my_worlds: Buffer | null;
  recent_worlds: Buffer | null;
  online: number;
  last_seen: number;
  banned_until: number;
  muted_until: number;
  ban_reason: string | null;
};

const PEER_COLUMNS =
  "uid, growid, gems, level, xp, role, inventory, my_worlds, recent_worlds, " +
  "online, last_seen, banned_until, muted_until, ban_reason";

function toPeer(row: PeerRow): GamePeer {
  const { slotSize, slots } = decodeInventory(row.inventory);
  const ban = stamp(row.banned_until);
  const mute = stamp(row.muted_until);

  return {
    uid: row.uid,
    growId: row.growid,
    gems: Number(row.gems ?? 0),
    level: Number(row.level ?? 1),
    xp: Number(row.xp ?? 0),
    role: Number(row.role ?? 0),
    slotSize,
    inventory: slots,
    myWorlds: lines(row.my_worlds),
    recentWorlds: lines(row.recent_worlds),
    online: Number(row.online ?? 0) === 1,
    lastSeen: Number(row.last_seen) > 0 ? new Date(Number(row.last_seen) * 1000) : null,
    bannedUntil: ban.at,
    bannedForever: ban.forever,
    banReason: row.ban_reason || null,
    mutedUntil: mute.at,
    mutedForever: mute.forever,
  };
}

/**
 * Fetches the account in the game.
 *
 * It matches by SITE IDENTITY first: the GrowID can change, the site id does not.
 * If the account entered the game with the site's token, `site_user_id` is
 * filled in; if it never has, we fall back to the name.
 */
export async function gamePeer(user: { id: string; growId: string }): Promise<GamePeer | null> {
  const rows = await query<PeerRow>(
    `SELECT ${PEER_COLUMNS} FROM peer WHERE site_user_id = ? OR LOWER(growid) = LOWER(?) ORDER BY (site_user_id = ?) DESC LIMIT 1`,
    [user.id, user.growId, user.id],
  );
  if (!rows || rows.length === 0) return null;
  return toPeer(rows[0]);
}

/** By name only - for the search in the management panel. */
export async function gamePeerByName(growId: string): Promise<GamePeer | null> {
  const rows = await query<PeerRow>(
    `SELECT ${PEER_COLUMNS} FROM peer WHERE LOWER(growid) = LOWER(?) LIMIT 1`,
    [growId],
  );
  if (!rows || rows.length === 0) return null;
  return toPeer(rows[0]);
}

/**
 * Bulk read - for the list in the management panel.
 *
 * A single query instead of twenty-five separate queries for twenty-five rows:
 * the panel opens on every keystroke.
 */
export async function gamePeersByNames(growIds: string[]): Promise<Map<string, GamePeer>> {
  const out = new Map<string, GamePeer>();
  if (growIds.length === 0) return out;

  const rows = await query<PeerRow>(
    `SELECT ${PEER_COLUMNS} FROM peer WHERE LOWER(growid) IN (${growIds.map(() => "?").join(",")})`,
    growIds.map((n) => n.toLowerCase()),
  );
  if (!rows) return out;

  for (const row of rows) out.set(row.growid.toLowerCase(), toPeer(row));
  return out;
}

export type GameWorld = {
  name: string;
  owner: number;
  /** Is there saved block data - has the world really been built? */
  built: boolean;
  /** Can everyone break and place (lock setting, changes in the game). */
  isPublic: boolean;
  /** List of uids of players with build permission - JSON array text. */
  accessList: string;
};

/** Worlds the player has locked - ownership is in the `world.owner` column. */
export async function gameWorlds(uid: number): Promise<GameWorld[]> {
  /*
    Lock settings from the GAME's record: before, the site looked at its own
    old record and build permission given in the game or "public" never showed.
  */
  const rows = await query<
    RowDataPacket & { name: string; owner: number; size: number; is_public: number | null; access_list: Buffer | string | null }
  >(
    "SELECT name, owner, LENGTH(blocks) AS size, is_public, access_list FROM world WHERE owner = ? ORDER BY name",
    [uid],
  );
  if (!rows) return [];
  return rows.map((r) => ({
    name: r.name,
    owner: r.owner,
    built: Number(r.size ?? 0) > 0,
    isPublic: Number(r.is_public ?? 0) === 1,
    accessList: r.access_list ? (Buffer.isBuffer(r.access_list) ? r.access_list.toString("utf8") : String(r.access_list)) : "[]",
  }));
}

/** Total number of worlds on the server. */
export async function gameWorldCount(): Promise<number> {
  const rows = await query<RowDataPacket & { n: number }>("SELECT COUNT(*) AS n FROM world");
  return rows?.[0] ? Number(rows[0].n) : 0;
}

export type GameOnlinePeer = {
  /** List key - the name is unique in the game. */
  id: string;
  growId: string;
  /** Site role name - converted from the game's numeric role. */
  role: string;
  /** The world they are in right now; null if in the menu. */
  lastWorld: string | null;
  lastSeen: Date;
};

/** The game's numeric role -> site role. The inverse of the `gameRoleOf` function. */
function siteRoleOf(role: number): string {
  if (role >= 3) return "FOUNDER";
  if (role >= 2) return "DEVELOPER";
  if (role === 1) return "ADMIN";
  return "PLAYER";
}

/**
 * Those in the game RIGHT NOW.
 *
 * On every heartbeat the server writes the `online` and `current_world`
 * columns and clears them on logout. The site used to look at its own
 * `User.online` column, but the old TypeScript server wrote that; after the
 * move to the C++ server the column stopped updating and the panel always
 * looked empty.
 */
export async function gameOnlinePeers(limit = 50): Promise<GameOnlinePeer[]> {
  const rows = await query<RowDataPacket & {
    growid: string;
    role: number;
    current_world: string | null;
    last_seen: number;
  }>(
    "SELECT growid, role, current_world, last_seen FROM peer WHERE online = 1 ORDER BY last_seen DESC LIMIT ?",
    [limit],
  );
  if (!rows) return [];

  return rows.map((r) => ({
    id: r.growid,
    growId: r.growid,
    role: siteRoleOf(Number(r.role ?? 0)),
    lastWorld: r.current_world || null,
    lastSeen: new Date(Number(r.last_seen ?? 0) * 1000),
  }));
}

export type GameServerStatus = {
  online: boolean;
  players: number;
  worlds: number;
  /** Time since the last heartbeat (ms); null if there has been no heartbeat at all. */
  ageMs: number | null;
};

/**
 * The game server's heartbeat.
 *
 * The C++ server (see `server/include/tools/site_bridge.cpp`) updates the
 * `server_status` row every 10 seconds. A margin of three beats is left: a
 * single delayed heartbeat does not mean "down", but when the server really
 * goes down it is noticed within half a minute.
 */
export const BEAT_INTERVAL_MS = Number(process.env.GAME_HEARTBEAT_MS ?? 10_000);
export const BEAT_TIMEOUT_MS = BEAT_INTERVAL_MS * 3;

export async function gameServerStatus(now = Date.now()): Promise<GameServerStatus> {
  const rows = await query<RowDataPacket & { running: number; players: number; worlds: number; beat_at: number }>(
    "SELECT running, players, worlds, beat_at FROM server_status WHERE id = 1",
  );
  const row = rows?.[0];
  if (!row) return { online: false, players: 0, worlds: 0, ageMs: null };

  const ageMs = now - Number(row.beat_at) * 1000;
  const fresh = ageMs >= 0 && ageMs <= BEAT_TIMEOUT_MS;

  return {
    online: Number(row.running) === 1 && fresh,
    players: Number(row.players ?? 0),
    worlds: Number(row.worlds ?? 0),
    ageMs,
  };
}

/* ------------------------------------------------------------------ */
/* SITE -> GAME                                                        */
/* ------------------------------------------------------------------ */

/** Site role -> the game's numeric role (same as `site_role_to_game` in the game). */
export function gameRoleOf(role: string): number {
  if (role === "FOUNDER") return 3;
  if (role === "DEVELOPER") return 2;
  if (role === "ADMIN") return 1;
  return 0;
}

/**
 * Write the role to the game too.
 *
 * The role already travels in the signed token on every login; this write is so
 * that a change made WHILE THE PLAYER IS IN THE GAME also shows - without waiting
 * for the next login.
 */
export async function setGameRole(growId: string, role: string): Promise<boolean> {
  return write("UPDATE peer SET role = ? WHERE LOWER(growid) = LOWER(?)", [gameRoleOf(role), growId]);
}

/** Permanent (-1) if there is no `until`; if `null` is given the ban is lifted (0). */
export async function setGameBan(
  growId: string,
  until: Date | null | "forever",
  reason?: string | null,
): Promise<boolean> {
  const value = until === null ? 0 : until === "forever" ? -1 : Math.floor(until.getTime() / 1000);
  return write("UPDATE peer SET banned_until = ?, ban_reason = ? WHERE LOWER(growid) = LOWER(?)", [
    value,
    reason ?? null,
    growId,
  ]);
}

/**
 * Writes a site ban decision to the player's game account.
 *
 * The row is matched like `gamePeer` (site account first: GrowIDs can be
 * renamed). `protectStaff` mirrors the game's own automatic ban: a game
 * account with a staff role is never touched. An account that never entered
 * the game has no row; that is not an error - it cannot obtain a game token
 * while the site ban stands.
 *
 * @returns false only when the game database could not be reached.
 */
export async function writeGameBan(
  user: { id: string; growId: string },
  until: Date | null | "forever",
  reason: string | null,
  protectStaff = false,
): Promise<boolean> {
  const value = until === null ? 0 : until === "forever" ? -1 : Math.floor(until.getTime() / 1000);
  try {
    const [rows] = await pool().query<(RowDataPacket & { uid: number; role: number })[]>(
      "SELECT uid, role FROM peer WHERE site_user_id = ? OR LOWER(growid) = LOWER(?) ORDER BY (site_user_id = ?) DESC LIMIT 1",
      [user.id, user.growId, user.id],
    );
    if (rows.length > 0 && !(protectStaff && Number(rows[0].role) > 0)) {
      await pool().query(`UPDATE peer SET banned_until = ?, ban_reason = ? WHERE uid = ?${protectStaff ? " AND role = 0" : ""}`, [
        value,
        reason ? reason.slice(0, 191) : null,
        rows[0].uid,
      ]);
    }
    moderationCache.delete(user.id);
    return true;
  } catch {
    return false;
  }
}

/** Drops the cached game ban/mute state so the next request reads MariaDB again. */
export function forgetGameModeration(userId: string) {
  moderationCache.delete(userId);
}

export async function setGameMute(growId: string, until: Date | null | "forever"): Promise<boolean> {
  const value = until === null ? 0 : until === "forever" ? -1 : Math.floor(until.getTime() / 1000);
  return write("UPDATE peer SET muted_until = ? WHERE LOWER(growid) = LOWER(?)", [value, growId]);
}

/**
 * Renames the account in the game.
 *
 * When the GrowID changes on the site it must change in the game too: game
 * login is done by NAME, and if the old row stays in place, when the player
 * logs in with the new name an EMPTY account is created and their progress stays
 * on the old row.
 *
 * @returns `false` only if the write failed - the name may belong to someone
 *          else in the game (UNIQUE), in which case the site side must not change either.
 */
export async function renameGamePeer(oldGrowId: string, newGrowId: string): Promise<boolean> {
  const rows = await query<RowDataPacket & { uid: number }>(
    "SELECT uid FROM peer WHERE LOWER(growid) = LOWER(?) LIMIT 1",
    [oldGrowId],
  );
  // An account that has never entered the game: no row to change, and no obstacle either
  if (!rows || rows.length === 0) return true;

  return write("UPDATE peer SET growid = ? WHERE LOWER(growid) = LOWER(?)", [newGrowId, oldGrowId]);
}

/**
 * A deleted member's game account: the `peer` row, its game sessions and its
 * pending deliveries go. A player still online is kicked out by the 1-minute
 * ban first (the server keeps the peer in memory until they leave; its
 * autosave only UPDATEs, so it never brings the row back).
 */
export async function deleteGamePeer(growId: string): Promise<boolean> {
  await write("UPDATE peer SET banned_until = UNIX_TIMESTAMP() + 60 WHERE LOWER(growid) = LOWER(?)", [growId]);
  const sessions = await write("DELETE FROM game_sessions WHERE LOWER(growid) = LOWER(?)", [growId]);
  await write("DELETE FROM grant_queue WHERE LOWER(growid) = LOWER(?) AND applied_at IS NULL", [growId]);
  const peer = await write("DELETE FROM peer WHERE LOWER(growid) = LOWER(?)", [growId]);
  return sessions && peer;
}

export type GameGrant = {
  growId: string;
  gems?: number;
  itemId?: number;
  itemCount?: number;
  reason?: string;
};

/**
 * DELIVER gems/items bought on the site to the game.
 *
 * It is written to the queue; the game server applies it when the player is in
 * a world and marks the row. Writing straight to the `peer` row would be lost
 * on logout, overwritten, if the player is in the game at that moment.
 */
export async function queueGrant(grant: GameGrant): Promise<boolean> {
  return write(
    "INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [
      grant.growId,
      Math.trunc(grant.gems ?? 0),
      Math.trunc(grant.itemId ?? 0),
      Math.trunc(grant.itemCount ?? 0),
      grant.reason ?? null,
      Math.floor(Date.now() / 1000),
    ],
  );
}

/**
 * Writes a delivery EXACTLY ONCE.
 *
 * The outbox (`Delivery`) may retry the same row; if `ref` is already in the
 * queue it is not written a second time. Returns: written or already there
 * -> true; the game database could not be reached -> false.
 */
export async function queueGrantOnce(grant: GameGrant & { ref: string }): Promise<boolean> {
  return write(
    "INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) " +
      "SELECT ?, ?, ?, ?, ?, ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM grant_queue WHERE ref = ?)",
    [
      grant.growId,
      Math.trunc(grant.gems ?? 0),
      Math.trunc(grant.itemId ?? 0),
      Math.trunc(grant.itemCount ?? 0),
      grant.reason ?? null,
      Math.floor(Date.now() / 1000),
      grant.ref,
      grant.ref,
    ],
  );
}

/** Result of a queue row: 0 pending, 9 processing, 1 applied, 2 could not be applied, 3 cancelled. */
export type GrantOutcome = 0 | 1 | 2 | 3 | 9;

/** The outcomes of the references in the game; null if unreachable. */
export async function grantOutcomes(refs: string[]): Promise<Map<string, GrantOutcome> | null> {
  if (!refs.length) return new Map();
  const rows = await query<RowDataPacket & { ref: string; result: number }>(
    `SELECT ref, MAX(result) AS result FROM grant_queue WHERE ref IN (${refs.map(() => "?").join(",")}) GROUP BY ref`,
    refs,
  );
  if (!rows) return null;
  return new Map(rows.map((r) => [r.ref, Number(r.result) as GrantOutcome]));
}

/**
 * Cancels a queue row that has not been claimed yet.
 *
 * The game server claims the row in a SINGLE statement (`applied_at` gets
 * filled); this statement can only cancel one with `applied_at = 0`, so an
 * escrow that has been applied cannot count as cancelled. Returns: cancelled
 * -> true, the server already took it -> false, the game database could not
 * be reached -> null.
 */
export async function cancelPendingGrant(ref: string): Promise<boolean | null> {
  try {
    const [result] = await pool().query<ResultSetHeader>(
      "UPDATE grant_queue SET applied_at = -1, result = 3 WHERE ref = ? AND applied_at = 0",
      [ref],
    );
    return result.affectedRows > 0;
  } catch {
    return null;
  }
}

/** Rows not yet delivered - shown in the panel as "on the way". */
export async function pendingGrants(growId: string): Promise<GameGrant[]> {
  const rows = await query<RowDataPacket & { gems: number; item_id: number; item_count: number; reason: string | null }>(
    "SELECT gems, item_id, item_count, reason FROM grant_queue WHERE LOWER(growid) = LOWER(?) AND applied_at = 0 ORDER BY id",
    [growId],
  );
  if (!rows) return [];
  return rows.map((r) => ({
    growId,
    gems: Number(r.gems ?? 0),
    itemId: Number(r.item_id ?? 0),
    itemCount: Number(r.item_count ?? 0),
    reason: r.reason ?? undefined,
  }));
}

/* ------------------------------------------------------------------ */
/* APPEARANCE (avatar)                                                 */
/* ------------------------------------------------------------------ */

export type GameLook = {
  /** The game's `clothing` array: 0 hair, 4 face, 7 hat ... (item id, 0 = empty) */
  clothing: number[];
  skinColor: number;
};

/**
 * What the player wears and their skin colour (`peer.clothing`, format 'CLO1':
 * u32 marker | 10 x i16 item | u32 skin | u32 hair colour | ...).
 */
export async function gameLook(growId: string): Promise<GameLook | null> {
  const rows = await query<RowDataPacket & { clothing: Buffer | null }>(
    "SELECT clothing FROM peer WHERE LOWER(growid) = LOWER(?) LIMIT 1",
    [growId],
  );
  if (!rows || rows.length === 0) return null;
  const blob = rows[0].clothing;
  if (!blob || blob.length < 32 || blob.readUInt32LE(0) !== 0x314f4c43) return { clothing: Array(10).fill(0), skinColor: 0 };
  return {
    clothing: Array.from({ length: 10 }, (_, i) => blob.readInt16LE(4 + i * 2)),
    skinColor: blob.readUInt32LE(24),
  };
}

/**
 * A world's /renderworld snapshot (game table `world_render`, written by
 * server/include/commands/renderworld.cpp): every tile's foreground and
 * background (hex, u16 little-endian pairs), the sky and who is shown under
 * the picture (the owner first, then the access list).
 */
export type WorldSnapshot = {
  world: string;
  renderedAt: number;
  width: number;
  height: number;
  weather: number;
  tiles: string;
  /** `flag`: the flag shown before the name (a country code or a special flag under interface/flags), when they were online at the render */
  people: { name: string; owner: boolean; flag?: string }[];
};

/** When the world was last rendered (unix seconds); null when it never was or the game database is down. */
export async function worldRenderedAt(world: string): Promise<number | null> {
  const rows = await query<RowDataPacket & { rendered_at: number }>(
    "SELECT rendered_at FROM world_render WHERE world = ? LIMIT 1",
    [world],
  );
  return rows && rows.length ? Number(rows[0].rendered_at) : null;
}

export async function worldSnapshot(world: string): Promise<WorldSnapshot | null> {
  const rows = await query<RowDataPacket & { world: string; rendered_at: number; width: number; height: number; weather: number; tiles: string; people: string }>(
    "SELECT world, rendered_at, width, height, weather, tiles, people FROM world_render WHERE world = ? LIMIT 1",
    [world],
  );
  const r = rows?.[0];
  if (!r) return null;
  let people: WorldSnapshot["people"] = [];
  try {
    const list: unknown = JSON.parse(String(r.people));
    if (Array.isArray(list)) {
      people = list
        .filter((p): p is { n: string; o?: number; f?: unknown } => !!p && typeof p.n === "string" && /^[A-Za-z0-9_]{1,24}$/.test(p.n))
        .slice(0, 21)
        .map((p) => ({
          name: p.n,
          owner: p.o === 1,
          ...(typeof p.f === "string" && /^[a-z0-9]{2,4}$/.test(p.f) ? { flag: p.f } : {}),
        }));
    }
  } catch {
    // @note a damaged list only leaves the names out
  }
  return {
    world: String(r.world),
    renderedAt: Number(r.rendered_at),
    width: Number(r.width),
    height: Number(r.height),
    weather: Number(r.weather),
    tiles: String(r.tiles),
    people,
  };
}

/**
 * Version of the profile picture: it changes when the clothing or skin changes in the game.
 * Appended to the image address (`?v=`); the browser does not show the old
 * picture from its cache, and what is worn in the game shows on the site immediately.
 */
export async function avatarVersion(growId: string): Promise<string> {
  const look = await gameLook(growId);
  if (!look) return "0";
  let h = 2166136261;
  for (const n of [...look.clothing, look.skinColor]) {
    h = Math.imul(h ^ (n & 0xffff), 16777619);
    h = Math.imul(h ^ ((n >>> 16) & 0xffff), 16777619);
  }
  return (h >>> 0).toString(36);
}

/* ------------------------------------------------------------------ */
/* MODERATION FROM THE GAME TO THE SITE                               */
/* ------------------------------------------------------------------ */

export type GameModeration = {
  banned: boolean;
  bannedUntil: Date | null; // @note null + banned = permanent
  banReason: string | null;
  muted: boolean;
  mutedUntil: Date | null;  // @note null + muted = permanent
};

const moderationCache = new Map<string, { at: number; value: GameModeration | null }>();
const MODERATION_TTL_MS = 15_000;

/**
 * A ban/mute issued in the game (peer.banned_until / muted_until).
 *
 * A player who gets /ban or /mute in the game also counts as banned/muted on
 * the site. The result is kept in memory for 15 seconds: the game database is
 * not hit on every page request; if the game database is down `null` is
 * returned and the site only looks at its own record.
 */
export async function gameModeration(user: { id: string; growId: string }): Promise<GameModeration | null> {
  const key = user.id;
  const cached = moderationCache.get(key);
  if (cached && Date.now() - cached.at < MODERATION_TTL_MS) return cached.value;

  const rows = await query<RowDataPacket & { banned_until: number; muted_until: number; ban_reason: string | null }>(
    "SELECT banned_until, muted_until, ban_reason FROM peer WHERE site_user_id = ? OR LOWER(growid) = LOWER(?) ORDER BY (site_user_id = ?) DESC LIMIT 1",
    [user.id, user.growId, user.id],
  );
  let value: GameModeration | null = null;
  if (rows && rows.length > 0) {
    const now = Date.now();
    const ban = stamp(rows[0].banned_until);
    const mute = stamp(rows[0].muted_until);
    value = {
      banned: ban.forever || (ban.at?.getTime() ?? 0) > now,
      bannedUntil: ban.at,
      banReason: rows[0].ban_reason || null,
      muted: mute.forever || (mute.at?.getTime() ?? 0) > now,
      mutedUntil: mute.at,
    };
  }
  if (moderationCache.size > 2000) moderationCache.clear();
  moderationCache.set(key, { at: Date.now(), value });
  return value;
}

/* ------------------------------------------------------------------ */
/* SERVER CONTROL (maintenance, announcement, daily campaign) - the   */
/* site writes, the game reads (server/include/tools/site_bridge.cpp, */
/* every 10 s).                                                       */
/* ------------------------------------------------------------------ */

export type GameControl = {
  maintenance: boolean;
  maintenanceMessage: string;
  dailyEnabled: boolean;
  /** 0 = no limit */
  dailyUntil: number;
};

export async function gameControl(): Promise<GameControl | null> {
  const rows = await query<RowDataPacket & { maintenance: number; maintenance_message: string; daily_enabled: number; daily_until: number }>(
    "SELECT maintenance, maintenance_message, daily_enabled, daily_until FROM server_control WHERE id = 1",
  );
  if (!rows || rows.length === 0) return null;
  return {
    maintenance: Number(rows[0].maintenance) === 1,
    maintenanceMessage: rows[0].maintenance_message ?? "",
    dailyEnabled: Number(rows[0].daily_enabled) === 1,
    dailyUntil: Number(rows[0].daily_until ?? 0),
  };
}

/** The event switches (0 calendar, 1 open, 2 closed) and which events run now, as the game reports them. */
export async function gameEvents(): Promise<{ modes: string; live: string } | null> {
  const rows = await query<RowDataPacket & { events: string | null; events_live: string | null }>(
    "SELECT events, events_live FROM server_control WHERE id = 1",
  );
  if (!rows || rows.length === 0) return null;
  return { modes: String(rows[0].events ?? ""), live: String(rows[0].events_live ?? "") };
}

/** Sets one event's switch; the game picks it up within 10 seconds (site_bridge poll_control). */
export async function setGameEventMode(index: number, mode: 0 | 1 | 2, count: number): Promise<boolean> {
  const current = await gameEvents();
  if (!current) return false;
  const digits = current.modes.padEnd(count, "0").slice(0, Math.max(count, current.modes.length)).split("");
  digits[index] = String(mode);
  return write("UPDATE server_control SET events = ?, updated_at = ? WHERE id = 1", [digits.join(""), Math.floor(Date.now() / 1000)]);
}

/** The website's update notes for the in-game gazette (server/include/onVariant/RequestGazette.cpp): players' and staff's copies. */
export async function setGameGazette(text: string, staffText: string): Promise<boolean> {
  return write("UPDATE server_control SET gazette = ?, gazette_staff = ? WHERE id = 1", [text.slice(0, 4000), staffText.slice(0, 6000)]);
}

export async function setGameMaintenance(on: boolean, message: string): Promise<boolean> {
  return write(
    "INSERT INTO server_control (id, maintenance, maintenance_message, updated_at) VALUES (1, ?, ?, ?) " +
      "ON DUPLICATE KEY UPDATE maintenance = VALUES(maintenance), maintenance_message = VALUES(maintenance_message), updated_at = VALUES(updated_at)",
    [on ? 1 : 0, message.slice(0, 190), Math.floor(Date.now() / 1000)],
  );
}

export type Announcement = { id: number; text: string; author: string; createdAt: Date; expiresAt: Date };

type AnnouncementRow = RowDataPacket & { id: number; text: string; author: string; created_at: number; expires_at: number };
const toAnnouncement = (r: AnnouncementRow): Announcement => ({
  id: r.id,
  text: r.text,
  author: r.author,
  createdAt: new Date(Number(r.created_at) * 1000),
  expiresAt: new Date(Number(r.expires_at) * 1000),
});

let announcementCache: { at: number; list: Announcement[] } | null = null;

/** Announcements that have not expired (a strip on the site, the console in the game). Kept in memory for 15 s. */
export async function activeAnnouncements(): Promise<Announcement[]> {
  if (announcementCache && Date.now() - announcementCache.at < 15_000) return announcementCache.list;
  const rows = await query<AnnouncementRow>(
    "SELECT id, text, author, created_at, expires_at FROM announcements WHERE expires_at > ? ORDER BY id DESC LIMIT 5",
    [Math.floor(Date.now() / 1000)],
  );
  const list = (rows ?? []).map(toAnnouncement);
  announcementCache = { at: Date.now(), list };
  return list;
}

export async function createAnnouncement(text: string, author: string, expiresAt: Date): Promise<boolean> {
  announcementCache = null;
  return write("INSERT INTO announcements (text, author, created_at, expires_at) VALUES (?, ?, ?, ?)", [
    text.slice(0, 255),
    author.slice(0, 24),
    Math.floor(Date.now() / 1000),
    Math.floor(expiresAt.getTime() / 1000),
  ]);
}

/** Ends the announcement early (sets its expiry to now). */
export async function endAnnouncement(id: number): Promise<boolean> {
  announcementCache = null;
  return write("UPDATE announcements SET expires_at = ? WHERE id = ?", [Math.floor(Date.now() / 1000), id]);
}

/** The game's daily login record: this user's login days from `sinceDay` on. */
export async function gameLoginDays(user: { id: string; growId: string }, sinceDay: string): Promise<string[]> {
  const rows = await query<RowDataPacket & { day: string }>(
    "SELECT DISTINCT d.day FROM daily_logins d JOIN peer p ON p.uid = d.uid " +
      "WHERE (d.site_user_id = ? OR p.site_user_id = ? OR LOWER(p.growid) = LOWER(?)) AND d.day >= ? ORDER BY d.day",
    [user.id, user.id, user.growId, sinceDay],
  );
  return (rows ?? []).map((r) => String(r.day));
}

/** uid -> (GrowID, site role) - for the names in the world access list. */
export async function gamePeersByUids(uids: number[]): Promise<Map<number, { growId: string; role: string }>> {
  const out = new Map<number, { growId: string; role: string }>();
  const clean = [...new Set(uids.filter((u) => Number.isInteger(u) && u > 0))];
  if (clean.length === 0) return out;
  const rows = await query<RowDataPacket & { uid: number; growid: string; role: number }>(
    `SELECT uid, growid, role FROM peer WHERE uid IN (${clean.map(() => "?").join(",")})`,
    clean,
  );
  for (const r of rows ?? [])
    out.set(Number(r.uid), { growId: r.growid, role: Number(r.role) >= 3 ? "FOUNDER" : Number(r.role) === 2 ? "DEVELOPER" : Number(r.role) === 1 ? "ADMIN" : "PLAYER" });
  return out;
}

const titleCache = new Map<string, { at: number; titles: number }>();
/** A title unlocked/locked in the game shows on the site within this time at the latest. */
const TITLE_CACHE_MS = 10_000;

/**
 * Players' titles (`peer.titles`) - GrowID (lowercase) -> bit mask.
 * When it changes in the game it shows on the site within 20 seconds at the latest.
 */
export async function gameTitles(growIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const wanted: string[] = [];
  for (const id of new Set(growIds.map((g) => g.toLowerCase()))) {
    const hit = titleCache.get(id);
    if (hit && Date.now() - hit.at < TITLE_CACHE_MS) out.set(id, hit.titles);
    else wanted.push(id);
  }
  if (wanted.length) {
    /*
      Same as the account in the game (effective_titles): raw bits + level (Level 125
      on by default) + the in-game role (staff have all of them) + the single icon /
      single colour rule. So a title visible in the game appears on the site exactly the same.
    */
    const rows = await query<RowDataPacket & { growid: string; titles: number; level: number; role: number }>(
      `SELECT growid, titles, level, role FROM peer WHERE LOWER(growid) IN (${wanted.map(() => "?").join(",")})`,
      wanted,
    );
    for (const id of wanted) titleCache.set(id, { at: Date.now(), titles: 0 });
    for (const r of rows ?? []) {
      const key = String(r.growid).toLowerCase();
      titleCache.set(key, { at: Date.now(), titles: effectiveTitles(Number(r.titles ?? 0), Number(r.level ?? 0), Number(r.role ?? 0)) });
    }
    for (const id of wanted) out.set(id, titleCache.get(id)?.titles ?? 0);
  }
  return out;
}

/* ------------------------- staff actions --------------------------- */

export type StaffGameAction = "KICK" | "FREEZE" | "UNFREEZE" | "NUKE" | "UNNUKE";
export type StaffActionOutcome = { status: "DONE" | "OFFLINE" | "FAILED" | "PENDING"; note: string };

/**
 * A staff action for the game (kick, freeze, unfreeze, nuke, unnuke), asked
 * for on the website. The game carries it out within a second
 * (security.cpp poll_site_staff_actions, which checks the ranks again) and
 * writes the outcome back; this waits up to `waitMs` for it. Null: the game
 * database could not be reached.
 */
export async function runStaffGameAction(
  row: { action: StaffGameAction; growId?: string; world?: string; seconds?: number; actor: string; actorRole: string },
  waitMs = 4000,
): Promise<StaffActionOutcome | null> {
  let id: number;
  try {
    const [res] = await pool().query<ResultSetHeader>(
      "INSERT INTO staff_queue (action, growid, world, seconds, actor, role, requested_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [row.action, row.growId ?? "", (row.world ?? "").toUpperCase(), Math.trunc(row.seconds ?? 0), row.actor, gameRoleOf(row.actorRole), Math.floor(Date.now() / 1000)],
    );
    id = res.insertId;
  } catch {
    return null;
  }
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 400));
    const rows = await query<RowDataPacket & { status: string; note: string }>("SELECT status, note FROM staff_queue WHERE id = ?", [id]);
    const s = rows?.[0]?.status;
    if (s === "DONE" || s === "OFFLINE" || s === "FAILED") return { status: s, note: rows![0].note };
  }
  return { status: "PENDING", note: "" }; // @note the game will still carry it out when it gets to it
}

export type OwnedWorld = { name: string; nuked: boolean };

/** The worlds a player owns in the game (World Locked by them), with their nuke state. */
export async function gameWorldsOwnedBy(growId: string): Promise<OwnedWorld[] | null> {
  const rows = await query<RowDataPacket & { name: string; nuked: number }>(
    "SELECT w.name, w.nuked FROM world w JOIN peer p ON p.uid = w.owner WHERE LOWER(p.growid) = LOWER(?) AND w.owner <> 0 ORDER BY w.name LIMIT 100",
    [growId],
  );
  return rows ? rows.map((r) => ({ name: String(r.name), nuked: Number(r.nuked) !== 0 })) : null;
}
