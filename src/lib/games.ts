import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getSetting, setSetting } from "@/lib/site-settings";
import { OLDDICE_PUBLIC } from "@/lib/features";

/**
 * CHANCE GAMES - responsible play rules (src/lib/games-config.ts has the tables).
 *
 *   games.enabled  "0" closes every game (AppSetting; default open)
 *   18+            a player confirms once before the first round
 *   daily limit    net loss (stakes - payouts) over the last 24 hours, only while
 *                  the player has it switched on (off for everyone at first); a
 *                  lower limit applies at once, a higher one 24 hours later
 *   exclusion      24 hours / 7 / 30 days, cannot be lifted early
 */

export const DEFAULT_DAILY_LIMIT = 50_000;
export const MAX_DAILY_LIMIT = 1_000_000;
export const RAISE_DELAY_MS = 24 * 60 * 60_000;
export const EXCLUSION_DAYS = [1, 7, 30] as const;
/** The limit the rounds check against while the player has the daily limit switched off. */
export const NO_LIMIT = Number.MAX_SAFE_INTEGER;

/** The daily loss limit that applies now (NO_LIMIT while switched off). */
export function effectiveLimit(p: { lossLimitOn: boolean; dailyLossLimit: number }) {
  return p.lossLimitOn ? p.dailyLossLimit : NO_LIMIT;
}

export async function gamesEnabled(): Promise<boolean> {
  if (!OLDDICE_PUBLIC) return false; // @note OldDice is off the website for now (src/lib/features.ts)
  return (await getSetting("games.enabled")) !== "0";
}

/** The profile row, with a raised limit that has waited long enough applied. */
export async function gameProfile(userId: string) {
  let p = await db.gameProfile.findUnique({ where: { userId } });
  if (!p) p = await db.gameProfile.create({ data: { userId } });
  if (p.pendingLimit !== null && p.pendingLimitAt && p.pendingLimitAt <= new Date()) {
    p = await db.gameProfile.update({
      where: { userId },
      data: { dailyLossLimit: p.pendingLimit, pendingLimit: null, pendingLimitAt: null },
    });
  }
  return p;
}

/** Stakes minus payouts over the last 24 hours (negative = ahead). */
export async function netLoss24h(tx: Prisma.TransactionClient | typeof db, userId: string): Promise<number> {
  const reset = (await tx.gameProfile.findUnique({ where: { userId }, select: { lossResetAt: true } }))?.lossResetAt;
  const dayAgo = new Date(Date.now() - 24 * 60 * 60_000);
  const since = reset && reset > dayAgo ? reset : dayAgo;
  const sum = await tx.gameRound.aggregate({
    where: { userId, createdAt: { gte: since } },
    _sum: { bet: true, payout: true },
  });
  return (sum._sum.bet ?? 0) - (sum._sum.payout ?? 0);
}

export function isExcluded(p: { blockedUntil: Date | null }, now = new Date()) {
  return !!p.blockedUntil && p.blockedUntil > now;
}

/**
 * Once (owner's request, 2026-11-22): everyone whose daily loss limit was used up starts again
 * from zero (`lossResetAt` = now). Run by the 5-second job; a setting remembers it was done.
 */
export async function resetFullLimitsOnce(): Promise<number> {
  const key = "games.limitsReset.2026-11-22";
  if ((await getSetting(key)) === "1") return 0;
  let reset = 0;
  const now = new Date();
  for (const p of await db.gameProfile.findMany({ select: { userId: true, dailyLossLimit: true } })) {
    if ((await netLoss24h(db, p.userId)) >= p.dailyLossLimit) {
      await db.gameProfile.update({ where: { userId: p.userId }, data: { lossResetAt: now } });
      reset++;
    }
  }
  await setSetting(key, "1");
  return reset;
}
