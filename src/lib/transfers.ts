import { tokenBalance } from "@/lib/tokens";
import "server-only";
import { db } from "@/lib/db";
import { credit, runLedger, spend } from "@/lib/ledger";
import { activePlan } from "@/lib/plans";
import { transferRule } from "@/lib/membership";
import { gamePeer } from "@/lib/game-db";
import { gameFriends } from "@/lib/game-social";
import { DAILY_TRANSFER_CAP } from "@/lib/transfer-config";

/**
 * Sending OldToken to another account.
 *
 *   staff  -> any player
 *   Super Supporter  -> a friend (in-game friends list) who is on Super Supporter too,
 *             at most DAILY_TRANSFER_CAP OldToken in 24 hours
 *
 * Whole tokens only; the sender pays from their own balance, so no token is
 * created. Debit, credit and the record are one transaction (ledger.ts):
 * two requests at once cannot spend the same token twice.
 */
export type Sender = { id: string; growId: string; role: string; plan: string; planUntil: Date | null };

export type TransferResult =
  | { ok: true; recipient: string; rule: "ANYONE" | "PLAN_FRIENDS" }
  | { ok: false; reason: "locked" | "amount" | "noRecipient" | "self" | "recipientPlan" | "notFriend" | "dailyCap" | "balance"; name?: string; left?: number; have?: number };

/** In-game friends of an account (lower-case GrowIDs). */
async function gameFriendNames(user: { id: string; growId: string }): Promise<Set<string>> {
  const peer = await gamePeer(user).catch(() => null);
  const friends = peer ? await gameFriends(peer.uid).catch(() => []) : [];
  return new Set(friends.map((f) => f.growId.toLowerCase()));
}

export async function transferTokens(
  sender: Sender,
  to: string,
  amount: number,
  friendsOf: (user: { id: string; growId: string }) => Promise<Set<string>> = gameFriendNames,
): Promise<TransferResult> {
  const rule = transferRule(sender);
  if (!rule) return { ok: false, reason: "locked" };
  if (!Number.isInteger(amount) || amount < 1 || amount > 100_000) return { ok: false, reason: "amount" };

  const name = to.trim().slice(0, 32);
  const recipient = name
    ? await db.user.findUnique({
        where: { growIdKey: name.toLowerCase() },
        select: { id: true, growId: true, role: true, plan: true, planUntil: true, banned: true },
      })
    : null;
  if (!recipient || recipient.banned) return { ok: false, reason: "noRecipient", name };
  if (recipient.id === sender.id) return { ok: false, reason: "self" };

  if (rule === "PLAN_FRIENDS") {
    if (!activePlan(recipient).transfers) return { ok: false, reason: "recipientPlan", name: recipient.growId };
    if (!(await friendsOf(sender)).has(recipient.growId.toLowerCase())) return { ok: false, reason: "notFriend", name: recipient.growId };
    const since = new Date(Date.now() - 86_400_000);
    const sent = (await db.tokenTransfer.aggregate({ where: { fromId: sender.id, createdAt: { gte: since } }, _sum: { amount: true } }))._sum.amount ?? 0;
    if (sent + amount > DAILY_TRANSFER_CAP) return { ok: false, reason: "dailyCap", left: Math.max(DAILY_TRANSFER_CAP - sent, 0) };
  }

  const moved = await runLedger(() =>
    db.$transaction(async (tx) => {
      await spend(tx, sender.id, "oldTokens", amount);
      await credit(tx, recipient.id, "oldTokens", amount);
      await tx.tokenTransfer.create({ data: { fromId: sender.id, toId: recipient.id, amount } });
      await tx.activityLog.create({ data: { userId: sender.id, kind: "TOKEN", message: `Sent ${amount} OldToken to ${recipient.growId}` } });
      await tx.activityLog.create({ data: { userId: recipient.id, kind: "TOKEN", message: `Received ${amount} OldToken from ${sender.growId}` } });
    }),
  );
  if (!moved.ok) {
    const fresh = await db.user.findUnique({ where: { id: sender.id }, select: { oldTokens: true, tokenQuarters: true, tokenCents: true } });
    return { ok: false, reason: "balance", have: (fresh ? tokenBalance(fresh) : 0) };
  }
  return { ok: true, recipient: recipient.growId, rule };
}
