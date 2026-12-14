export type PlanId = "SPROUT" | "VIP" | "LEGEND";

/** Fixed purchase rate. Top-ups start at 5 OT; existing balances are unchanged. */
export const EUR_PER_TOKEN = 1;
export const MIN_TOPUP_TOKENS = 5;

export const toEur = (tokens: number) => tokens * EUR_PER_TOKEN;

export type Plan = {
  id: PlanId;
  name: string;
  /** The old monthly price, in OldToken (no longer sold: memberships come from top-ups, see `deposit`) */
  tokens: number;
  /** OldToken topped up in total that unlocks the membership for good (0 = everyone) */
  deposit: number;
  /** Open market listings at once (0 = cannot list) */
  listingLimit: number;
  /** Days of price history visible (0 = none, 3650 = ALL) */
  historyDays: number;
  /** Can see the price market: item prices, movers and price history */
  priceAccess: boolean;
  /** Can take part in the OldToken quests (/panel/quests) */
  quests: boolean;
  /** Can send OldToken to friends who are on the same plan */
  transfers: boolean;
  /** Highlighted in the staff list for support tickets (see /support) */
  prioritySupport: boolean;
  /** The game's Supporter status while the plan runs: 0 none, 1 Supporter, 2 Super Supporter (peer.supporter, lib/supporter.ts) */
  supporterTier: 0 | 1 | 2;
  color: string;
};

/*
  ONLY PRIVILEGES THAT ACTUALLY WORK.

  Every perk below is enforced in code: the listing limit (actions.ts), price
  access and history (items/, market, panel), quests (quests.ts), OldToken
  transfers (transfer-actions.ts) and priority support (ordering of the
  support page). Texts are in the dictionary: `billing.tagline*`, `billing.perk*`.
*/

/**
 * Membership tiers: Free, Supporter and Super Supporter.
 *
 * THE IDS DID NOT CHANGE (`SPROUT`, `VIP`, `LEGEND`): they live in the
 * `User.plan` column in the database. Only the displayed name and the perks
 * changed, so no migration is needed. A paid plan lasts until `planUntil`;
 * after that the account is on Free again (see auth.ts).
 */
export const PLANS: Record<PlanId, Plan> = {
  SPROUT: {
    id: "SPROUT",
    name: "Free",
    tokens: 0,
    deposit: 0,
    supporterTier: 0,
    listingLimit: 0,
    historyDays: 0,
    priceAccess: false,
    quests: false,
    transfers: false,
    prioritySupport: false,
    color: "#8fa39a",
  },
  VIP: {
    id: "VIP",
    name: "Supporter",
    tokens: 2,
    deposit: 15,
    supporterTier: 1,
    listingLimit: 1,
    historyDays: 7,
    priceAccess: true,
    quests: true,
    transfers: false,
    prioritySupport: false,
    color: "#b9ff62",
  },
  LEGEND: {
    id: "LEGEND",
    name: "Super Supporter",
    tokens: 6,
    deposit: 50,
    supporterTier: 2,
    listingLimit: 3,
    historyDays: 3650,
    priceAccess: true,
    quests: true,
    transfers: true,
    prioritySupport: true,
    color: "#7fd8ff",
  },
};

/** Length of one paid membership period (the old monthly plans; kept for the quest history). */
export const PLAN_DAYS = 30;

/*
  MEMBERSHIPS ARE PERMANENT (2026-11-21, the owner's rule): the OldToken an
  account has topped up in total (approved top-ups, real money) unlocks
  Supporter at 15 OT and Super Supporter at 50 OT, for good. Nothing is bought
  and nothing runs out; the plans that were running on that day stayed, without
  an end date. lib/supporter.ts promotes accounts (promoteByDeposits).
*/
export const SUPPORTER_DEPOSIT = 15;
export const SUPER_SUPPORTER_DEPOSIT = 50;

/** The membership a top-up total unlocks. */
export function planForDeposit(deposited: number): PlanId {
  if (deposited >= SUPER_SUPPORTER_DEPOSIT) return "LEGEND";
  if (deposited >= SUPPORTER_DEPOSIT) return "VIP";
  return "SPROUT";
}

/** Priority in the support ordering: higher plan first. */
export const PLAN_RANK: Record<PlanId, number> = { LEGEND: 0, VIP: 1, SPROUT: 2 };

/** Price history range (written the same in the table and in the perks). */
export function historyLabel(plan: Plan): string {
  return plan.historyDays >= 3650 ? "ALL" : plan.historyDays >= 7 ? "1D / 5D / 1W" : "-";
}

/** The plan's perks - with dictionary texts. */
export function planPerks(
  plan: Plan,
  t: { x: (key: string, vars?: Record<string, string | number>) => string },
): string[] {
  const perks = [
    ...(plan.supporterTier === 2 ? [t.x("billing.perkGameSuper")] : plan.supporterTier === 1 ? [t.x("billing.perkGameSupporter")] : []),
    plan.listingLimit > 0 ? t.x("billing.perkListings", { n: plan.listingLimit }) : t.x("billing.perkNoListings"),
    plan.priceAccess
      ? plan.historyDays >= 3650
        ? t.x("billing.perkHistoryAll")
        : t.x("billing.perkHistoryWeek")
      : t.x("billing.perkNoPrices"),
    plan.quests ? t.x("billing.perkQuests") : t.x("billing.perkNoQuests"),
  ];
  if (plan.transfers) perks.push(t.x("billing.perkTransfers"));
  if (plan.prioritySupport) perks.push(t.x("billing.perkSupport"));
  return perks;
}

/** Short description of the plan. */
export function planTagline(plan: Plan, t: { x: (key: string) => string }): string {
  return t.x(`billing.tagline${plan.id}`);
}

export const PLAN_LIST: Plan[] = [PLANS.SPROUT, PLANS.VIP, PLANS.LEGEND];

export function getPlan(id: string | null | undefined): Plan {
  if (id === "VIP" || id === "LEGEND") return PLANS[id];
  return PLANS.SPROUT;
}

/**
 * The plan in force for an account: a paid plan whose period ended counts as
 * Free. (auth.ts also writes the downgrade back to the database.)
 */
export function activePlan(user: { plan?: string | null; planUntil?: Date | null } | null | undefined, now = new Date()): Plan {
  if (!user) return PLANS.SPROUT;
  const plan = getPlan(user.plan);
  if (plan.tokens > 0 && user.planUntil && user.planUntil.getTime() <= now.getTime()) return PLANS.SPROUT;
  return plan;
}

/**
 * OldToken packs - bought with EUR.
 *
 * The packs have no made-up names (like "Merchant's Pouch"): the user wants to
 * see how many tokens they are buying, not a story. The label states the
 * amount directly and reads the same in every language. Prices are not edited
 * from the site; a pack saved earlier in the database still applies.
 */
export type TokenPack = {
  id: string;
  tokens: number;
  bonus: number;
  priceEur: number;
  /** Shown and sold only while enabled. */
  enabled: boolean;
};

export const DEFAULT_TOKEN_PACKS: TokenPack[] = [
  { id: "pack-5", tokens: 5, bonus: 0, priceEur: 5, enabled: true },
  { id: "pack-10", tokens: 10, bonus: 0, priceEur: 10, enabled: true },
  { id: "pack-15", tokens: 15, bonus: 0, priceEur: 15, enabled: true },
  { id: "pack-25", tokens: 25, bonus: 0, priceEur: 25, enabled: true },
  { id: "pack-50", tokens: 50, bonus: 0, priceEur: 50, enabled: true },
  { id: "pack-75", tokens: 75, bonus: 0, priceEur: 75, enabled: true },
  { id: "pack-100", tokens: 100, bonus: 0, priceEur: 100, enabled: true },
  { id: "pack-250", tokens: 250, bonus: 0, priceEur: 250, enabled: true },
  { id: "pack-500", tokens: 500, bonus: 0, priceEur: 500, enabled: true },
];
/** Packs added on 2026-11-22 (owner: "daha fazla paket ekle"): merged once into a saved price list too. */
export const ADDED_TOKEN_PACK_IDS = ["pack-15", "pack-75", "pack-100", "pack-250", "pack-500"];

/** "12 OldToken" - the pack's name in every language. */
export const packLabel = (pack: Pick<TokenPack, "tokens">) => `${pack.tokens} OldToken`;
