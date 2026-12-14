import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { writeGameBan } from "@/lib/game-db";

/**
 * SITE -> GAME BAN SYNC (durable).
 *
 * Bans and unbans decided on the site are stored in SQLite immediately and
 * copied to the game account (`peer.banned_until`, `peer.ban_reason`) through
 * `ModerationOutbox`. If MariaDB is down the site decision still applies and
 * the game copy is retried (every minute from /api/cron/minute, and on every
 * new moderation write).
 *
 * Ordering matters: "auto-ban, then staff unban" must never end as banned.
 * Rows are applied strictly in id order and only one process may hold the
 * oldest unsent row (a short lease), so the two site processes can never
 * apply an older ban after a newer unban.
 */

export type GameModerationAction = "BAN" | "AUTO_BAN" | "UNBAN";

const LEASE_MS = 30_000;
const BATCH = 50;

/** Queues a game ban/unban inside the caller's SQLite transaction. */
export async function queueGameModeration(
  tx: Prisma.TransactionClient,
  row: { userId: string; action: GameModerationAction; until?: Date | null; reason?: string | null },
) {
  await tx.moderationOutbox.create({
    data: {
      userId: row.userId,
      action: row.action,
      until: row.action === "UNBAN" ? null : (row.until ?? null),
      reason: (row.reason ?? "").slice(0, 191),
    },
  });
}

/**
 * Applies pending rows in order. Stops at the first row the game database
 * rejects (or another process holds) and leaves the rest for the next run.
 *
 * @returns number of rows applied in this call
 */
export async function flushModerationOutbox(): Promise<number> {
  let applied = 0;
  for (let i = 0; i < BATCH; i++) {
    const next = await db.moderationOutbox.findFirst({ where: { sentAt: null }, orderBy: { id: "asc" } });
    if (!next) break;

    const now = new Date();
    const claimed = await db.moderationOutbox.updateMany({
      where: { id: next.id, sentAt: null, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
      data: { lockedUntil: new Date(now.getTime() + LEASE_MS), attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) break; // another process is applying it

    const user = await db.user.findUnique({ where: { id: next.userId }, select: { id: true, growId: true } });
    let ok = true;
    if (user) {
      ok =
        next.action === "UNBAN"
          ? await writeGameBan(user, null, null)
          : await writeGameBan(user, next.until ?? "forever", next.reason || null, next.action === "AUTO_BAN");
    }
    // A deleted site account has nothing left to sync.

    if (!ok) {
      await db.moderationOutbox.update({ where: { id: next.id }, data: { lockedUntil: null } });
      break;
    }
    await db.moderationOutbox.update({ where: { id: next.id }, data: { sentAt: new Date(), lockedUntil: null } });
    applied++;
  }
  return applied;
}

/** Unsent rows for one account - the admin panel shows "game copy pending". */
export async function pendingGameModeration(userId: string): Promise<number> {
  return db.moderationOutbox.count({ where: { userId, sentAt: null } });
}
