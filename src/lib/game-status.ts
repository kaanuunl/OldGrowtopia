import { db } from "@/lib/db";
import { BEAT_TIMEOUT_MS, gameServerStatus } from "@/lib/game-db";

/**
 * Game server status.
 *
 * The game server is a separate process; the site cannot poll it directly.
 * The server writes a heartbeat at regular intervals, and the freshness of
 * that heartbeat is checked here.
 *
 * THE HEARTBEAT NOW LIVES IN THE GAME'S OWN DATABASE.
 *
 * When the server moved to the C++ server, the `GameHeartbeat` row written by
 * the old TypeScript server stopped updating; the status page showed "down"
 * even while the game was running. The new server updates the `server_status`
 * row in MariaDB - the status side of the "THE GAME IS THE MAIN SOURCE" rule.
 *
 * The old TypeScript server stays as a rollback path (pm2 `dev-game`); when it
 * runs there is no heartbeat in the game's database, so the site falls back
 * to its own table.
 */

/*
  The timeout is defined in ONE PLACE (`game-db.ts`): if the game's heartbeat
  interval and the site's patience drift apart, the status page misleads.
*/
export { BEAT_TIMEOUT_MS };

export type GameStatus = {
  online: boolean;
  /** Time since the last heartbeat (ms); null if there has been no heartbeat at all. */
  ageMs: number | null;
  players: number;
  worlds: number;
};

/**
 * The heartbeat DECISION - a pure function.
 *
 * Both sources use the same rule; the tests exercise exactly this, so the
 * logic can be verified without racing a live server.
 */
export function beatVerdict(beatAt: Date | null, running: boolean, now = Date.now()): GameStatus["online"] {
  if (!beatAt) return false;

  const ageMs = now - beatAt.getTime();
  // A future-dated heartbeat is invalid: "up" cannot be faked by moving the clock
  return running && ageMs >= 0 && ageMs <= BEAT_TIMEOUT_MS;
}

export async function gameStatus(now = Date.now()): Promise<GameStatus> {
  /* First the GAME's own heartbeat - the main source. */
  const live = await gameServerStatus(now);
  if (live.ageMs !== null) {
    return { online: live.online, ageMs: live.ageMs, players: live.players, worlds: live.worlds };
  }

  /* No heartbeat in the game database: look at the old TypeScript server. */
  const beat = await db.gameHeartbeat.findUnique({ where: { id: 1 } }).catch(() => null);
  if (!beat) return { online: false, ageMs: null, players: 0, worlds: 0 };

  return {
    online: beatVerdict(beat.beatAt, beat.running, now),
    ageMs: now - beat.beatAt.getTime(),
    players: beat.players,
    worlds: beat.worlds,
  };
}
