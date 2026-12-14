import "server-only";
import { db } from "@/lib/db";
import { notify } from "@/lib/notify";
import { activePlan, getPlan, type Plan } from "@/lib/plans";
import { isStaff } from "@/lib/roles";
import { mirrorSupporters } from "@/lib/supporter";

/**
 * Membership rules in one place.
 *
 * Staff keep full price access (they moderate prices) whatever their plan;
 * listing limits, quests and plan transfers follow the plan for everyone.
 */
type Member = { role?: string | null; plan?: string | null; planUntil?: Date | null };

/** Can see the price market: item prices, movers, price history. */
export const canSeePrices = (user: Member | null | undefined) =>
  !!user && (isStaff(user.role) || activePlan(user).priceAccess);

/** Days of price history the account may open (0 = none). */
export function historyDaysFor(user: Member | null | undefined): number {
  if (!user) return 0;
  return isStaff(user.role) ? 3650 : activePlan(user).historyDays;
}

/** Can take part in the OldToken quests. */
export const canDoQuests = (user: Member | null | undefined) => !!user && activePlan(user).quests;

/**
 * Who may send OldToken: staff to any player, Super Supporter members to friends who
 * are Super Supporter too.
 */
export function transferRule(user: Member | null | undefined): "ANYONE" | "PLAN_FRIENDS" | null {
  if (!user) return null;
  if (isStaff(user.role)) return "ANYONE";
  return activePlan(user).transfers ? "PLAN_FRIENDS" : null;
}

/** Writes the end of an expired paid plan (once: the update is conditional). */
export async function endExpiredPlan(userId: string, planId: string | null): Promise<void> {
  const ended = await db.user.updateMany({
    where: { id: userId, planUntil: { lte: new Date() }, NOT: { plan: "SPROUT" } },
    data: { plan: "SPROUT", planUntil: null },
  });
  if (ended.count !== 1) return;
  await mirrorSupporters(true); // @note the game's Supporter status ends with the plan
  const plan: Plan = getPlan(planId);
  await db.activityLog
    .create({ data: { userId, kind: "PLAN", message: `${plan.name} membership ended` } })
    .catch(() => undefined);
  await notify({
    userId,
    kind: "SYSTEM",
    title: "Membership ended",
    body: `Your ${plan.name} membership ended. Renew it on the membership page.`,
    href: "/panel/plan",
    key: "planEnded",
    vars: { plan: plan.name },
  });
}

/** Minute cron: ends the paid plans of accounts that did not log in. */
export async function endExpiredPlans(): Promise<number> {
  const expired = await db.user.findMany({
    where: { planUntil: { lte: new Date() }, NOT: { plan: "SPROUT" } },
    select: { id: true, plan: true },
    take: 200,
  });
  for (const user of expired) await endExpiredPlan(user.id, user.plan);
  return expired.length;
}
