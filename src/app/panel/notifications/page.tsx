import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale, getT } from "@/i18n";
import { dateTime } from "@/lib/datetime";
import { Icon, type IconName } from "@/components/icon";
import { ActionForm } from "@/components/form";
import { markAllReadAction } from "@/lib/notify-actions";
import { localizeNotification } from "@/lib/notify";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.dock.notifications };
}

/**
 * Notification history.
 *
 * The bell only showed the last few and they disappeared once marked as read;
 * the answer to "when did the founder load the tokens?" was kept nowhere.
 * This is the full list.
 *
 * The game server uses the same table too: the site notifications shown when
 * entering a world in the game also appear here.
 */

/** Notification kind -> icon and colour. */
const KIND: Record<string, { icon: IconName; className: string }> = {
  TOPUP: { icon: "token", className: "text-gold-400" },
  TRADE: { icon: "cart", className: "text-grass-400" },
  MODERATION: { icon: "shield", className: "text-lava-400" },
  GAME: { icon: "world", className: "text-gem-400" },
  SYSTEM: { icon: "info", className: "text-ink-400" },
};

export default async function NotificationsPage() {
  const [user, t, locale] = await Promise.all([requireUser(), getT(), getLocale()]);

  const [rows, unread] = await Promise.all([
    db.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    db.notification.count({ where: { userId: user.id, read: false } }),
  ]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-kicker">{t.nav.panel}</p>
          <h1 className="gt-title mt-2 text-2xl sm:text-3xl">{t.dock.notifications}</h1>
          <p className="mt-2 text-sm text-ink-400">
            {unread > 0 ? `${unread} ${t.notifications.unread}` : t.notifications.allRead}
          </p>
        </div>

        {unread > 0 && (
          <ActionForm
            action={markAllReadAction}
            submitLabel={t.dock.markAllRead}
            className=""
            submitClassName="btn btn-ghost btn-sm"
          >
            <span className="sr-only">{t.dock.markAllRead}</span>
          </ActionForm>
        )}
      </header>

      {rows.length === 0 ? (
        <div className="card p-12 text-center">
          <Icon name="bell" size={34} className="mx-auto text-ink-600" />
          <p className="mt-3 font-semibold">{t.dock.noNotifications}</p>
        </div>
      ) : (
        <div className="card overflow-hidden">
          {rows.map((row) => {
            const meta = KIND[row.kind] ?? KIND.SYSTEM;
            const text = localizeNotification(row, t);
            const body = (
              <>
                <span
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[color:var(--color-line)] bg-night-900 ${meta.className}`}
                >
                  <Icon name={meta.icon} size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-2">
                    <b className="text-[13px] font-semibold text-ink-100">{text.title}</b>
                    {!row.read && (
                      <span className="chip chip-active text-[9px]">{t.notifications.new}</span>
                    )}
                  </span>
                  {text.body && (
                    <span className="mt-1 block text-[12px] leading-relaxed text-ink-400">
                      {text.body}
                    </span>
                  )}
                  <span className="mt-1 block font-mono text-[10px] text-ink-600">
                    {dateTime(row.createdAt, locale)}
                  </span>
                </span>
                {row.href && <Icon name="chevronRight" size={14} className="shrink-0 text-ink-600" />}
              </>
            );

            const className = `row flex items-start gap-3 ${row.read ? "" : "bg-grass-400/4"}`;

            return row.href ? (
              <Link key={row.id} href={row.href} className={className}>
                {body}
              </Link>
            ) : (
              <div key={row.id} className={className}>
                {body}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
