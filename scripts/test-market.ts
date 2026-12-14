/**
 * Verifies the market escrow flow on the site side.
 *
 *   npm run test:market
 *
 * How the game server processes a queue row is tested with a real session in
 * stage 8 of `test:server`. Here the result the server gives is written
 * directly to the game database and the site's reaction to it is checked:
 * outbox, escrow result, old listings, cancellation. The test data is deleted.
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
const mysql = require("mysql2/promise") as typeof import("mysql2/promise");
const market = require("../src/lib/market") as typeof import("../src/lib/market");

const db = new PrismaClient();

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  [${ok ? "PASS" : "FAIL"}] ${name}${!ok && detail ? ` -> ${detail}` : ""}`);
}

async function main() {
  const game = await mysql.createConnection({
    host: process.env.GAME_DB_HOST ?? "127.0.0.1",
    user: process.env.GAME_DB_USER ?? "root",
    password: process.env.GAME_DB_PASSWORD ?? "",
    database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
  });
  const gameRow = async (ref: string) => {
    const [rows] = await game.query("SELECT item_count, result, applied_at FROM grant_queue WHERE ref = ?", [ref]);
    return (rows as { item_count: number; result: number; applied_at: number }[])[0];
  };
  /** Simulates the game server processing the row. */
  const serverApplies = (ref: string, result: 1 | 2) =>
    game.query("UPDATE grant_queue SET applied_at = UNIX_TIMESTAMP(), result = ? WHERE ref = ?", [result, ref]);

  const suffix = Date.now().toString(36);
  const seller = await db.user.create({
    data: { growId: `Sel${suffix}`, growIdKey: `sel${suffix}`, password: "x" },
  });
  const item = await db.item.findFirst({ where: { itemId: { not: null } } });
  if (!item?.itemId) throw new Error("no item with a game ID in the catalog");
  const it = { id: item.id, itemId: item.itemId, name: item.name };

  const refs: string[] = [];
  try {
    console.log("Listing creation");
    const a = await market.openListing({ sellerId: seller.id, sellerGrowId: seller.growId, item: it, amount: 5, unitPrice: 3 });
    const la = await db.listing.findUniqueOrThrow({ where: { id: a } });
    refs.push(la.escrowRef!);
    check("the listing was opened as awaiting escrow", la.status === "ESCROW");
    const outbox = await db.delivery.findUnique({ where: { ref: la.escrowRef! } });
    check("the escrow row is in the outbox (negative quantity)", outbox?.itemCount === -5, JSON.stringify(outbox));

    console.log("\nThe outbox is delivered to the game (once)");
    await market.flushDeliveries();
    await db.delivery.update({ where: { ref: la.escrowRef! }, data: { sentAt: null } }); // force a retry
    await market.flushDeliveries();
    const [dup] = await game.query("SELECT COUNT(*) AS n FROM grant_queue WHERE ref = ?", [la.escrowRef]);
    check("written to the game and not written twice", Number((dup as { n: number }[])[0].n) === 1);
    check("the row in the game has a negative quantity", (await gameRow(la.escrowRef!))?.item_count === -5);

    console.log("\nEscrow result");
    await serverApplies(la.escrowRef!, 1);
    await market.syncEscrow();
    check("item taken -> listing on sale", (await db.listing.findUniqueOrThrow({ where: { id: a } })).status === "OPEN");

    const b = await market.openListing({ sellerId: seller.id, sellerGrowId: seller.growId, item: it, amount: 2, unitPrice: 3 });
    const lb = await db.listing.findUniqueOrThrow({ where: { id: b } });
    refs.push(lb.escrowRef!);
    await market.flushDeliveries();
    await serverApplies(lb.escrowRef!, 2);
    await market.syncEscrow();
    check("no item -> listing failed", (await db.listing.findUniqueOrThrow({ where: { id: b } })).status === "FAILED");

    console.log("\nListing left over from before the escrow system");
    const legacy = await db.listing.create({ data: { itemId: it.id, sellerId: seller.id, amount: 1, unitPrice: 1, status: "OPEN" } });
    await market.syncEscrow();
    check("the old unsecured listing was closed", (await db.listing.findUniqueOrThrow({ where: { id: legacy.id } })).status === "CANCELLED");

    console.log("\nCancellation");
    const c = await market.openListing({ sellerId: seller.id, sellerGrowId: seller.growId, item: it, amount: 1, unitPrice: 1 });
    const lc = await db.listing.findUniqueOrThrow({ where: { id: c } });
    check("cancelling an escrow that was not sent", (await market.cancelListing(c, seller.id)) === "cancelled");
    check("deleted from the outbox", (await db.delivery.count({ where: { ref: lc.escrowRef! } })) === 0);

    const d = await market.openListing({ sellerId: seller.id, sellerGrowId: seller.growId, item: it, amount: 1, unitPrice: 1 });
    const ld = await db.listing.findUniqueOrThrow({ where: { id: d } });
    refs.push(ld.escrowRef!);
    await market.flushDeliveries();
    check("cancelled before the server took it", (await market.cancelListing(d, seller.id)) === "cancelled");
    check("the row in the game was cancelled (will not be applied)", (await gameRow(ld.escrowRef!))?.result === 3);

    check("someone else's listing cannot be cancelled", (await market.cancelListing(a, "baska-biri")) === "gone");
    check("cancelling a listing that is on sale", (await market.cancelListing(a, seller.id)) === "cancelled");
    const back = await db.delivery.findUnique({ where: { ref: market.returnRef(a) } });
    check("the remaining 5 are returned to the seller", back?.itemCount === 5, JSON.stringify(back));
    if (back) refs.push(back.ref);
    check("a second cancellation does nothing", (await market.cancelListing(a, seller.id)) === "gone");
    check("the refund was written only once", (await db.delivery.count({ where: { ref: market.returnRef(a) } })) === 1);
  } finally {
    const listings = await db.listing.findMany({ where: { sellerId: seller.id }, select: { escrowRef: true, id: true } });
    const allRefs = [...refs, ...listings.flatMap((l) => [l.escrowRef, market.returnRef(l.id)]).filter(Boolean) as string[]];
    await db.delivery.deleteMany({ where: { ref: { in: allRefs } } });
    if (allRefs.length) await game.query("DELETE FROM grant_queue WHERE ref IN (?)", [allRefs]);
    await db.notification.deleteMany({ where: { userId: seller.id } }).catch(() => {});
    await db.user.delete({ where: { id: seller.id } });
    await db.$disconnect();
    await game.end();
  }

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

void main();
