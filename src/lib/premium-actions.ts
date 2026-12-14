"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { flushDeliveries } from "@/lib/market";
import { premiumProduct, purchasePremium } from "@/lib/premium";
import { tokenBalance, missingTokens } from "@/lib/tokens";
import { msg } from "@/lib/messages";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import { checkVelocity } from "@/lib/security-signals";
import { premiumLabels } from "@/i18n/premium";
import { getT } from "@/i18n";
import { walletFull } from "@/i18n/wallet";
import type { FormState } from "@/lib/actions";

export async function buyPremiumAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const labels = premiumLabels((await getT()).locale);
  const product = premiumProduct(String(formData.get("product") ?? ""));
  if (!product) return { error: labels.unknown };
  if (Number(formData.get("quoteTokens")) !== product.tokens) return { error: labels.priceChanged };
  if (!user.growId) return { error: labels.noGrowId };

  const paid = await purchasePremium(user, product);
  if (!paid.ok && paid.reason === "full") return { error: walletFull((await getT()).locale) };
  if (!paid.ok) {
    const fresh = await db.user.findUnique({ where: { id: user.id }, select: { oldTokens: true, tokenQuarters: true, tokenCents: true } });
    const have = fresh ? tokenBalance(fresh) : 0;
    return { error: await msg("notEnoughTokens", { need: product.tokens, have, missing: missingTokens(product.tokens, have) }) };
  }
  await flushDeliveries().catch(() => {}); // @note a committed delivery is retried by the minute job
  await recordSiteSecurityEvent({ kind: "PREMIUM_PURCHASE", critical: true, userId: user.id, growId: user.growId, actor: user.growId, detail: `${product.tokens} OT -> ${product.name}` });
  await checkVelocity(user, "EXCHANGE");

  revalidatePath("/market");
  revalidatePath("/panel/store");
  revalidatePath("/panel");
  return { ok: labels.bought.replace("{name}", product.name) };
}
