"use server";

import { walletFull } from "@/i18n/wallet";
import { tokenBalance } from "@/lib/tokens";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { msg } from "@/lib/messages";
import { requireUser } from "@/lib/auth";
import { isDeveloper } from "@/lib/roles";
import { packLabel, MIN_TOPUP_TOKENS, EUR_PER_TOKEN } from "@/lib/plans";
import { findTokenPack, getTokenPacks } from "@/lib/store-config";
import { rateLimit, LIMITS } from "@/lib/rate-limit";
import { notify, notifyFounder } from "@/lib/notify";
import type { FormState } from "@/lib/actions";
import { readReceipt } from "@/lib/receipt";
import { createHash } from "node:crypto";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import { checkVelocity, describe, noteReceiptReuse, reportEscalation, reportForeign, reportForged } from "@/lib/security-signals";
import { intField } from "@/lib/form-values";
import { readReceiveInfo } from "@/lib/payout-actions";
import { getCryptoMethods } from "@/lib/crypto-settings";
import { methodLabel } from "@/lib/crypto-config";
import { operationLabels } from "@/i18n/operations";
import { getT } from "@/i18n";
import { LedgerAbort, credit, decide, runLedger, spend } from "@/lib/ledger";
import { saleRef, syncMarket } from "@/lib/market";
import { mirrorSupporters } from "@/lib/supporter";
import {
  MAX_CART_LINES,
  MAX_LINE_AMOUNT,
  type CartLine,
  type CartView,
} from "@/lib/cart-config";

/**
 * Shopping cart.
 *
 * It carries two kinds of lines:
 *   TOKENS  - an OldToken pack. Payment goes to the founder for approval.
 *   LISTING - another player's WL listing. No approval needed, paid
 *             directly from the WL balance.
 *
 * The cart is tied to the account; a line added on the phone also shows on the computer.
 */

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

/** Gets the user's cart ready for display. */
/*
 * NOT EXPOSED.
 *
 * Every function exported from a "use server" file is a POST endpoint.
 * `readCart(userId)` used to be exposed: anyone who knew the `Next-Action`
 * header could pass SOMEONE ELSE's identity and read their cart. The identity
 * is no longer taken from outside; the exposed version reads the session user.
 */
async function cartOf(userId: string): Promise<CartView> {
  const rows = await db.cartItem.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });

  const listingIds = rows.filter((r) => r.listingId).map((r) => r.listingId as string);
  const listings = listingIds.length
    ? await db.listing.findMany({
        where: { id: { in: listingIds } },
        include: { item: { select: { name: true } } },
      })
    : [];

  const lines: CartLine[] = [];
  const packs = await getTokenPacks();

  for (const row of rows) {
    if (row.kind === "TOKENS") {
      // A pack the founder removed or disabled is no longer sold
      const pack = packs.find((p) => p.id === row.packId && p.enabled);
      if (!pack) continue;
      lines.push({
        id: row.id,
        kind: "TOKENS",
        label: packLabel(pack),
        amount: row.amount,
        unitPrice: pack.priceEur,
        currency: "EUR",
        tokens: (pack.tokens + pack.bonus) * row.amount,
        available: true,
      });
      continue;
    }

    const listing = listings.find((l) => l.id === row.listingId);
    if (!listing) continue;

    lines.push({
      id: row.id,
      kind: "LISTING",
      label: `${listing.item.name} x${row.amount}`,
      amount: row.amount,
      unitPrice: listing.unitPrice,
      currency: "WL",
      tokens: 0,
      // The listing may have closed or not enough quantity may be left
      available: listing.status === "OPEN" && listing.amount >= row.amount,
    });
  }

  return {
    lines,
    totalEur: lines
      .filter((l) => l.currency === "EUR")
      .reduce((sum, l) => sum + l.unitPrice * l.amount, 0),
    totalWl: lines
      .filter((l) => l.currency === "WL" && l.available)
      .reduce((sum, l) => sum + l.unitPrice * l.amount, 0),
    totalTokens: lines.reduce((sum, l) => sum + l.tokens, 0),
  };
}

/* ------------------------------------------------------------------ */
/* Adding to / removing from the cart                                  */
/* ------------------------------------------------------------------ */

async function guardSize(userId: string) {
  const lines = await db.cartItem.count({ where: { userId } });
  return lines < MAX_CART_LINES;
}

export async function addPackToCartAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const packId = String(formData.get("packId") ?? "");
  // How many (the store's − / + field); 1 when the form has none
  const want = Math.floor(Number(formData.get("amount") ?? 1));
  if (!Number.isInteger(want) || want < 1 || want > MAX_LINE_AMOUNT) return { error: await msg("cartAmountLimit", { n: MAX_LINE_AMOUNT }) };

  // Only an enabled pack of the founder's price list can be added
  const pack = await findTokenPack(packId);
  if (!pack) {
    // A previously open tab can reference a removed pack; this is not proof of tampering.
    return { error: await msg("packInvalid") };
  }

  if (!(await guardSize(user.id))) {
    return { error: await msg("cartLineLimit", { n: MAX_CART_LINES }) };
  }

  // If the same pack is already in the cart, increase its quantity
  const existing = await db.cartItem.findFirst({
    where: { userId: user.id, kind: "TOKENS", packId },
  });

  if (existing) {
    if (existing.amount + want > MAX_LINE_AMOUNT) {
      return { error: await msg("cartAmountLimit", { n: MAX_LINE_AMOUNT }) };
    }
    await db.cartItem.update({
      where: { id: existing.id },
      data: { amount: { increment: want } },
    });
  } else {
    await db.cartItem.create({
      data: { userId: user.id, kind: "TOKENS", packId, amount: want },
    });
  }

  revalidatePath("/panel/cart");
  revalidatePath("/panel/store");
  return { ok: await msg("cartPackAdded", { pack: packLabel(pack) }) };
}

export async function addListingToCartAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const listingId = String(formData.get("listingId") ?? "").slice(0, 64);
  const amountField = formData.has("amount") ? intField(formData.get("amount")) : ({ ok: true, value: 1 } as const);
  if (!amountField.ok && amountField.forged) {
    await reportForged(user, "addListingToCartAction", `amount: ${amountField.reason}`);
    return { error: await msg("cartAmountRange", { n: MAX_LINE_AMOUNT }) };
  }
  const amount = amountField.ok ? amountField.value : NaN;

  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_LINE_AMOUNT) {
    return { error: await msg("cartAmountRange", { n: MAX_LINE_AMOUNT }) };
  }

  const listing = await db.listing.findUnique({
    where: { id: listingId },
    include: { item: { select: { name: true } } },
  });

  if (!listing || listing.status !== "OPEN") return { error: await msg("listingNotFound") };
  if (listing.sellerId === user.id) return { error: await msg("ownListing") };
  if (listing.amount < amount) return { error: await msg("listingOnlyHas", { n: listing.amount }) };

  if (!(await guardSize(user.id))) {
    return { error: await msg("cartLineLimit", { n: MAX_CART_LINES }) };
  }

  const existing = await db.cartItem.findFirst({
    where: { userId: user.id, kind: "LISTING", listingId },
  });

  if (existing) {
    const next = existing.amount + amount;
    if (next > listing.amount) return { error: await msg("listingOnlyHas", { n: listing.amount }) };
    await db.cartItem.update({ where: { id: existing.id }, data: { amount: next } });
  } else {
    await db.cartItem.create({
      data: { userId: user.id, kind: "LISTING", listingId, amount },
    });
  }

  revalidatePath("/panel/cart");
  revalidatePath("/market");
  return { ok: await msg("cartListingAdded", { item: listing.item.name }) };
}

export async function removeFromCartAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "").slice(0, 64);

  // A user can only delete their own line
  const removed = await db.cartItem.deleteMany({ where: { id, userId: user.id } });
  if (removed.count === 0 && id) {
    // Already gone (double click) is fine; another player's line is never shown here
    const other = await db.cartItem.findUnique({ where: { id }, select: { userId: true } });
    if (other && other.userId !== user.id) await reportForeign(user, "removeFromCartAction", `cart line ${id} belongs to another player`, other.userId);
  }

  revalidatePath("/panel/cart");
  return { ok: await msg("cartLineRemoved") };
}

export async function clearCartAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  const user = await requireUser();
  await db.cartItem.deleteMany({ where: { userId: user.id } });
  revalidatePath("/panel/cart");
  return { ok: await msg("cartCleared") };
}

/* ------------------------------------------------------------------ */
/* Checkout                                                            */
/* ------------------------------------------------------------------ */

/**
 * Creates a top-up request for the OldToken packs in the cart.
 *
 * The balance DOES NOT INCREASE HERE. The request goes to the founder for
 * approval; until it is approved the user's tokens do not change. Before,
 * anyone could add unlimited tokens to themselves.
 */
export async function requestTopUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();

  const limited = rateLimit(
    `topup:${user.id}`,
    LIMITS.topUp.limit,
    LIMITS.topUp.windowMs,
    LIMITS.topUp.blockMs,
  );
  if (!limited.ok) {
    return {
      error: await msg("requestThrottled", { n: Math.ceil(limited.retryAfterSeconds / 60) }),
    };
  }

  const note = String(formData.get("note") ?? "").slice(0, 300);

  /**
   * The payment IMAGE is mandatory.
   *
   * A hand-typed transaction reference used to be asked for; that reference proved
   * nothing (it could be made up or mistyped) and the founder still had to look at
   * the account. A screenshot can be verified at a glance.
   */
  const receipt = await readReceipt(formData.get("receipt"));
  if (!receipt.ok) return { error: await msg(receipt.error, receipt.vars) };
  // The coin/network the player paid on (the cart's crypto picker): open for top-ups, with the founder's address
  const methods = await getCryptoMethods();
  const chosen = methods.find((m) => m.deposit && m.coin === formData.get("coin") && m.network === formData.get("network"));
  const receive = chosen ? { address: chosen.address, network: methodLabel(chosen.coin, chosen.network) } : await readReceiveInfo();
  if (!receive.address || !receive.network) return { error: operationLabels((await getT()).locale).paymentUnavailable };

  // Reused payment screenshots are a review signal, never an automatic ban.
  const receiptHash = createHash("sha256").update(receipt.bytes).digest("hex");
  const duplicate = await db.topUpRequest.findFirst({
    where: { receiptSha256: receiptHash }, orderBy: { createdAt: "desc" },
    select: { id: true, userId: true, user: { select: { growId: true } } },
  });

  const cart = await cartOf(user.id);
  const packLines = cart.lines.filter((l) => l.kind === "TOKENS");

  if (!packLines.length) return { error: await msg("cartNoPacks") };
  if (cart.totalTokens < MIN_TOPUP_TOKENS || cart.totalEur !== cart.totalTokens * EUR_PER_TOKEN) {
    return { error: await msg("packInvalid") };
  }

  const summary = packLines.map((l) => `${l.label} x${l.amount}`).join(", ");

  /*
   * Do not allow more than one pending request at a time - and the check holds under
   * parallel submissions: the transaction writes first, so SQLite serializes
   * it against any other writer and the count below sees a request created a
   * moment earlier by a second tab.
   */
  const request = await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { lastSeen: new Date() } });
    const pending = await tx.topUpRequest.count({ where: { userId: user.id, status: "PENDING" } });
    if (pending > 0) return null;
    return tx.topUpRequest.create({
      data: {
        userId: user.id,
        tokens: cart.totalTokens,
        amountEur: cart.totalEur,
        summary,
        note,
        receipt: receipt.bytes,
        receiptMime: receipt.mime,
        receiptName: receipt.name,
        receiptSha256: receiptHash,
        paymentAddress: receive.address,
        paymentNetwork: receive.network,
      },
    });
  });
  if (!request) return { error: await msg("topUpPending") };

  await recordSiteSecurityEvent({ kind: "TOPUP_REQUEST", critical: true, userId: user.id, growId: user.growId, actor: user.growId, detail: `Request ${request.id}; ${cart.totalTokens} OldToken; ${cart.totalEur} EUR` });
  if (duplicate) {
    await noteReceiptReuse(user, {
      requestId: request.id,
      previousId: duplicate.id,
      previousOwner: duplicate.user.growId,
      sameAccount: duplicate.userId === user.id,
    });
  }
  await checkVelocity(user, "TOPUP");

  // The request was created; remove the pack lines from the cart, keep the listings
  await db.cartItem.deleteMany({ where: { userId: user.id, kind: "TOKENS" } });

  await notifyFounder({
    kind: "TOPUP",
    title: "New OldToken top-up request",
    body: `${user.growId}: ${summary} (${cart.totalTokens} OldToken) - receipt attached`,
    href: "/panel/admin",
    key: "topupRequest",
    vars: { growId: user.growId, summary, n: cart.totalTokens },
  });

  await notify({
    userId: user.id,
    kind: "TOPUP",
    title: "Top-up request received",
    body: `${cart.totalTokens} OldToken - awaiting approval.`,
    href: "/panel/cart",
    key: "topupReceived",
    vars: { n: cart.totalTokens },
  });

  revalidatePath("/panel/cart");
  revalidatePath("/panel/admin");

  return { ok: await msg("requestCreated", { id: request.id.slice(0, 8) }) };
}

/**
 * Pays the market listings in the cart from the WL balance.
 *
 * Unlike a token top-up no approval is needed: WL is in-game currency and the
 * buyer is already spending a balance they own.
 */
export async function checkoutListingsAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const cart = await cartOf(user.id);
  const lines = cart.lines.filter((l) => l.kind === "LISTING");

  if (!lines.length) return { error: await msg("cartNoListings") };

  const unavailable = lines.filter((l) => !l.available);
  if (unavailable.length) {
    return { error: await msg("linesUnavailable", { items: unavailable.map((l) => l.label).join(", ") }) };
  }

  const rows = await db.cartItem.findMany({ where: { userId: user.id, kind: "LISTING" } });

  /*
   * ONE TRANSACTION, INDIVISIBLE STEPS.
   *
   * Before, the balance was read once at the start and the listing amount was
   * written as an ABSOLUTE value (`amount: remaining`). When two buyers took the
   * last item at the same time, both went through, the seller was paid twice,
   * and the buyer's balance could go negative. Now every step is conditional:
   *   - it is deducted from the buyer only if `worldLocks >= price`
   *   - it is deducted from the listing only if `status = OPEN and amount >= quantity`
   * If either fails NOTHING is written.
   */
  const sales: { sellerId: string; amount: number; cost: number }[] = [];
  const result = await runLedger(() =>
    db.$transaction(async (tx) => {
      for (const row of rows) {
        if (!row.listingId) continue;
        const listing = await tx.listing.findUnique({
          where: { id: row.listingId },
          include: { item: { select: { itemId: true, name: true } } },
        });
        if (!listing) throw new LedgerAbort("unavailable");
        // Buying your own listing would keep the balance in place and close the listing
        if (listing.sellerId === user.id) throw new LedgerAbort("unavailable");

        const cost = listing.unitPrice * row.amount;
        await spend(tx, user.id, "worldLocks", cost);

        const took = await tx.listing.updateMany({
          where: { id: listing.id, status: "OPEN", amount: { gte: row.amount } },
          data: { amount: { decrement: row.amount } },
        });
        if (took.count !== 1) throw new LedgerAbort("unavailable");
        await tx.listing.updateMany({ where: { id: listing.id, amount: 0 }, data: { status: "SOLD" } });

        await credit(tx, listing.sellerId, "worldLocks", cost);

        // The item goes from escrow to the buyer: into the outbox in the same transaction as the payment
        if (!listing.item.itemId) throw new LedgerAbort("unavailable");
        // The seller's sale record (market quests count these)
        await tx.marketSale.create({
          data: { listingId: listing.id, sellerId: listing.sellerId, buyerId: user.id, itemId: listing.item.itemId, amount: row.amount, priceWl: cost },
        });
        await tx.delivery.create({
          data: {
            growId: user.growId,
            itemId: listing.item.itemId,
            itemCount: row.amount,
            reason: `Market: ${listing.item.name}`,
            ref: saleRef(listing.id, row.id),
          },
        });
        await tx.cartItem.delete({ where: { id: row.id } });
        sales.push({ sellerId: listing.sellerId, amount: row.amount, cost });
      }
    }),
  );

  if (!result.ok) {
    // The seller's backpack can't take the World Locks (200 of each lock)
    if (result.reason === "full") return { error: walletFull((await getT()).locale) };
    if (result.reason === "insufficient") {
      const fresh = await db.user.findUnique({ where: { id: user.id }, select: { worldLocks: true } });
      return { error: await msg("notEnoughWl", { need: cart.totalWl, have: fresh?.worldLocks ?? 0 }) };
    }
    return { error: await msg("linesUnavailable", { items: lines.map((l) => l.label).join(", ") }) };
  }

  // Deliveries are passed on to the game; if the game is down they wait in the outbox
  await syncMarket(true);
  await recordSiteSecurityEvent({ kind: "MARKET_PURCHASE", critical: true, userId: user.id, growId: user.growId, actor: user.growId, detail: `${sales.length} listing(s); ${cart.totalWl} WL; ${lines.map((x) => `${x.amount} ${x.label}`).join(", ")}` });

  for (const sale of sales) {
    await notify({
      userId: sale.sellerId,
      kind: "TRADE",
      title: "Your listing sold",
      body: `${sale.amount} sold, ${sale.cost} WL added to your account.`,
      href: "/panel/market",
      key: "saleDone",
      vars: { n: sale.amount, wl: sale.cost },
    });
  }

  await notify({
    userId: user.id,
    kind: "TRADE",
    title: "Purchase complete",
    body: `${cart.totalWl} WL spent. Items are delivered to your backpack when you enter the game.`,
    href: "/panel/market",
    key: "purchaseDone",
    vars: { wl: cart.totalWl },
  });

  revalidatePath("/panel/cart");
  revalidatePath("/market");
  revalidatePath("/panel");

  return { ok: await msg("purchaseDone", { n: cart.totalWl }) };
}

/* ------------------------------------------------------------------ */
/* Founder: deciding on requests                                       */
/* ------------------------------------------------------------------ */

/**
 * Approves a top-up request and loads the tokens.
 *
 * FOUNDER ONLY (DEVELOPER). Nobody else, admins included, can load tokens.
 */
export async function decideTopUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser();

  // The payments page is founder-only; nobody else ever sees these buttons
  if (!isDeveloper(actor.role)) {
    await reportEscalation(actor, "decideTopUpAction", "founder");
    return { error: await msg("topUpFounderOnly") };
  }

  const id = String(formData.get("id") ?? "").slice(0, 64);
  const approve = String(formData.get("approve") ?? "") === "1";
  const reason = String(formData.get("reason") ?? "").slice(0, 200);

  const request = await db.topUpRequest.findUnique({
    where: { id },
    include: { user: { select: { id: true, growId: true } } },
  });

  if (!request) return { error: await msg("requestNotFound") };
  if (request.status !== "PENDING") return { error: await msg("requestDecided") };

  if (!approve) {
    const rejected = await db.topUpRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), reason },
    });
    if (rejected.count !== 1) return { error: await msg("requestDecided") };
    await recordSiteSecurityEvent({ kind: "TOPUP_REJECTED", critical: true, userId: request.userId, growId: request.user.growId, actor: actor.growId, detail: `Request ${id} rejected${reason ? `: ${reason}` : ""}` });

    await notify({
      userId: request.userId,
      kind: "TOPUP",
      title: "Top-up request rejected",
      body: reason || "No reason given.",
      href: "/panel/cart",
      // The reason is text the staff member wrote - it is not translated, shown as is
      key: reason ? "topupRejected" : "topupRejectedNoReason",
      vars: { reason },
    });

    revalidatePath("/panel/admin");
    return { ok: await msg("requestRejected", { growId: request.user.growId }) };
  }

  /*
    Approval and loading happen in a single transaction; the `status = PENDING` condition is
    inside the write. A double click (or two tabs) cannot load the tokens twice.
  */
  const approved = await runLedger(() =>
    db.$transaction(async (tx) => {
      await decide(() =>
        tx.topUpRequest.updateMany({
          where: { id, status: "PENDING" },
          data: { status: "APPROVED", decidedById: actor.id, decidedAt: new Date(), reason },
        }),
      );
      await credit(tx, request.userId, "oldTokens", request.tokens);
      await tx.order.create({
        data: {
          userId: request.userId,
          kind: "TOKENS",
          label: request.summary || `${request.tokens} OldToken`,
          tokens: request.tokens,
          amountEur: request.amountEur,
        },
      });
      await tx.activityLog.create({
        data: {
          userId: request.userId,
          kind: "TOKEN",
          message: `${request.tokens} OldToken added (founder approval)`,
        },
      });
      await tx.adminLog.create({
        data: {
          actorId: actor.id,
          action: "TOPUP",
          targetId: request.userId,
          targetName: request.user.growId,
          detail: `${request.tokens} OldToken approved`,
        },
      });
    }),
  );
  if (!approved.ok) return { error: await msg("requestDecided") };
  await mirrorSupporters(true); // @note a new Supporter / Super Supporter sees it in the game at once
  await recordSiteSecurityEvent({ kind: "TOPUP_APPROVED", critical: true, userId: request.userId, growId: request.user.growId, actor: actor.growId, detail: `Request ${id}; credited ${request.tokens} OldToken` });

  await notify({
    userId: request.userId,
    kind: "TOPUP",
    title: "OldToken added",
    body: `${request.tokens} OldToken added to your account.`,
    href: "/panel/store",
    key: "topupApproved",
    vars: { n: request.tokens },
  });

  revalidatePath("/panel/admin");
  revalidatePath("/panel");

  return { ok: await msg("tokensCredited", { growId: request.user.growId, n: request.tokens }) };
}

/**
 * The founder loading tokens directly without waiting for a request.
 *
 * Again FOUNDER ONLY. Written to the audit log.
 */
export async function grantTokensAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser();

  if (!isDeveloper(actor.role)) {
    await reportEscalation(actor, "grantTokensAction", "founder");
    return { error: await msg("topUpFounderOnly") };
  }

  const growId = String(formData.get("growId") ?? "").trim().slice(0, 64);
  const tokensField = intField(formData.get("tokens"), { allowNegative: true });
  if (!tokensField.ok && tokensField.forged) {
    await reportForged(actor, "grantTokensAction", `tokens: ${tokensField.reason}`);
    return { error: await msg("grantRange") };
  }
  const tokens = tokensField.ok ? tokensField.value : 0;
  const reason = String(formData.get("reason") ?? "").slice(0, 200);

  if (!growId) return { error: await msg("growIdRequired") };
  if (!Number.isInteger(tokens) || tokens === 0 || Math.abs(tokens) > 100_000) {
    return { error: await msg("grantRange") };
  }

  const target = await db.user.findUnique({
    where: { growIdKey: growId.toLowerCase() },
    select: { id: true, growId: true, oldTokens: true, tokenQuarters: true, tokenCents: true },
  });

  if (!target) return { error: await msg("growIdUnknown") };

  // The deduction is indivisible too: if the balance dropped in between it does not go negative
  const granted = await runLedger(() =>
    db.$transaction(async (tx) => {
      if (tokens > 0) await credit(tx, target.id, "oldTokens", tokens);
      else await spend(tx, target.id, "oldTokens", -tokens);
      await tx.activityLog.create({
        data: {
          userId: target.id,
          kind: "TOKEN",
          message: `${tokens > 0 ? "+" : ""}${tokens} OldToken (founder action)`,
        },
      });
      await tx.adminLog.create({
        data: {
          actorId: actor.id,
          action: "TOPUP",
          targetId: target.id,
          targetName: target.growId,
          detail: `${tokens > 0 ? "+" : ""}${tokens} OldToken${reason ? ` - ${reason}` : ""}`,
        },
      });
    }),
  );
  if (!granted.ok) {
    const fresh = await db.user.findUnique({ where: { id: target.id }, select: { oldTokens: true, tokenQuarters: true, tokenCents: true } });
    return { error: await msg("balanceNegative", { n: (fresh ? tokenBalance(fresh) : 0) }) };
  }
  await recordSiteSecurityEvent({ kind: "FOUNDER_TOKEN_GRANT", critical: true, userId: target.id, growId: target.growId, actor: actor.growId, detail: `${tokens} OldToken${reason ? `; ${reason}` : ""}` });

  await notify({
    userId: target.id,
    kind: "TOPUP",
    title: tokens > 0 ? "OldToken added" : "OldToken deducted",
    body: `${Math.abs(tokens)} OldToken${reason ? ` - ${reason}` : ""}`,
    href: "/panel/store",
    key: tokens > 0 ? "grantAdded" : "grantRemoved",
    vars: { n: Math.abs(tokens), note: reason ? ` - ${reason}` : "" },
  });

  revalidatePath("/panel/admin");

  return { ok: await msg("grantApplied", { growId: target.growId, sign: tokens > 0 ? "+" : "", n: tokens }) };
}

/** The cart of the user in the session. */
export async function readCart(): Promise<CartView> {
  const user = await requireUser();
  return cartOf(user.id);
}
