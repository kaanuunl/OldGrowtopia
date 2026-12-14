"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { purchaseCurrency } from "@/lib/currency-purchase";
import { tokenBalance, parseTokens, missingTokens } from "@/lib/tokens";
import { flushDeliveries } from "@/lib/market";
import { msg } from "@/lib/messages";
import { requireUser } from "@/lib/auth";
import { notify } from "@/lib/notify";
import { packEffect, customExchangePack } from "@/lib/exchange-config";
import { findExchangePack } from "@/lib/store-config";
import type { FormState } from "@/lib/actions";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import { checkVelocity } from "@/lib/security-signals";
import { economyLabels } from "@/i18n/economy";
import { getT } from "@/i18n";
import { walletFull } from "@/i18n/wallet";

/** Spend OldToken atomically; gem purchases enter the durable delivery outbox. */
export async function buyCurrencyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const packId = String(formData.get("packId") ?? "");

  // Only an enabled pack of the founder's price list can be bought
  const pack = packId === "custom"
    ? customExchangePack(String(formData.get("kind") ?? ""), parseTokens(formData.get("tokens")))
    : await findExchangePack(packId);
  if (!pack) {
    // Removed/disabled packs also occur in legitimate tabs opened before a price change.
    return { error: packId === "custom" ? economyLabels((await getT()).locale).invalid : await msg("packInvalid") };
  }

  if (packId !== "custom" && parseTokens(formData.get("quoteTokens")) !== pack.tokens) {
    return { error: await msg("packInvalid") };
  }
  const effect = packEffect(pack);
  const paid = await purchaseCurrency(user, pack);
  if (!paid.ok && paid.reason === "full") return { error: walletFull((await getT()).locale) };
  if (!paid.ok) {
    const fresh = await db.user.findUnique({ where: { id: user.id }, select: { oldTokens: true, tokenQuarters: true, tokenCents: true } });
    const have = fresh ? tokenBalance(fresh) : 0;
    return { error: await msg("notEnoughTokens", { need: pack.tokens, have, missing: missingTokens(pack.tokens, have) }) };
  }
  // A transport failure leaves the committed outbox row for the minute job to retry.
  if (effect.gems) await flushDeliveries().catch(() => {});

  await recordSiteSecurityEvent({ kind: "EXCHANGE_PURCHASE", critical: true, userId: user.id, growId: user.growId, actor: user.growId, detail: effect.worldLocks > 0 ? `${pack.tokens} OT -> ${effect.worldLocks} WL` : `${pack.tokens} OT -> ${effect.gems} gems` });

  await checkVelocity(user, "EXCHANGE");

  await notify({
    userId: user.id,
    kind: "TRADE",
    title: "In-game balance added",
    body:
      effect.worldLocks > 0
        ? `${effect.worldLocks} World Locks added to your account.`
        : `${effect.gems} Gems queued for in-game delivery.`,
    href: "/panel/market",
    key: effect.worldLocks > 0 ? "exchangeWl" : undefined,
    vars: { n: effect.worldLocks > 0 ? effect.worldLocks : effect.gems },
  });

  revalidatePath("/market");
  revalidatePath("/panel/market");
  revalidatePath("/panel/store");
  revalidatePath("/panel");

  return {
    ok:
      effect.worldLocks > 0
        ? await msg("exchangeWlDone", { n: effect.worldLocks })
        : economyLabels((await getT()).locale).pending,
  };
}
