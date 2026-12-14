"use server";

import { tokenBalance } from "@/lib/tokens";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { msg } from "@/lib/messages";
import { requireUser } from "@/lib/auth";
import { LedgerAbort, credit, decide, runLedger, spend } from "@/lib/ledger";
import { isDeveloper } from "@/lib/roles";
import { EUR_PER_TOKEN } from "@/lib/plans";
import { rateLimit, LIMITS } from "@/lib/rate-limit";
import { notify, notifyFounder } from "@/lib/notify";
import {
  MAX_PENDING_PAYOUTS,
  MIN_PAYOUT_TOKENS,
  SETTING_RECEIVE_ADDRESS,
  SETTING_RECEIVE_NETWORK,
  looksLikeAddress,
  quotePayout,
} from "@/lib/payout-config";
import type { FormState } from "@/lib/actions";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import { checkVelocity, reportEscalation, reportForged } from "@/lib/security-signals";
import { intField } from "@/lib/form-values";
import { methodKey, methodLabel, pairOk, validAddress, type CryptoMethod } from "@/lib/crypto-config";
import { getCryptoMethods, saveCryptoMethods } from "@/lib/crypto-settings";

/**
 * OldToken withdrawal and payment flow.
 *
 * IMPORTANT: the system is not connected to any crypto network. The founder
 * sends the payment by hand and marks it from the panel; the records here are
 * the history of those decisions. Nowhere is there an automatic check that
 * says "payment verified".
 */

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

/** The address and network the founder receives payments at. */
export async function readReceiveInfo() {
  // The payment address is shown only to signed-in users (shop) and the founder
  await requireUser();
  const rows = await db.appSetting
    .findMany({ where: { key: { in: [SETTING_RECEIVE_ADDRESS, SETTING_RECEIVE_NETWORK] } } })
    .catch(() => []);

  return {
    address: rows.find((r) => r.key === SETTING_RECEIVE_ADDRESS)?.value ?? "",
    network: rows.find((r) => r.key === SETTING_RECEIVE_NETWORK)?.value ?? "",
  };
}

/** The founder sets the address they receive payments at. */
export async function setReceiveInfoAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser();
  if (!isDeveloper(actor.role)) {
    await reportEscalation(actor, "setReceiveInfoAction", "founder");
    return { error: await msg("payoutAddressFounderOnly") };
  }

  const address = String(formData.get("address") ?? "").trim();
  const network = String(formData.get("network") ?? "").trim().slice(0, 40);

  if (address && !looksLikeAddress(address)) return { error: await msg("addressInvalid") };

  for (const [key, value] of [
    [SETTING_RECEIVE_ADDRESS, address],
    [SETTING_RECEIVE_NETWORK, network],
  ] as const) {
    await db.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  // Where players send money is security-critical: every change is audited
  await recordSiteSecurityEvent({
    kind: "PAYMENT_ADDRESS_CHANGED",
    critical: true,
    userId: actor.id,
    growId: actor.growId,
    actor: actor.growId,
    detail: `Receiving address set to ${address || "(empty)"} on ${network || "(no network)"}`,
  });

  revalidatePath("/panel/admin");
  revalidatePath("/panel/store");
  return { ok: await msg("payoutAddressUpdated") };
}

/** The founder's crypto list: per coin/network, open for top-ups (with their address) and/or withdrawals. */
export async function setCryptoMethodsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser();
  if (!isDeveloper(actor.role)) {
    await reportEscalation(actor, "setCryptoMethodsAction", "founder");
    return { error: await msg("payoutAddressFounderOnly") };
  }
  const before = await getCryptoMethods();
  const next: CryptoMethod[] = [];
  for (const m of before) {
    const key = methodKey(m.coin, m.network);
    const address = String(formData.get(`addr:${key}`) ?? "").trim().slice(0, 120);
    const deposit = formData.get(`dep:${key}`) === "on";
    const withdraw = formData.get(`wd:${key}`) === "on";
    if (address && !validAddress(m.network, address)) return { error: `${methodLabel(m.coin, m.network)}: ${await msg("addressInvalid")}` };
    if (deposit && !address) return { error: `${methodLabel(m.coin, m.network)}: ${await msg("addressInvalid")}` };
    next.push({ ...m, address, deposit, withdraw });
  }
  await saveCryptoMethods(next);
  // Where players send money is security-critical: every change of an address is audited
  const changed = next.filter((m, i) => m.address !== before[i].address || m.deposit !== before[i].deposit);
  if (changed.length) {
    await recordSiteSecurityEvent({
      kind: "PAYMENT_ADDRESS_CHANGED",
      critical: true,
      userId: actor.id,
      growId: actor.growId,
      actor: actor.growId,
      detail: changed.map((m) => `${methodLabel(m.coin, m.network)}: ${m.deposit ? m.address : "(closed)"}`).join("; ").slice(0, 900),
    });
  }
  revalidatePath("/panel/admin/payments");
  revalidatePath("/panel/store");
  revalidatePath("/panel/cart");
  return { ok: await msg("payoutAddressUpdated") };
}

/* ------------------------------------------------------------------ */
/* User: withdrawal request                                            */
/* ------------------------------------------------------------------ */

export async function requestPayoutAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();

  const limited = rateLimit(
    `payout:${user.id}`,
    LIMITS.topUp.limit,
    LIMITS.topUp.windowMs,
    LIMITS.topUp.blockMs,
  );
  if (!limited.ok) {
    return {
      error: await msg("payoutThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }),
    };
  }

  const tokensField = intField(formData.get("tokens"));
  if (!tokensField.ok && tokensField.forged) {
    await reportForged(user, "requestPayoutAction", `tokens: ${tokensField.reason}`);
    return { error: await msg("payoutMin", { n: MIN_PAYOUT_TOKENS }) };
  }
  const tokens = tokensField.ok ? tokensField.value : 0;
  const address = String(formData.get("address") ?? "").trim();
  const coin = String(formData.get("coin") ?? "");
  const network = String(formData.get("network") ?? "");

  if (tokens < MIN_PAYOUT_TOKENS) {
    return { error: await msg("payoutMin", { n: MIN_PAYOUT_TOKENS }) };
  }
  // The coin/network must be open for withdrawals and the address must fit that network
  const method = (await getCryptoMethods()).find((m) => m.coin === coin && m.network === network && m.withdraw);
  if (!pairOk(coin, network) || !method) return { error: await msg("walletInvalid") };
  if (!looksLikeAddress(address) || !validAddress(method.network, address)) return { error: await msg("walletInvalid") };

  const pending = await db.payout.count({ where: { userId: user.id, status: "PENDING" } });
  if (pending >= MAX_PENDING_PAYOUTS) {
    return { error: await msg("payoutPending") };
  }

  const quote = quotePayout(tokens, EUR_PER_TOKEN);

  /*
    The balance is deducted at request time and in a SINGLE statement (see ledger.ts):
    two requests arriving at the same time cannot withdraw the same token twice. The pending limit is
    re-checked after that first write, inside the transaction, so two tabs
    cannot both pass the check above.
  */
  const result = await runLedger(() =>
    db.$transaction(async (tx) => {
      await spend(tx, user.id, "oldTokens", tokens);
      const open = await tx.payout.count({ where: { userId: user.id, status: "PENDING" } });
      if (open >= MAX_PENDING_PAYOUTS) throw new LedgerAbort("decided");
      await tx.user.update({ where: { id: user.id }, data: { cryptoAddress: address, cryptoCoin: method.coin, cryptoNetwork: method.network } });
      return tx.payout.create({
        data: {
          userId: user.id,
          tokens,
          feePercent: quote.feePercent,
          netEur: quote.netEur,
          address,
          coin: method.coin,
          network: method.network,
        },
      });
    }),
  );

  if (!result.ok) {
    if (result.reason === "decided") return { error: await msg("payoutPending") };
    const fresh = await db.user.findUnique({ where: { id: user.id }, select: { oldTokens: true, tokenQuarters: true, tokenCents: true } });
    return { error: await msg("payoutNotEnough", { need: tokens, have: (fresh ? tokenBalance(fresh) : 0) }) };
  }
  const payout = result.value;
  await recordSiteSecurityEvent({
    kind: "PAYOUT_REQUEST",
    critical: true,
    userId: user.id,
    growId: user.growId,
    actor: user.growId,
    detail: `Request ${payout.id}; ${tokens} OldToken -> ${quote.netEur} EUR to ${address}`,
  });
  await checkVelocity(user, "PAYOUT");

  await notifyFounder({
    kind: "TOPUP",
    title: "New withdrawal request",
    body: `${user.growId}: ${tokens} OldToken -> ${quote.netEur} EUR`,
    href: "/panel/admin",
    key: "payoutRequest",
    vars: { growId: user.growId, n: tokens, eur: quote.netEur },
  });

  await notify({
    userId: user.id,
    kind: "TOPUP",
    title: "Withdrawal request received",
    body: `${tokens} OldToken · ${quote.netEur} EUR - awaiting approval.`,
    href: "/panel/store",
    key: "payoutReceived",
    vars: { n: tokens, eur: quote.netEur },
  });

  revalidatePath("/panel/store");
  revalidatePath("/panel");

  return {
    ok: await msg("payoutCreated", { id: payout.id.slice(0, 8) }),
  };
}

/* ------------------------------------------------------------------ */
/* Founder: deciding on a withdrawal                                   */
/* ------------------------------------------------------------------ */

export async function decidePayoutAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser();
  if (!isDeveloper(actor.role)) {
    await reportEscalation(actor, "decidePayoutAction", "founder");
    return { error: await msg("payoutFounderOnly") };
  }

  const id = String(formData.get("id") ?? "").slice(0, 64);
  const paid = String(formData.get("paid") ?? "") === "1";
  const reference = String(formData.get("reference") ?? "").slice(0, 200);

  const payout = await db.payout.findUnique({
    where: { id },
    include: { user: { select: { id: true, growId: true } } },
  });

  if (!payout) return { error: await msg("payoutNotFound") };
  if (payout.status !== "PENDING") return { error: await msg("payoutDecided") };

  if (!paid) {
    // On rejection the token is given back: it was deducted when the request was opened.
    // The decision and the refund are in a single transaction; a second click does not repeat the refund.
    const rejected = await runLedger(() =>
      db.$transaction(async (tx) => {
        await decide(() =>
          tx.payout.updateMany({
            where: { id, status: "PENDING" },
            data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), reference },
          }),
        );
        await credit(tx, payout.userId, "oldTokens", payout.tokens);
      }),
    );
    if (!rejected.ok) return { error: await msg("payoutDecided") };
    await recordSiteSecurityEvent({
      kind: "PAYOUT_REJECTED",
      critical: true,
      userId: payout.userId,
      growId: payout.user.growId,
      actor: actor.growId,
      detail: `Request ${id}; ${payout.tokens} OldToken returned${reference ? `; ${reference}` : ""}`,
    });

    await notify({
      userId: payout.userId,
      kind: "TOPUP",
      title: "Withdrawal rejected",
      body: `${payout.tokens} OldToken returned to your balance.${reference ? ` ${reference}` : ""}`,
      href: "/panel/store",
      key: "payoutRejected",
      vars: { n: payout.tokens, note: reference ? ` ${reference}` : "" },
    });

    revalidatePath("/panel/admin");
    return { ok: await msg("payoutRejected", { growId: payout.user.growId }) };
  }

  const markedPaid = await runLedger(() =>
    db.$transaction(async (tx) => {
      await decide(() =>
        tx.payout.updateMany({
          where: { id, status: "PENDING" },
          data: { status: "PAID", decidedById: actor.id, decidedAt: new Date(), reference },
        }),
      );
      await tx.activityLog.create({
        data: {
          userId: payout.userId,
          kind: "TOKEN",
          message: `${payout.tokens} OldToken withdrawn (${payout.netEur} EUR)`,
        },
      });
      await tx.adminLog.create({
        data: {
          actorId: actor.id,
          action: "PAYOUT",
          targetId: payout.userId,
          targetName: payout.user.growId,
          detail: `${payout.tokens} OT -> ${payout.netEur} EUR${reference ? ` · ${reference}` : ""}`,
        },
      });
    }),
  );
  if (!markedPaid.ok) return { error: await msg("payoutDecided") };
  await recordSiteSecurityEvent({
    kind: "PAYOUT_PAID",
    critical: true,
    userId: payout.userId,
    growId: payout.user.growId,
    actor: actor.growId,
    detail: `Request ${id}; ${payout.tokens} OldToken -> ${payout.netEur} EUR to ${payout.address}${reference ? `; ${reference}` : ""}`,
  });

  await notify({
    userId: payout.userId,
    kind: "TOPUP",
    title: "Payment sent",
    body: `${payout.netEur} EUR · ${payout.address.slice(0, 12)}...${reference ? ` · ${reference}` : ""}`,
    href: "/panel/store",
    key: "payoutPaid",
    vars: { eur: payout.netEur, address: `${payout.address.slice(0, 12)}...`, note: reference ? ` · ${reference}` : "" },
  });

  revalidatePath("/panel/admin");
  return { ok: await msg("payoutPaid", { growId: payout.user.growId, n: payout.netEur }) };
}
