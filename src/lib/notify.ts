import { db } from "@/lib/db";

/**
 * Notifications.
 *
 * The site and the game use the same table: something that happens in the game
 * (a world was locked, a trade completed) shows on the site, and something that
 * happens on the site (tokens loaded, a ban) shows in the game. So the two
 * sides share the same events.
 */

export const NOTIFICATION_KINDS = [
  "TOPUP",
  "TRADE",
  "MODERATION",
  "SYSTEM",
  "GAME",
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** A user's unread-notification list holds this many entries. */
export const NOTIFICATION_LIMIT = 30;

export type NewNotification = {
  userId: string;
  kind: NotificationKind;
  /** Fallback text (English) - when `key` is given, the dictionary is used for display. */
  title: string;
  body?: string;
  /** Address to go to on click. If empty the notification is not clickable. */
  href?: string;
  /** Dictionary key: `notify.<key>Title` and (if any) `notify.<key>Body`. */
  key?: string;
  /** Values of placeholders such as `{n}` in the key. */
  vars?: Record<string, string | number>;
};

function row(input: Omit<NewNotification, "userId">) {
  return {
    kind: input.kind,
    title: input.title,
    body: input.body ?? "",
    href: input.href ?? "",
    key: input.key ?? "",
    vars: JSON.stringify(input.vars ?? {}),
  };
}

/**
 * Creates a notification.
 *
 * Does not throw: a notification is a side effect and must not break the
 * main operation (token load, ban).
 */
export async function notify(input: NewNotification) {
  await db.notification
    .create({ data: { userId: input.userId, ...row(input) } })
    .catch(() => undefined);
}

/** The same notification to several people. */
export async function notifyMany(userIds: string[], input: Omit<NewNotification, "userId">) {
  if (!userIds.length) return;

  await db.notification
    .createMany({ data: userIds.map((userId) => ({ userId, ...row(input) })) })
    .catch(() => undefined);
}

/**
 * Turns a notification into text in the reader's language.
 *
 * If there is no key or it is not found in the dictionary, the fallback
 * text in the record remains.
 */
export function localizeNotification(
  n: { title: string; body: string; key: string; vars: string },
  t: { x: (key: string, vars?: Record<string, string | number>) => string },
): { title: string; body: string } {
  if (!n.key) return { title: n.title, body: n.body };
  let vars: Record<string, string | number> = {};
  try {
    const parsed = JSON.parse(n.vars || "{}") as unknown;
    if (parsed && typeof parsed === "object") vars = parsed as Record<string, string | number>;
  } catch {
    // broken variable - placeholders stay as they are
  }
  const titleKey = `notify.${n.key}Title`;
  const bodyKey = `notify.${n.key}Body`;
  const title = t.x(titleKey, vars);
  const body = t.x(bodyKey, vars);
  return {
    title: title === titleKey ? n.title : title,
    body: body === bodyKey ? n.body : body,
  };
}

/** Sends a notification to staff (ADMIN and above). */
export async function notifyStaff(input: Omit<NewNotification, "userId">) {
  const staff = await db.user
    .findMany({ where: { role: { in: ["ADMIN", "DEVELOPER", "FOUNDER"] } }, select: { id: true } })
    .catch(() => []);

  await notifyMany(
    staff.map((s) => s.id),
    input,
  );
}

/** Sends a notification only to the founder (DEVELOPER). */
export async function notifyFounder(input: Omit<NewNotification, "userId">) {
  const founders = await db.user
    .findMany({ where: { role: { in: ["DEVELOPER", "FOUNDER"] } }, select: { id: true } })
    .catch(() => []);

  await notifyMany(
    founders.map((f) => f.id),
    input,
  );
}

/** A user's latest notifications and the unread count. */
export async function inbox(userId: string) {
  const [items, unread] = await Promise.all([
    db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: NOTIFICATION_LIMIT,
    }),
    db.notification.count({ where: { userId, read: false } }),
  ]);

  return { items, unread };
}
