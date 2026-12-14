/**
 * Verifies memberships, OldToken quests and OldToken transfers.
 *
 *   npm run test:economy
 *
 * Free / Supporter / Super Supporter perks and expiry, the quest progress rules (login
 * streak, levels, sales, membership months), quest claims against the real
 * database (a period pays once, even with two claims at the same moment) and
 * OldToken transfers (Super Supporter friends only, staff to anyone, daily cap, never a
 * negative balance). The test data is deleted.
 */
import { loadEnv } from "./load-env";
loadEnv();

import Module from "node:module";
const originalRequire = Module.prototype.require;
// @ts-ignore - test patch (see scripts/test-game-db.ts)
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate
  return originalRequire.call(this, id, ...rest);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const { PrismaClient } = require("@prisma/client") as typeof import("@prisma/client");
const plans = require("../src/lib/plans") as typeof import("../src/lib/plans");
const membership = require("../src/lib/membership") as typeof import("../src/lib/membership");
const quests = require("../src/lib/quests") as typeof import("../src/lib/quests");
const transfers = require("../src/lib/transfers") as typeof import("../src/lib/transfers");
const { DAILY_TRANSFER_CAP } = require("../src/lib/transfer-config") as typeof import("../src/lib/transfer-config");

const db = new PrismaClient();
const DAY = 86_400_000;
const day = (back: number) => new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
const range = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => day(from - i));

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  [${ok ? "PASS" : "FAIL"}] ${name}${!ok && detail ? ` -> ${detail}` : ""}`);
}

async function main() {
  const { PLANS, activePlan } = plans;
  const past = new Date(Date.now() - DAY);
  const future = new Date(Date.now() + 10 * DAY);

  console.log("Memberships");
  check("names are Free / Supporter / Super Supporter, and the plans are the game's Supporter tiers", PLANS.SPROUT.name === "Free" && PLANS.VIP.name === "Supporter" && PLANS.LEGEND.name === "Super Supporter"
    && PLANS.SPROUT.supporterTier === 0 && PLANS.VIP.supporterTier === 1 && PLANS.LEGEND.supporterTier === 2);
  check("Free: no listings, prices, history or quests", PLANS.SPROUT.listingLimit === 0 && !PLANS.SPROUT.priceAccess && PLANS.SPROUT.historyDays === 0 && !PLANS.SPROUT.quests && !PLANS.SPROUT.transfers);
  check("Supporter: 1 listing, 7 days of history, quests, no transfers", PLANS.VIP.listingLimit === 1 && PLANS.VIP.priceAccess && PLANS.VIP.historyDays === 7 && PLANS.VIP.quests && !PLANS.VIP.transfers);
  check("Super Supporter: 3 listings, all history, quests, transfers", PLANS.LEGEND.listingLimit === 3 && PLANS.LEGEND.historyDays >= 3650 && PLANS.LEGEND.quests && PLANS.LEGEND.transfers);
  check("an expired paid plan counts as Free", activePlan({ plan: "VIP", planUntil: past }).id === "SPROUT");
  check("a running paid plan stays", activePlan({ plan: "LEGEND", planUntil: future }).id === "LEGEND");
  check("a plan given without an end date stays", activePlan({ plan: "LEGEND", planUntil: null }).id === "LEGEND");
  check("top-ups unlock for good: 15 OT Supporter, 50 OT Super Supporter", plans.planForDeposit(14) === "SPROUT" && plans.planForDeposit(15) === "VIP" && plans.planForDeposit(49) === "VIP" && plans.planForDeposit(50) === "LEGEND"
    && PLANS.VIP.deposit === 15 && PLANS.LEGEND.deposit === 50);
  check("Free cannot see prices", !membership.canSeePrices({ role: "PLAYER", plan: "SPROUT" }));
  check("Supporter sees prices for 7 days", membership.canSeePrices({ role: "PLAYER", plan: "VIP", planUntil: future }) && membership.historyDaysFor({ role: "PLAYER", plan: "VIP", planUntil: future }) === 7);
  check("staff see all prices on any plan", membership.canSeePrices({ role: "ADMIN", plan: "SPROUT" }) && membership.historyDaysFor({ role: "ADMIN", plan: "SPROUT" }) >= 3650);
  check("quests: Supporter yes, Free no", membership.canDoQuests({ plan: "VIP", planUntil: future }) && !membership.canDoQuests({ plan: "SPROUT" }));
  check("transfers: staff to anyone", membership.transferRule({ role: "DEVELOPER", plan: "SPROUT" }) === "ANYONE");
  check("transfers: Super Supporter to plan friends", membership.transferRule({ role: "PLAYER", plan: "LEGEND", planUntil: future }) === "PLAN_FRIENDS");
  check("transfers: Supporter and expired Super Supporter cannot", membership.transferRule({ role: "PLAYER", plan: "VIP", planUntil: future }) === null && membership.transferRule({ role: "PLAYER", plan: "LEGEND", planUntil: past }) === null);

  console.log("\nQuest rules");
  check("7 days ending today complete the streak", quests.streakQuest(range(6, 0), null).period === day(0));
  check("7 days ending yesterday complete it too", quests.streakQuest(range(7, 1), null).period === day(1));
  check("a claimed week needs 7 new days", quests.streakQuest(range(6, 0), day(0)).progress === 0);
  check("a streak that ended days ago counts nothing", quests.streakQuest(range(10, 4), null).progress === 0);
  check("a gap restarts the streak", quests.streakQuest([day(12), day(11), ...range(5, 0)], null).progress === 6);
  check("8 straight days: the 7th one is the period", quests.streakQuest(range(8, 1), null).period === day(2));
  const orders = (gaps: number[]) => gaps.map((back, i) => ({ id: `o${i}`, createdAt: new Date(Date.now() - back * DAY) }));
  check("3 renewals in a row make one membership block", quests.membershipBlocks(orders([60, 31, 2])).blocks.length === 1);
  check("a gap between periods restarts the months", quests.membershipBlocks(orders([100, 69, 2])).blocks.length === 0);
  check("6 months in a row make two blocks", quests.membershipBlocks(orders([150, 120, 90, 60, 30, 1])).blocks.length === 2);

  const suffix = Date.now().toString(36);
  const ids: string[] = [];
  const make = async (name: string, data: Record<string, unknown>) => {
    const user = await db.user.create({ data: { growId: `${name}${suffix}`, growIdKey: `${name}${suffix}`.toLowerCase(), password: "x", ...data } });
    ids.push(user.id);
    return user;
  };
  const rewardsBefore = await db.appSetting.findUnique({ where: { key: "quests.rewards" } });

  try {
    console.log("\nQuest claims (database)");
    const member = await make("Qst", { plan: "VIP", planUntil: future });
    let board = await quests.questBoard(member);
    check("no sale yet: the sale quest is not ready", board.find((q) => q.id === "sale-1")?.period === null);
    await db.marketSale.create({ data: { listingId: "test", sellerId: member.id, buyerId: member.id, itemId: 2, amount: 1, priceWl: 5 } });
    board = await quests.questBoard(member);
    check("after a sale it is ready", board.find((q) => q.id === "sale-1")?.period === "once");
    const both = await Promise.all([quests.claimQuest(member, "sale-1"), quests.claimQuest(member, "sale-1")]);
    check("two claims at once pay exactly once", both.filter((r) => r.ok).length === 1, JSON.stringify(both));
    const reward = (await quests.getQuestRewards())["sale-1"];
    let fresh = await db.user.findUniqueOrThrow({ where: { id: member.id } });
    check("the reward landed as quarters", fresh.tokenQuarters === reward && fresh.oldTokens === 0, `${fresh.oldTokens}+${fresh.tokenQuarters}/4`);
    check("a one-time quest shows as done", (await quests.questBoard(member)).find((q) => q.id === "sale-1")?.done === true);
    check("claiming it again is refused", !(await quests.claimQuest(member, "sale-1")).ok);

    for (const back of [60, 31, 2]) {
      await db.order.create({ data: { userId: member.id, kind: "PLAN", label: "Supporter - 1 month", tokens: -2, amountEur: 10, createdAt: new Date(Date.now() - back * DAY) } });
    }
    const memberClaim = await quests.claimQuest(member, "member-3");
    fresh = await db.user.findUniqueOrThrow({ where: { id: member.id } });
    const total = reward + (memberClaim.ok ? memberClaim.quarters : 0);
    check("3 months in a row pay the loyalty quest", memberClaim.ok);
    check("4 quarters turn into a whole OldToken", fresh.oldTokens === Math.floor(total / 4) && fresh.tokenQuarters === total % 4, `${fresh.oldTokens}+${fresh.tokenQuarters}/4`);
    check("without an earned block the monthly quest is hidden (memberships are permanent now)", !(await quests.questBoard(member)).some((q) => q.id === "member-3"));

    await quests.saveQuestRewards({ ...(await quests.getQuestRewards()), "sale-10": 0 });
    check("a quest with reward 0 is switched off", !(await quests.questBoard(member)).some((q) => q.id === "sale-10"));
    check("a reward above 100 OT is refused", !(await quests.saveQuestRewards({ ...quests.DEFAULT_QUEST_REWARDS, "level-10": 401 })));

    console.log("\nMembership expiry");
    const expired = await make("Exp", { plan: "LEGEND", planUntil: past });
    await membership.endExpiredPlans();
    const after = await db.user.findUniqueOrThrow({ where: { id: expired.id } });
    check("an expired plan is written back to Free", after.plan === "SPROUT" && after.planUntil === null, `${after.plan} ${after.planUntil}`);
    check("the member is told", (await db.notification.count({ where: { userId: expired.id, key: "planEnded" } })) === 1);

    console.log("\nOldToken transfers");
    const sender = await make("Snd", { plan: "LEGEND", planUntil: future, oldTokens: 10 });
    const friend = await make("Frd", { plan: "LEGEND", planUntil: future });
    const stranger = await make("Str", { plan: "LEGEND", planUntil: future });
    const plusFriend = await make("Pls", { plan: "VIP", planUntil: future });
    const staff = await make("Stf", { role: "ADMIN", oldTokens: 5 });
    const outsider = await make("Out", {});
    const friendsOf = async () => new Set([friend.growIdKey, plusFriend.growIdKey]);

    const sent = await transfers.transferTokens(sender, friend.growId, 3, friendsOf);
    const balances = async () => (await db.user.findMany({ where: { id: { in: [sender.id, friend.id] } }, select: { id: true, oldTokens: true } })).reduce<Record<string, number>>((m, u) => ({ ...m, [u.id]: u.oldTokens }), {});
    let b = await balances();
    check("Super Supporter sends to an Super Supporter friend", sent.ok && b[sender.id] === 7 && b[friend.id] === 3, JSON.stringify({ sent, b }));
    check("the transfer is recorded", (await db.tokenTransfer.count({ where: { fromId: sender.id, toId: friend.id, amount: 3 } })) === 1);
    check("not to an Super Supporter player who is not a friend", (await transfers.transferTokens(sender, stranger.growId, 1, friendsOf)).ok === false);
    const plus = await transfers.transferTokens(sender, plusFriend.growId, 1, friendsOf);
    check("not to a friend on Supporter", !plus.ok && plus.reason === "recipientPlan");
    const self = await transfers.transferTokens(sender, sender.growId, 1, friendsOf);
    check("not to yourself", !self.ok && self.reason === "self");
    check("not zero or a fraction", !(await transfers.transferTokens(sender, friend.growId, 0, friendsOf)).ok && !(await transfers.transferTokens(sender, friend.growId, 1.5, friendsOf)).ok);
    const tooMuch = await transfers.transferTokens(sender, friend.growId, 8, friendsOf);
    b = await balances();
    check("not more than the balance", !tooMuch.ok && tooMuch.reason === "balance" && b[sender.id] === 7);
    const cap = await transfers.transferTokens(sender, friend.growId, DAILY_TRANSFER_CAP, friendsOf);
    check(`at most ${DAILY_TRANSFER_CAP} OldToken in 24 hours`, !cap.ok && cap.reason === "dailyCap");
    const racing = await Promise.all([transfers.transferTokens(sender, friend.growId, 5, friendsOf), transfers.transferTokens(sender, friend.growId, 5, friendsOf)]);
    b = await balances();
    check("two transfers at once never overspend", racing.filter((r) => r.ok).length === 1 && b[sender.id] === 2 && b[friend.id] === 8, JSON.stringify(b));
    const plusSender = await transfers.transferTokens(plusFriend, friend.growId, 1, friendsOf);
    check("Supporter members cannot send", !plusSender.ok && plusSender.reason === "locked");
    const fromStaff = await transfers.transferTokens(staff, outsider.growId, 5, async () => new Set());
    const outsiderAfter = await db.user.findUniqueOrThrow({ where: { id: outsider.id } });
    check("staff send to any player", fromStaff.ok && outsiderAfter.oldTokens === 5);
    const unknown = await transfers.transferTokens(staff, `nobody${suffix}`, 1, async () => new Set());
    check("an unknown GrowID is refused", !unknown.ok && unknown.reason === "noRecipient");
  } finally {
    await db.marketSale.deleteMany({ where: { sellerId: { in: ids } } });
    await db.tokenTransfer.deleteMany({ where: { OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] } });
    await db.questClaim.deleteMany({ where: { userId: { in: ids } } });
    await db.order.deleteMany({ where: { userId: { in: ids } } });
    await db.activityLog.deleteMany({ where: { userId: { in: ids } } });
    await db.notification.deleteMany({ where: { userId: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    await db.appSetting.deleteMany({ where: { key: "quests.rewards" } });
    if (rewardsBefore) await db.appSetting.create({ data: rewardsBefore });
  }

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  await db.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error(error);
  await db.$disconnect();
  process.exit(1);
});
