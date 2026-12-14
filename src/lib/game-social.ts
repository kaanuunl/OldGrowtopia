import "server-only";
import mysql from "mysql2/promise";
import type { RowDataPacket } from "mysql2/promise";
import { gameRoleName } from "@/lib/game-social-shared";

/**
 * FRIENDS AND GUILD - managed in the game, the site only READS.
 *
 * The tables belong to the game server (server/include/database/database.cpp):
 * friends, friend_requests, guilds, guild_members, guild_invites.
 */

function pool() {
  const g = globalThis as unknown as { __socialPool?: mysql.Pool };
  if (!g.__socialPool) {
    g.__socialPool = mysql.createPool({
      host: process.env.GAME_DB_HOST ?? "127.0.0.1",
      port: Number(process.env.GAME_DB_PORT ?? 3306),
      user: process.env.GAME_DB_USER ?? "root",
      password: process.env.GAME_DB_PASSWORD ?? "",
      database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
      connectionLimit: 2,
      connectTimeout: 3000,
    });
  }
  return g.__socialPool;
}

async function rows<T extends RowDataPacket>(sql: string, params: unknown[]): Promise<T[]> {
  try {
    const [r] = await pool().query<T[]>(sql, params);
    return r;
  } catch {
    return [];
  }
}

export type SocialPlayer = {
  uid: number;
  growId: string;
  /** Site role: PLAYER | ADMIN | DEVELOPER */
  role: string;
  online: boolean;
  world: string | null;
  lastSeen: Date | null;
  titles: number;
};

type PlayerRow = RowDataPacket & { uid: number; growid: string; role: number; online: number; current_world: string | null; last_seen: number; titles: number };

function toPlayer(r: PlayerRow): SocialPlayer {
  return {
    uid: r.uid,
    growId: r.growid,
    role: gameRoleName(Number(r.role)),
    online: Number(r.online) === 1,
    world: r.current_world || null,
    lastSeen: Number(r.last_seen) > 0 ? new Date(Number(r.last_seen) * 1000) : null,
    titles: Number(r.titles ?? 0),
  };
}

export async function gameFriends(uid: number): Promise<SocialPlayer[]> {
  const r = await rows<PlayerRow>(
    "SELECT p.uid, p.growid, p.role, p.online, p.current_world, p.last_seen, p.titles FROM friends f JOIN peer p ON p.uid = f.friend_uid WHERE f.uid = ? ORDER BY p.online DESC, p.growid",
    [uid],
  );
  return r.map(toPlayer);
}

export async function gameFriendRequests(uid: number): Promise<SocialPlayer[]> {
  const r = await rows<PlayerRow>(
    "SELECT p.uid, p.growid, p.role, p.online, p.current_world, p.last_seen, p.titles FROM friend_requests q JOIN peer p ON p.uid = q.from_uid WHERE q.to_uid = ? ORDER BY q.created_at",
    [uid],
  );
  return r.map(toPlayer);
}

export type GuildMember = SocialPlayer & { rank: number };
export type GameGuild = {
  id: number;
  name: string;
  statement: string;
  homeWorld: string;
  createdAt: Date | null;
  myRank: number;
  members: GuildMember[];
};

export async function gameGuild(uid: number): Promise<GameGuild | null> {
  const g = await rows<RowDataPacket & { id: number; name: string; statement: string; home_world: string; created_at: number; rank: number }>(
    "SELECT g.id, g.name, g.statement, g.home_world, g.created_at, m.`rank` FROM guild_members m JOIN guilds g ON g.id = m.guild_id WHERE m.uid = ? LIMIT 1",
    [uid],
  );
  if (g.length === 0) return null;
  const members = await rows<PlayerRow & { rank: number }>(
    "SELECT p.uid, p.growid, p.role, p.online, p.current_world, p.last_seen, p.titles, m.`rank` FROM guild_members m JOIN peer p ON p.uid = m.uid WHERE m.guild_id = ? ORDER BY m.`rank` DESC, m.joined_at",
    [g[0].id],
  );
  return {
    id: g[0].id,
    name: g[0].name,
    statement: g[0].statement,
    homeWorld: g[0].home_world,
    createdAt: Number(g[0].created_at) > 0 ? new Date(Number(g[0].created_at) * 1000) : null,
    myRank: Number(g[0].rank),
    members: members.map((m) => ({ ...toPlayer(m), rank: Number(m.rank) })),
  };
}
