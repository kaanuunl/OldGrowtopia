import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { credit, runLedger, spend } from "@/lib/ledger";
import { packEffect, type ExchangePack } from "@/lib/exchange-config";
import { validExchangePack } from "@/lib/store-config";
import { tokenCents } from "@/lib/tokens";

/** Payment and durable gem delivery commit together, even while MariaDB is unavailable. */
export async function purchaseCurrency(user: { id: string; growId: string }, pack: ExchangePack) {
  if (!pack.enabled || !validExchangePack(pack)) return { ok: false as const, reason: "unavailable" as const };
  const effect = packEffect(pack);
  return runLedger(() => db.$transaction(async tx => {
    await spend(tx, user.id, "oldTokens", pack.tokens);
    await credit(tx, user.id, "worldLocks", effect.worldLocks);
    if (effect.gems) {
      await tx.delivery.create({ data: {
        growId: user.growId, gems: effect.gems, reason: `${pack.tokens} OldToken`, ref: `exchange:${randomUUID()}`,
        refundUserId: user.id, refundTokenCents: tokenCents(pack.tokens)!,
      } });
    }
    await tx.activityLog.create({ data: {
      userId: user.id, kind: "TOKEN",
      message: `${pack.tokens} OldToken -> ${effect.worldLocks ? `${effect.worldLocks} WL` : `${effect.gems} Gem (delivery queued)`}`,
    } });
  }));
}
