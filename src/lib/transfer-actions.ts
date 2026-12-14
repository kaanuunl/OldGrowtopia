"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { msg } from "@/lib/messages";
import { notify } from "@/lib/notify";
import { db } from "@/lib/db";
import { intField } from "@/lib/form-values";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import { reportForged } from "@/lib/security-signals";
import { transferTokens } from "@/lib/transfers";
import { DAILY_TRANSFER_CAP } from "@/lib/transfer-config";
import type { FormState } from "@/lib/actions";

/** "Send OldToken" on the friends page; the rules live in transfers.ts. */
export async function sendTokensAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();

  const amountField = intField(formData.get("amount"));
  if (!amountField.ok && amountField.forged) await reportForged(user, "sendTokensAction", `amount: ${amountField.reason}`);
  const amount = amountField.ok ? amountField.value : NaN;

  const limited = rateLimit(`transfer:${user.id}`, LIMITS.tokenTransfer.limit, LIMITS.tokenTransfer.windowMs, LIMITS.tokenTransfer.blockMs);
  if (!limited.ok) return { error: await msg("transferThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }) };

  const result = await transferTokens(user, String(formData.get("to") ?? ""), amount);
  if (!result.ok) {
    switch (result.reason) {
      case "locked":
        return { error: await msg("transferLocked") };
      case "amount":
        return { error: await msg("transferAmount") };
      case "noRecipient":
        return { error: await msg("transferNoRecipient", { name: result.name ?? "" }) };
      case "self":
        return { error: await msg("transferSelf") };
      case "recipientPlan":
        return { error: await msg("transferRecipientPlan", { name: result.name ?? "" }) };
      case "notFriend":
        return { error: await msg("transferNotFriend", { name: result.name ?? "" }) };
      case "dailyCap":
        return { error: await msg("transferDailyCap", { n: DAILY_TRANSFER_CAP, left: result.left ?? 0 }) };
      case "balance":
        return { error: await msg("notEnoughTokens", { need: amount, have: result.have ?? 0, missing: Math.max(amount - (result.have ?? 0), 0) }) };
    }
  }

  await recordSiteSecurityEvent({
    kind: "TOKEN_TRANSFER",
    critical: true,
    userId: user.id,
    growId: user.growId,
    actor: user.growId,
    detail: `${amount} OldToken -> ${result.recipient} (${result.rule === "ANYONE" ? "staff" : "Super Supporter friend"})`,
  });
  const recipient = await db.user.findUnique({ where: { growIdKey: result.recipient.toLowerCase() }, select: { id: true } });
  if (recipient) {
    await notify({
      userId: recipient.id,
      kind: "TOPUP",
      title: "OldToken received",
      body: `${user.growId} sent you ${amount} OldToken.`,
      href: "/panel/store",
      key: "tokensReceived",
      vars: { name: user.growId, n: amount },
    });
  }
  revalidatePath("/panel/store");
  revalidatePath("/panel");
  return { ok: await msg("transferDone", { n: amount, name: result.recipient }) };
}
