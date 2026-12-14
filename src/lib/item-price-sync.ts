import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { gamePool } from "@/lib/game-db";

/**
 * DigiVend price check (Growtopia's "multiversal economy").
 *
 * In the game a DigiVend tells whether its price is fair, above or below the
 * average. The game works the average out of real sales (vending purchases and
 * locks-only trades); a price the community voted for or staff set on the site
 * wins over that. This copies those prices into the game's `item_prices`
 * table - only when something changed, and at least once an hour.
 */

declare global {
  // eslint-disable-next-line no-var
  var __itemPriceSync: { signature: string; at: number } | undefined;
}

const RESEND_MS = 60 * 60 * 1000;
const BATCH = 500;

export async function syncGameItemPrices(now = Date.now()): Promise<number | null> {
  const items = await db.item.findMany({
    where: { priceWl: { gt: 0 }, priceSource: { in: ["VOTE", "ADMIN"] }, itemId: { not: null } },
    select: { itemId: true, priceWl: true },
    orderBy: { itemId: "asc" },
  });
  const rows = items.filter((i): i is { itemId: number; priceWl: number } => i.itemId !== null);
  const signature = createHash("sha256").update(rows.map((r) => `${r.itemId}:${r.priceWl}`).join(",")).digest("hex");
  const last = globalThis.__itemPriceSync;
  if (last && last.signature === signature && now - last.at < RESEND_MS) return 0;

  const stamp = Math.floor(now / 1000);
  const connection = await gamePool().getConnection().catch(() => null);
  if (!connection) return null;
  try {
    await connection.beginTransaction();
    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH);
      await connection.query(
        `INSERT INTO item_prices (item_id, price_wl, updated_at) VALUES ${chunk.map(() => "(?, ?, ?)").join(", ")} ` +
          "ON DUPLICATE KEY UPDATE price_wl = VALUES(price_wl), updated_at = VALUES(updated_at)",
        chunk.flatMap((r) => [r.itemId, r.priceWl, stamp]),
      );
    }
    // Prices taken back on the site disappear from the game too
    await connection.query("DELETE FROM item_prices WHERE updated_at < ?", [stamp]);
    await connection.commit();
    globalThis.__itemPriceSync = { signature, at: now };
    return rows.length;
  } catch {
    await connection.rollback().catch(() => undefined);
    return null;
  } finally {
    connection.release();
  }
}
