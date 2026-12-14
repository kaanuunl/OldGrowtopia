"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { NOTIFICATION_LIMIT, localizeNotification } from "@/lib/notify";
import { getT } from "@/i18n";
import type { FormState } from "@/lib/actions";
import { reportForeign } from "@/lib/security-signals";

/**
 * Notification endpoint.
 *
 * The bell (notification bell) sits on every screen and asks here at
 * intervals. If not logged in it returns empty - it does not throw, because
 * the bell is also on guest screens.
 */

export type NotificationView = {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
  read: boolean;
  createdAt: string;
};

export type NotificationFeed = {
  items: NotificationView[];
  unread: number;
};

const EMPTY: NotificationFeed = { items: [], unread: 0 };

export async function fetchNotificationsAction(): Promise<NotificationFeed> {
  const user = await getCurrentUser();
  if (!user) return EMPTY;

  const [rows, unread] = await Promise.all([
    db.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: NOTIFICATION_LIMIT,
    }),
    db.notification.count({ where: { userId: user.id, read: false } }),
  ]);

  const t = await getT();
  return {
    unread,
    items: rows.map((n) => ({
      id: n.id,
      kind: n.kind,
      // In the reader's language (see localizeNotification)
      ...localizeNotification(n, t),
      href: n.href,
      read: n.read,
      // Goes to the client as a string: a date object cannot cross the RSC boundary
      createdAt: n.createdAt.toISOString(),
    })),
  };
}

/** Marks a single notification as read. */
export async function markNotificationReadAction(id: string) {
  const user = await getCurrentUser();
  if (!user || typeof id !== "string" || id.length > 64) return;

  // Can only mark their own notification
  const marked = await db.notification.updateMany({
    where: { id, userId: user.id },
    data: { read: true },
  });
  if (marked.count === 0) {
    const other = await db.notification.findUnique({ where: { id }, select: { userId: true } });
    if (other && other.userId !== user.id) await reportForeign(user, "markNotificationReadAction", `notification ${id} belongs to another player`, other.userId);
  }
}

/** Marks all as read. */
export async function markAllNotificationsReadAction() {
  const user = await getCurrentUser();
  if (!user) return;

  await db.notification.updateMany({
    where: { userId: user.id, read: false },
    data: { read: true },
  });

  revalidatePath("/panel");
}

/**
 * Form-compatible "mark all as read".
 *
 * `markAllNotificationsReadAction` is called from the bell and takes no
 * argument; `ActionForm` expects `(prev, formData) => FormState`. Both do the
 * same job, their signatures differ.
 */
export async function markAllReadAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  await markAllNotificationsReadAction();
  revalidatePath("/panel/notifications");
  return { ok: "" };
}
