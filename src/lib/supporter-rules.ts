import { isStaff } from "./roles"; // @note relative: the roles test imports this file directly
import { activePlan } from "./plans";

/**
 * SUPPORTER / SUPER SUPPORTER = the website's membership plans (2026-11-10).
 *
 *   Supporter plan        -> Supporter in the game       (the big name and wrench, recycling for gems, cheaper broadcasts, more skin colours)
 *   Super Supporter plan  -> Super Supporter in the game (+ /warp, the cheapest broadcasts, every supporter skin)
 *
 * Permanent since 2026-11-21: approved OldToken top-ups of 15 / 50 OT in total
 * unlock them (lib/plans.ts, supporter.ts promoteByDeposits); the monthly plans
 * that were running then stayed without an end. Staff are always Super Supporters.
 */
export type SupporterTier = 0 | 1 | 2;

type Member = { role?: string | null; plan?: string | null; planUntil?: Date | null };

export function supporterTier(user: Member | null | undefined): SupporterTier {
  if (!user) return 0;
  if (isStaff(user.role)) return 2;
  return activePlan(user).supporterTier;
}
