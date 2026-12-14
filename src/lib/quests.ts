import "server-only";
import { cache } from "react";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getSetting, setSetting } from "@/lib/site-settings";
import { gameLoginDays, gamePeer } from "@/lib/game-db";
import { PLAN_DAYS } from "@/lib/plans";

/**
 * OLDTOKEN QUESTS - the loyalty system (/panel/quests).
 *
 * Supporter and Super Supporter members earn OldToken for staying with the game:
 *   login-streak   log in to the GAME 7 days in a row; repeats every 7 new days
 *   level-10/25/50 reach that level in the game (once each)
 *   sale-1/10      the first market sale, then 10 sales (once each)
 *   member-3       keep Supporter or Super Supporter for 3 months in a row (every 3 months)
 *
 * Every claim is a `QuestClaim` row whose unique key (user, quest, period)
 * stops the same period from paying twice, even from two tabs at once. The
 * rewards are fixed; the site has no editor for them (0 switches a quest off).
 * Rewards are counted in quarter OldToken: 4 quarters become 1 OldToken.
 */
export const QUEST_IDS = ["login-streak", "level-10", "level-25", "level-50", "sale-1", "sale-10", "member-3"] as const;
export type QuestId = (typeof QUEST_IDS)[number];

/** Default rewards in quarter OldToken (1 = 0.25 OT). */
export const DEFAULT_QUEST_REWARDS: Record<QuestId, number> = {
  "login-streak": 1,
  "level-10": 1,
  "level-25": 2,
  "level-50": 4,
  "sale-1": 1,
  "sale-10": 4,
  "member-3": 4,
};

/** Highest reward the founder can set: 100 OldToken. */
export const MAX_QUEST_REWARD = 400;

const SETTING = "quests.rewards";
const STREAK = 7;
const MEMBER_MONTHS = 3;

type QuestDef = { kind: "streak" | "level" | "sales" | "membership"; target: number; repeatable: boolean };

export const QUESTS: Record<QuestId, QuestDef> = {
  "login-streak": { kind: "streak", target: STREAK, repeatable: true },
  "level-10": { kind: "level", target: 10, repeatable: false },
  "level-25": { kind: "level", target: 25, repeatable: false },
  "level-50": { kind: "level", target: 50, repeatable: false },
  "sale-1": { kind: "sales", target: 1, repeatable: false },
  "sale-10": { kind: "sales", target: 10, repeatable: false },
  "member-3": { kind: "membership", target: MEMBER_MONTHS, repeatable: true },
};

export const isQuestId = (id: string): id is QuestId => (QUEST_IDS as readonly string[]).includes(id);

/** The founder's rewards; a damaged or missing value falls back to the default. */
export const getQuestRewards = cache(async (): Promise<Record<QuestId, number>> => {
  const rewards = { ...DEFAULT_QUEST_REWARDS };
  try {
    const saved = JSON.parse((await getSetting(SETTING)) ?? "{}") as Record<string, unknown>;
    for (const id of QUEST_IDS) {
      const value = saved[id];
      if (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_QUEST_REWARD) rewards[id] = value as number;
    }
  } catch {
    /* defaults */
  }
  return rewards;
});

export async function saveQuestRewards(rewards: Record<QuestId, number>): Promise<boolean> {
  const ok = QUEST_IDS.every((id) => Number.isInteger(rewards[id]) && rewards[id] >= 0 && rewards[id] <= MAX_QUEST_REWARD);
  if (!ok) return false;
  await setSetting(SETTING, JSON.stringify(Object.fromEntries(QUEST_IDS.map((id) => [id, rewards[id]]))));
  return true;
}

export type QuestStatus = {
  id: QuestId;
  kind: QuestDef["kind"];
  target: number;
  progress: number;
  /** Reward in quarter OldToken. */
  reward: number;
  repeatable: boolean;
  /** The period a claim would pay now (null = nothing to claim). */
  period: string | null;
  claimedTimes: number;
  /** A one-time quest that has been claimed. */
  done: boolean;
};

const DAY_MS = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Days of the login streak that is still running (it ends today or yesterday). */
export function runningStreak(days: string[], now = Date.now()): string[] {
  const sorted = [...new Set(days)].sort();
  if (sorted.length === 0) return [];
  const last = sorted[sorted.length - 1];
  if (last !== dayOf(now) && last !== dayOf(now - DAY_MS)) return [];
  const streak = [last];
  for (let i = sorted.length - 2; i >= 0; i--) {
    const expected = dayOf(Date.parse(`${streak[0]}T00:00:00Z`) - DAY_MS);
    if (sorted[i] !== expected) break;
    streak.unshift(sorted[i]);
  }
  return streak;
}

/**
 * Login streak: the days of the running streak after the last claimed period
 * count; the 7th of them is the period a claim pays.
 */
export function streakQuest(days: string[], lastClaimed: string | null, now = Date.now()) {
  const fresh = runningStreak(days, now).filter((d) => !lastClaimed || d > lastClaimed);
  return { progress: Math.min(fresh.length, STREAK), period: fresh.length >= STREAK ? fresh[STREAK - 1] : null };
}

/**
 * Membership months in a row, from the paid plan orders: a purchase made
 * before the previous period ended continues the chain. Every 3 months of a
 * chain is one claimable block, keyed by the chain's first order.
 */
export function membershipBlocks(orders: { id: string; createdAt: Date }[], now = Date.now()) {
  const sorted = [...orders].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const blocks: string[] = [];
  let chainId = "";
  let months = 0;
  let end = 0;
  for (const order of sorted) {
    const at = order.createdAt.getTime();
    if (!chainId || at > end + DAY_MS) {
      chainId = order.id;
      months = 0;
      end = at;
    }
    months += 1;
    end = Math.max(end, at) + PLAN_DAYS * DAY_MS;
    if (months % MEMBER_MONTHS === 0) blocks.push(`${chainId}:${months / MEMBER_MONTHS}`);
  }
  const running = chainId && end + DAY_MS >= now ? months % MEMBER_MONTHS : 0;
  return { blocks, running };
}

/** Every enabled quest with its progress for the account. */
export async function questBoard(user: { id: string; growId: string }, now = Date.now()): Promise<QuestStatus[]> {
  const rewards = await getQuestRewards();
  const since = dayOf(now - 60 * DAY_MS);
  const [claims, peer, days, sales, orders] = await Promise.all([
    db.questClaim.findMany({ where: { userId: user.id }, select: { questId: true, period: true } }),
    gamePeer(user).catch(() => null),
    gameLoginDays(user, since).catch(() => [] as string[]),
    db.marketSale.count({ where: { sellerId: user.id } }),
    db.order.findMany({ where: { userId: user.id, kind: "PLAN", tokens: { lt: 0 } }, select: { id: true, createdAt: true } }),
  ]);
  const claimed = (id: QuestId) => claims.filter((c) => c.questId === id).map((c) => c.period);
  const members = membershipBlocks(orders, now);

  const board: QuestStatus[] = [];
  for (const id of QUEST_IDS) {
    if (rewards[id] <= 0) continue;
    const def = QUESTS[id];
    const periods = claimed(id);
    let progress = 0;
    let period: string | null = null;
    if (def.kind === "streak") {
      const last = periods.length ? [...periods].sort().at(-1)! : null;
      ({ progress, period } = streakQuest(days, last, now));
    } else if (def.kind === "level") {
      progress = Math.min(peer?.level ?? 0, def.target);
      period = progress >= def.target && periods.length === 0 ? "once" : null;
    } else if (def.kind === "sales") {
      progress = Math.min(sales, def.target);
      period = progress >= def.target && periods.length === 0 ? "once" : null;
    } else {
      const open = members.blocks.find((b) => !periods.includes(b)) ?? null;
      // Memberships are permanent since 2026-11-21 (no monthly purchases): only a block earned before stays claimable
      if (!open) continue;
      progress = def.target;
      period = open;
    }
    board.push({
      id,
      kind: def.kind,
      target: def.target,
      progress,
      reward: rewards[id],
      repeatable: def.repeatable,
      period,
      claimedTimes: periods.length,
      done: !def.repeatable && periods.length > 0,
    });
  }
  return board;
}

export type ClaimResult = { ok: true; quarters: number } | { ok: false; reason: "notReady" | "claimed" };

/** Pays a quest that is ready; the unique key makes a second claim of the same period fail. */
export async function claimQuest(user: { id: string; growId: string }, id: QuestId): Promise<ClaimResult> {
  const status = (await questBoard(user)).find((q) => q.id === id);
  if (!status?.period) return { ok: false, reason: "notReady" };
  const { period, reward } = status;
  try {
    await db.$transaction(async (tx) => {
      await tx.questClaim.create({ data: { userId: user.id, questId: id, period, quarters: reward } });
      const after = await tx.user.update({
        where: { id: user.id },
        data: { tokenQuarters: { increment: reward } },
        select: { tokenQuarters: true },
      });
      if (after.tokenQuarters >= 4) {
        const whole = Math.floor(after.tokenQuarters / 4);
        await tx.user.update({
          where: { id: user.id },
          data: { oldTokens: { increment: whole }, tokenQuarters: { decrement: whole * 4 } },
        });
      }
      await tx.activityLog.create({
        data: { userId: user.id, kind: "TOKEN", message: `Quest reward +${reward / 4} OldToken (${id})` },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, reason: "claimed" };
    throw error;
  }
  return { ok: true, quarters: reward };
}
