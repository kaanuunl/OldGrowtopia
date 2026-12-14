import "server-only";
import { db } from "@/lib/db";
import { gamePool } from "@/lib/game-db";
import { isStaff } from "@/lib/roles";
import { supporterTier } from "@/lib/supporter-rules";
import { activePlan, getPlan, planForDeposit } from "@/lib/plans";
import { notify } from "@/lib/notify";

/**
 * SUPPORTER / SUPER SUPPORTER = the membership plans (lib/supporter-rules.ts):
 * the Supporter plan makes a Supporter in the game, the Super Supporter plan
 * a Super Supporter. Since 2026-11-21 they are permanent and come from the
 * OldToken topped up in total (15 / 50 OT, lib/plans.ts). Every staff member
 * is a Super Supporter. The tier is mirrored into the game database (`peer.supporter`);
 * the game adds its own memberships on top (the 1-Year Subscription makes a
 * Super Supporter, the Royal Grow Pass a Supporter) and refreshes an online
 * player within seconds.
 */
/** OldToken the account has topped up (approved top-up requests only). */
export async function depositedTokens(userId: string): Promise<number> {
  const sum = await db.topUpRequest.aggregate({ where: { userId, status: "APPROVED" }, _sum: { tokens: true } });
  return sum._sum.tokens ?? 0;
}

/** The account's status for the panel: the tier and the plan behind it. */
export function supporterStatus(user: { role?: string | null; plan?: string | null; planUntil?: Date | null }) {
  const plan = activePlan(user);
  return { tier: supporterTier(user), staff: isStaff(user.role), plan: plan.id, until: plan.tokens > 0 ? user.planUntil ?? null : null };
}

const RANK: Record<string, number> = { SPROUT: 0, VIP: 1, LEGEND: 2 };

/**
 * Memberships for good: a running plan loses its end date, and an account
 * whose approved top-ups reach 15 / 50 OT becomes a Supporter / Super
 * Supporter without an end. Never lowers anyone. Returns the promoted count.
 */
export async function promoteByDeposits(): Promise<number> {
  await db.user.updateMany({ where: { NOT: { plan: "SPROUT" }, planUntil: { gt: new Date() } }, data: { planUntil: null } });
  const totals = await db.topUpRequest.groupBy({ by: ["userId"], where: { status: "APPROVED" }, _sum: { tokens: true } });
  const target = new Map<string, string>();
  for (const row of totals) {
    const plan = planForDeposit(row._sum.tokens ?? 0);
    if (plan !== "SPROUT") target.set(row.userId, plan);
  }
  if (!target.size) return 0;
  const users = await db.user.findMany({ where: { id: { in: [...target.keys()] } }, select: { id: true, plan: true, planUntil: true } });
  let promoted = 0;
  for (const user of users) {
    const want = target.get(user.id)!;
    if (RANK[want] <= RANK[activePlan(user).id]) continue;
    const done = await db.user.updateMany({ where: { id: user.id, plan: user.plan }, data: { plan: want, planUntil: null } });
    if (done.count !== 1) continue;
    promoted++;
    const name = getPlan(want).name;
    await db.activityLog.create({ data: { userId: user.id, kind: "PLAN", message: `${name} unlocked for good (OldToken top-ups)` } }).catch(() => undefined);
    await notify({
      userId: user.id,
      kind: "SYSTEM",
      title: `${name} unlocked`,
      body: `Your top-ups made you a ${name}, for good.`,
      href: "/panel/plan",
      key: "planUnlocked",
      vars: { plan: name },
    }).catch(() => undefined);
  }
  return promoted;
}

let lastMirror = 0;

/**
 * Writes every account's tier into `peer.supporter`. The bank job calls it
 * every 5 seconds (it runs at most once a minute unless `force`); an approved
 * top-up calls it at once. A game database without the column yet, or one
 * that is down, is left for the next round.
 */
export async function mirrorSupporters(force = false): Promise<number | null> {
  const now = Date.now();
  if (!force && now - lastMirror < 60_000) return null;
  lastMirror = now;
  try {
    await promoteByDeposits();
    const users = await db.user.findMany({ select: { id: true, growIdKey: true, role: true, plan: true, planUntil: true } });
    const pool = gamePool();
    let written = 0;
    for (let i = 0; i < users.length; i += 200) {
      const chunk = users.slice(i, i + 200);
      const params: (string | number)[] = [];
      for (const u of chunk) params.push(u.growIdKey, supporterTier(u)); // @note the membership (permanent since 2026-11-21)
      params.push(...chunk.map((u) => u.growIdKey));
      const [res] = await pool.query(
        `UPDATE peer SET supporter = CASE LOWER(growid) ${chunk.map(() => "WHEN ? THEN ?").join(" ")} ELSE supporter END WHERE LOWER(growid) IN (${chunk.map(() => "?").join(",")})`,
        params,
      );
      written += Number((res as { affectedRows?: number }).affectedRows ?? 0);
    }
    return written;
  } catch {
    lastMirror = 0; // @note try again on the next round
    return null;
  }
}
