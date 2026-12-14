import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { flushModerationOutbox } from "@/lib/moderation-sync";
import { flushSecurityEvents } from "@/lib/security-events";
import { endExpiredPlans } from "@/lib/membership";
import { syncGameItemPrices } from "@/lib/item-price-sync";
import { snapshotPrices } from "@/lib/price-snapshot";

export const dynamic = "force-dynamic";

/**
 * The site's minute job - `src/instrumentation.ts` calls it once a minute:
 * moderation decisions are retried towards the game, security events are
 * flushed, paid memberships whose period ended return to Free, and the
 * site's voted/staff prices reach the game's DigiVend price check, and once a
 * day the price tracker records every priced item's price (lib/price-snapshot).
 * Only the server itself (AUTH_SECRET header) can call it.
 */
export async function POST(req: Request) {
  const secret = process.env.AUTH_SECRET ?? "";
  const given = req.headers.get("x-cron-secret") ?? "";
  const expected = Buffer.from(secret);
  const supplied = Buffer.from(given);
  const ok = expected.length > 0 && supplied.length === expected.length && timingSafeEqual(supplied, expected);
  if (!ok) return new NextResponse(null, { status: 404 });
  const moderationApplied = await flushModerationOutbox().catch(() => 0);
  await flushSecurityEvents().catch(() => undefined);
  const plansEnded = await endExpiredPlans().catch(() => 0);
  const pricesSynced = await syncGameItemPrices().catch(() => null);
  const pricesRecorded = await snapshotPrices().catch(() => 0);
  return NextResponse.json({ moderationApplied, plansEnded, pricesSynced, pricesRecorded });
}
