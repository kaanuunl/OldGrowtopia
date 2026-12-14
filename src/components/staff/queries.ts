import "server-only";

import type { RowDataPacket } from "mysql2/promise";
import { gamePool, type GameOnlinePeer } from "@/lib/game-db";
import { flushSecurityEvents } from "@/lib/security-events";

/*
  Staff overview queries against the GAME database (MariaDB).

  These helpers do no authorization of their own: call them only after the
  database-backed staff check (`requireUser` + `isStaff`). When the game
  database is unreachable they return null instead of throwing, so the
  overview still renders and marks the figure as unavailable.
*/

export type SecuritySummary = { open: number; autoBans: number };

/** Open suspicious (non-critical) events and automatic bans in the last 24 hours. */
export async function securitySummary(): Promise<SecuritySummary | null> {
  // Website events wait in a local outbox; send them first so the counts include them.
  await flushSecurityEvents().catch(() => undefined);
  try {
    const [rows] = await gamePool().query<RowDataPacket[]>(
      `SELECT
        (SELECT COUNT(*) FROM security_events WHERE critical = 0 AND status = 'OPEN') AS open_events,
        (SELECT COUNT(*) FROM security_events WHERE kind = 'AUTO_BAN' AND occurred_at >= UNIX_TIMESTAMP() - 86400) AS auto_bans`,
    );
    return { open: Number(rows[0]?.open_events ?? 0), autoBans: Number(rows[0]?.auto_bans ?? 0) };
  } catch {
    return null;
  }
}

export type ActiveWorld = { name: string; players: string[]; owner: string | null; locked: boolean };
export type WorldSummary = { total: number | null; locked: number | null; active: ActiveWorld[] };

/**
 * World totals and the worlds that have players right now.
 *
 * Ownership comes from the game's own `world.owner` (a peer uid, 0 = not
 * locked); the site's old world table is no longer written by the C++ server.
 */
export async function worldSummary(online: GameOnlinePeer[]): Promise<WorldSummary> {
  const players = new Map<string, { name: string; players: string[] }>();
  for (const peer of online) {
    if (!peer.lastWorld) continue;
    const key = peer.lastWorld.toUpperCase();
    const entry = players.get(key) ?? { name: peer.lastWorld, players: [] };
    entry.players.push(peer.growId);
    players.set(key, entry);
  }
  const byPlayers = (a: ActiveWorld, b: ActiveWorld) => b.players.length - a.players.length || a.name.localeCompare(b.name);
  const withoutOwners = () =>
    [...players.values()].map((w) => ({ ...w, owner: null, locked: false })).sort(byPlayers);

  try {
    const pool = gamePool();
    const [totals] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS total, COALESCE(SUM(owner > 0), 0) AS locked FROM world",
    );
    const names = [...players.values()].map((w) => w.name);
    const owners = new Map<string, { owner: string | null; locked: boolean }>();
    if (names.length > 0) {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT w.name, w.owner, p.growid AS owner_name
           FROM world w LEFT JOIN peer p ON p.uid = w.owner AND w.owner > 0
          WHERE w.name IN (${names.map(() => "?").join(",")})`,
        names,
      );
      for (const row of rows) {
        owners.set(String(row.name).toUpperCase(), {
          owner: row.owner_name ? String(row.owner_name) : null,
          locked: Number(row.owner ?? 0) > 0,
        });
      }
    }
    return {
      total: Number(totals[0]?.total ?? 0),
      locked: Number(totals[0]?.locked ?? 0),
      active: [...players.entries()]
        .map(([key, w]) => ({ ...w, ...(owners.get(key) ?? { owner: null, locked: false }) }))
        .sort(byPlayers),
    };
  } catch {
    return { total: null, locked: null, active: withoutOwners() };
  }
}
