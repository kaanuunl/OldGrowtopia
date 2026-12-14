import type { PrismaClient } from "@prisma/client";

/**
 * Notification feed shared by the game and the site.
 *
 * Both sides use the same table:
 * - something that happens in the game (world locked, trade completed)
 *   shows up under the bell on the site
 * - something that happens on the site (the founder loaded OldToken)
 *   drops into the in-game console
 *
 * So the player sees the same events whichever side they are on.
 */

export type GameNotification = {
  userId: string;
  kind: "TRADE" | "GAME" | "SYSTEM" | "MODERATION";
  title: string;
  body?: string;
  href?: string;
};

/**
 * Writes a notification.
 *
 * Does not throw: a notification is a side task and must not break the
 * game flow.
 */
export async function pushNotification(db: PrismaClient, input: GameNotification) {
  await db.notification
    .create({
      data: {
        userId: input.userId,
        kind: input.kind,
        title: input.title,
        body: input.body ?? "",
        href: input.href ?? "",
      },
    })
    .catch(() => undefined);
}

/**
 * Fetches the notifications the player has not yet seen in the game and marks them.
 *
 * The `read` field is used by both the site bell and this code: a
 * notification shown in the game counts as read on the site too, so the
 * same event is not seen twice.
 */
export async function drainNotifications(db: PrismaClient, userId: string, limit = 5) {
  const rows = await db.notification
    .findMany({
      where: { userId, read: false },
      orderBy: { createdAt: "asc" },
      take: limit,
    })
    .catch(() => []);

  if (!rows.length) return [];

  await db.notification
    .updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { read: true } })
    .catch(() => undefined);

  return rows;
}
