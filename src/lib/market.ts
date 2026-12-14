import "server-only";
import { db } from "@/lib/db";
import { cancelPendingGrant, grantOutcomes, queueGrantOnce } from "@/lib/game-db";
import { notify } from "@/lib/notify";
import { settleCurrencyDeliveries } from "@/lib/currency-settlement";

/**
 * MARKET ESCROW AND DELIVERY.
 *
 * The market used to only move WL between hands: the buyer paid, the seller
 * received, and the item was NEVER DELIVERED IN THE GAME. Whether the seller
 * actually owned the item was not checked either. Now:
 *
 *   listing opened -> ESCROW: the item is taken from the backpack when the seller enters the game
 *   escrow done    -> OPEN:   the listing is on sale (the item waits on the server)
 *   escrow failed  -> FAILED: the item did not exist or cannot be traded; the listing closes
 *   sold           -> the buyer receives the item in the game
 *   cancelled      -> the remaining quantity is delivered back to the seller
 *
 * Every delivery is written first to the `Delivery` outbox, in the SAME SQLite
 * transaction as the payment; `flushDeliveries` passes them to the game.
 */

export const escrowRef = (listingId: string) => `listing:${listingId}:escrow`;
export const saleRef = (listingId: string, cartItemId: string) => `listing:${listingId}:sale:${cartItemId}`;
export const returnRef = (listingId: string) => `listing:${listingId}:return`;

/**
 * Opens the listing as AWAITING ESCROW.
 *
 * The escrow row is written to the outbox in the SAME transaction as the listing.
 * When the seller enters the game the item is taken from their backpack; only then
 * does the listing go on sale.
 */
export async function openListing(input: {
  sellerId: string;
  sellerGrowId: string;
  item: { id: number; itemId: number; name: string };
  amount: number;
  unitPrice: number;
}): Promise<string> {
  const id = await db.$transaction(async (tx) => {
    const listing = await tx.listing.create({
      data: {
        itemId: input.item.id,
        sellerId: input.sellerId,
        amount: input.amount,
        unitPrice: input.unitPrice,
        status: "ESCROW",
      },
    });
    const ref = escrowRef(listing.id);
    await tx.listing.update({ where: { id: listing.id }, data: { escrowRef: ref } });
    await tx.delivery.create({
      data: {
        growId: input.sellerGrowId,
        itemId: input.item.itemId,
        itemCount: -input.amount,
        reason: `Market listing: ${input.item.name}`,
        ref,
      },
    });
    return listing.id;
  });
  return id;
}

/** Passes undelivered deliveries in the outbox to the game. */
export async function flushDeliveries(limit = 50): Promise<void> {
  const pending = await db.delivery.findMany({
    where: { sentAt: null },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  for (const d of pending) {
    const ok = await queueGrantOnce({
      growId: d.growId,
      gems: d.gems,
      itemId: d.itemId,
      itemCount: d.itemCount,
      reason: d.reason || undefined,
      ref: d.ref,
    });
    // If the game database is down this round ends; the rows are retried later
    if (!ok) return;
    await db.delivery.update({ where: { id: d.id }, data: { sentAt: new Date() } });
  }
}

/**
 * Updates the state of listings in escrow according to the result in the game.
 *
 * Open listings left over from before the escrow system (whose item was never
 * taken) are also closed here and the seller is notified: selling a listing with
 * no item behind it would have meant duplicating items in the game.
 */
export async function syncEscrow(): Promise<void> {
  const legacy = await db.listing.findMany({
    where: { status: "OPEN", escrowRef: null },
    select: { id: true, sellerId: true, item: { select: { name: true } } },
  });
  for (const l of legacy) {
    const closed = await db.listing.updateMany({
      where: { id: l.id, status: "OPEN", escrowRef: null },
      data: { status: "CANCELLED" },
    });
    if (closed.count === 1) {
      await notify({
        userId: l.sellerId,
        kind: "TRADE",
        title: "Your listing was closed",
        body: `Your ${l.item.name} listing was closed for the new escrow system. The item is still in your backpack; you can list it again.`,
        href: "/panel/market",
        key: "listingLegacyClosed",
        vars: { item: l.item.name },
      });
    }
  }

  const waiting = await db.listing.findMany({
    where: { status: "ESCROW", escrowRef: { not: null } },
    select: { id: true, sellerId: true, escrowRef: true, amount: true, item: { select: { name: true } } },
    take: 200,
  });
  if (!waiting.length) return;

  const outcomes = await grantOutcomes(waiting.map((l) => l.escrowRef as string));
  if (!outcomes) return;

  for (const l of waiting) {
    const outcome = outcomes.get(l.escrowRef as string);
    if (outcome === 1) {
      await db.listing.updateMany({ where: { id: l.id, status: "ESCROW" }, data: { status: "OPEN" } });
    } else if (outcome === 2) {
      const failed = await db.listing.updateMany({ where: { id: l.id, status: "ESCROW" }, data: { status: "FAILED" } });
      if (failed.count === 1) {
        await notify({
          userId: l.sellerId,
          kind: "TRADE",
          title: "Listing could not open",
          body: `${l.amount} ${l.item.name} was not in your backpack or cannot be traded. The listing was closed.`,
          href: "/panel/market",
          key: "listingFailed",
          vars: { n: l.amount, item: l.item.name },
        });
      }
    }
  }
}

/** Not once per page but every few seconds: the market pages are read a lot. */
let lastSync = 0;
export async function syncMarket(force = false): Promise<void> {
  if (!force && Date.now() - lastSync < 5000) return;
  lastSync = Date.now();
  try {
    await flushDeliveries();
    await settleCurrencyDeliveries();
    await syncEscrow();
  } catch (err) {
    console.error("[market] sync error:", err);
  }
}

export type CancelOutcome = "cancelled" | "busy" | "unreachable" | "gone";

/**
 * Closes the listing and, if the item is in escrow, delivers it back to the seller.
 *
 * Three cases:
 *   - the escrow row was NEVER sent to the game: it is removed from the outbox
 *   - sent but the server has not taken it yet: it is cancelled in the game
 *   - the server already took the item (or the listing is OPEN): the remaining quantity is given back
 */
export async function cancelListing(listingId: string, sellerId: string): Promise<CancelOutcome> {
  const listing = await db.listing.findFirst({
    where: { id: listingId, sellerId },
    include: { seller: { select: { growId: true } }, item: { select: { itemId: true, name: true } } },
  });
  if (!listing || !["ESCROW", "OPEN"].includes(listing.status)) return "gone";

  if (listing.status === "ESCROW" && listing.escrowRef) {
    // 1) If it was never sent, pull it from the outbox - the game never saw it
    const unsent = await db.$transaction(async (tx) => {
      const removed = await tx.delivery.deleteMany({ where: { ref: listing.escrowRef!, sentAt: null } });
      if (removed.count !== 1) return false;
      await tx.listing.updateMany({ where: { id: listing.id, status: "ESCROW" }, data: { status: "CANCELLED" } });
      return true;
    });
    if (unsent) return "cancelled";

    // 2) Sent: if the server has not claimed it yet, cancel it in the game
    const cancelled = await cancelPendingGrant(listing.escrowRef);
    if (cancelled === null) return "unreachable";
    if (cancelled) {
      await db.listing.updateMany({ where: { id: listing.id, status: "ESCROW" }, data: { status: "CANCELLED" } });
      return "cancelled";
    }

    // 3) The server took the row: find out its result
    await syncEscrow();
    const fresh = await db.listing.findUnique({ where: { id: listing.id }, select: { status: true } });
    if (fresh?.status === "FAILED") return "cancelled";
    if (fresh?.status !== "OPEN") return "busy";
  }

  // In escrow: the remaining quantity is delivered back to the seller
  const done = await db.$transaction(async (tx) => {
    const current = await tx.listing.findUnique({ where: { id: listing.id }, select: { amount: true } });
    const closed = await tx.listing.updateMany({
      where: { id: listing.id, status: "OPEN" },
      data: { status: "CANCELLED" },
    });
    if (closed.count !== 1 || !current) return false;
    if (current.amount > 0 && listing.item.itemId) {
      await tx.delivery.create({
        data: {
          growId: listing.seller.growId,
          itemId: listing.item.itemId,
          itemCount: current.amount,
          reason: `Market listing cancelled: ${listing.item.name}`,
          ref: returnRef(listing.id),
        },
      });
    }
    return true;
  });
  if (!done) return "gone";

  await flushDeliveries();
  return "cancelled";
}
