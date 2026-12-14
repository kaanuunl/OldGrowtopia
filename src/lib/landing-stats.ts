import "server-only";
import { db } from "@/lib/db";
import { gameServerStatus, gameWorldCount } from "@/lib/game-db";

/**
 * The real numbers on the public home page.
 *
 * The page is open to everyone, so the counts are kept for 30 seconds: a bot
 * reloading it cannot turn each request into database work. Every number is
 * read as it is - nothing is estimated or multiplied.
 */
export type LandingStats = {
  online: boolean;
  players: number;
  growIds: number;
  worlds: number;
  items: number;
};

const TTL_MS = 30_000;

declare global {
  // eslint-disable-next-line no-var
  var __landingStats: { at: number; value: Promise<LandingStats> } | undefined;
}

async function load(): Promise<LandingStats> {
  const [status, growIds, worlds, items] = await Promise.all([
    gameServerStatus().catch(() => ({ online: false, players: 0 })),
    db.user.count().catch(() => 0),
    gameWorldCount().catch(() => 0),
    db.item.count().catch(() => 0),
  ]);
  return { online: status.online, players: status.online ? status.players : 0, growIds, worlds, items };
}

export function landingStats(now = Date.now()): Promise<LandingStats> {
  const cached = globalThis.__landingStats;
  if (cached && now - cached.at < TTL_MS) return cached.value;
  const value = load();
  globalThis.__landingStats = { at: now, value };
  return value;
}
