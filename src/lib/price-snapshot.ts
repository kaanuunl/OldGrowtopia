import "server-only";
import { db } from "@/lib/db";
import { getSetting, setSetting } from "@/lib/site-settings";

/**
 * THE PRICE TRACKER: once a day every priced item gets that day's point in its price history.
 *
 * PricePoint.day is 0 for today and counts back; applyPrice (src/lib/actions.ts) only wrote a point
 * when a price changed, so an item nobody re-priced had no chart and the status page showed the
 * tracker as down. Now, on the first minute job of each day, every item with a price that has no
 * point for today has its older points moved one day back and today's price added (a change made
 * later that day still updates today's point). Their 24-hour change starts the day at 0.
 * Points older than three years go. Runs again harmlessly: items that have today's point are skipped.
 */

declare global {
  // eslint-disable-next-line no-var
  var __priceSnapshotDay: string | undefined;
}

const KEEP_DAYS = 1100;
const RAN_KEY = "prices.trackedAt";
const BATCH = 400;

export async function snapshotPrices(now = new Date()): Promise<number> {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0); // @note the same day boundary as applyPrice
  const key = today.toISOString();
  if (globalThis.__priceSnapshotDay === key) return 0;

  const [priced, done] = await Promise.all([
    db.item.findMany({ where: { priceWl: { gt: 0 } }, select: { id: true, priceWl: true } }),
    db.pricePoint.findMany({ where: { date: today }, select: { itemId: true } }),
  ]);
  const has = new Set(done.map((d) => d.itemId));
  const need = priced.filter((i) => !has.has(i.id));
  for (let i = 0; i < need.length; i += BATCH) {
    const chunk = need.slice(i, i + BATCH);
    const ids = chunk.map((c) => c.id);
    await db.$transaction([
      db.pricePoint.updateMany({ where: { itemId: { in: ids } }, data: { day: { increment: 1 } } }),
      db.pricePoint.createMany({ data: chunk.map((c) => ({ itemId: c.id, day: 0, price: c.priceWl, date: today })) }),
      db.item.updateMany({ where: { id: { in: ids } }, data: { change24h: 0 } }),
    ]);
  }
  if (need.length) await db.pricePoint.deleteMany({ where: { day: { gt: KEEP_DAYS } } });
  await setSetting(RAN_KEY, now.toISOString()); // @note the run itself counts, even with nothing priced to record
  globalThis.__priceSnapshotDay = key;
  return need.length;
}

/** When the tracker last recorded a day (the status page: down when it is older than two days). */
export async function lastSnapshotAt(): Promise<Date | null> {
  const ran = Date.parse((await getSetting(RAN_KEY)) ?? "");
  if (Number.isFinite(ran)) return new Date(ran);
  const p = await db.pricePoint.findFirst({ orderBy: { date: "desc" }, select: { date: true } });
  return p?.date ?? null;
}
