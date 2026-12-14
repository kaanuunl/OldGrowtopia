import "server-only";
import { db } from "@/lib/db";
import { credit } from "@/lib/ledger";
import { grantOutcomes } from "@/lib/game-db";

/** A rejected/cancelled gem grant returns its exact payment, once. Outages remain pending. */
export async function settleCurrencyDeliveries(outcomes = grantOutcomes) {
  const rows = await db.delivery.findMany({
    where: { refundUserId: { not: null }, settledAt: null, sentAt: { not: null } },
    orderBy: { createdAt: "asc" }, take: 200,
  });
  if (!rows.length) return;
  const results = await outcomes(rows.map(row => row.ref));
  if (!results) return;
  for (const row of rows) {
    const result = results.get(row.ref);
    if (result !== 1 && result !== 2 && result !== 3) continue;
    await db.$transaction(async tx => {
      const claimed = await tx.delivery.updateMany({ where: { id: row.id, settledAt: null }, data: { settledAt: new Date() } });
      if (claimed.count !== 1 || result === 1) return;
      const payer = await tx.user.findUnique({ where: { id: row.refundUserId! }, select: { id: true } });
      // Deleted accounts are not re-created or matched by a reusable GrowID.
      if (!payer) return;
      await credit(tx, payer.id, "oldTokens", row.refundTokenCents / 100);
      await tx.activityLog.create({ data: { userId: payer.id, kind: "TOKEN", message: `${row.refundTokenCents / 100} OldToken refunded: gem delivery rejected (${row.ref})` } });
    });
  }
}
