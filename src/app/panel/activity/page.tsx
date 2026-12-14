import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale, getT } from "@/i18n";
import { dateTime } from "@/lib/datetime";
import { num } from "@/lib/format";
import { Icon, type IconName } from "@/components/icon";
import { RequestStatus, type RequestState } from "@/components/request-status";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.panel.activity };
}

/**
 * Account activity.
 *
 * Four separate tables are merged into a single timeline:
 *
 *   ActivityLog   - in-game events (level, lock, XP)
 *   Order         - completed purchases
 *   TopUpRequest  - token purchase requests and their results
 *   Payout        - withdrawal requests
 *
 * Each of these used to sit in a corner of a different page; there was no
 * single answer to "what did I buy last month, how much did I withdraw".
 *
 * NO NUMBER IS MADE UP: everything is read from the database as it is.
 */

type Entry = {
  id: string;
  at: Date;
  icon: IconName;
  tone: string;
  title: string;
  detail?: string;
  state?: RequestState;
  stateLabel?: string;
};

export default async function HistoryPage() {
  const [user, t, locale] = await Promise.all([requireUser(), getT(), getLocale()]);

  const [logs, orders, topUps, payouts] = await Promise.all([
    db.activityLog.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    db.order.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    db.topUpRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    db.payout.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
  ]);

  const entries: Entry[] = [
    ...logs.map((row) => ({
      id: `log-${row.id}`,
      at: row.createdAt,
      icon: "world" as IconName,
      tone: "text-gem-400",
      title: row.message,
      detail: row.kind,
    })),
    ...orders.map((row) => ({
      id: `order-${row.id}`,
      at: row.createdAt,
      icon: "cart" as IconName,
      tone: "text-grass-400",
      title: row.label,
      detail: row.tokens ? `+${num(row.tokens)} OT · ${row.amountEur} EUR` : undefined,
    })),
    ...topUps.map((row) => ({
      id: `topup-${row.id}`,
      at: row.createdAt,
      icon: "token" as IconName,
      tone: "text-gold-400",
      title: row.summary || `${num(row.tokens)} OldToken`,
      detail: `${num(row.tokens)} OT · ${row.amountEur} EUR`,
      state: (row.status === "APPROVED"
        ? "APPROVED"
        : row.status === "REJECTED"
          ? "REJECTED"
          : "PENDING") as RequestState,
      stateLabel:
        row.status === "APPROVED"
          ? t.cart.approved
          : row.status === "REJECTED"
            ? t.cart.rejected
            : t.cart.pendingNote,
    })),
    ...payouts.map((row) => ({
      id: `payout-${row.id}`,
      at: row.createdAt,
      icon: "arrowUp" as IconName,
      tone: "text-mythic-400",
      title: `${num(row.tokens)} OT`,
      detail: `${row.netEur} EUR · -${row.feePercent}%`,
      state: (row.status === "PAID"
        ? "PAID"
        : row.status === "REJECTED"
          ? "REJECTED"
          : "PENDING") as RequestState,
      stateLabel:
        row.status === "PAID"
          ? t.payout.paid
          : row.status === "REJECTED"
            ? t.payout.rejected
            : t.payout.waiting,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <div className="space-y-6">
      <header>
        <p className="section-kicker">{t.nav.panel}</p>
        <h1 className="gt-title mt-2 text-2xl sm:text-3xl">{t.panel.activity}</h1>
        <p className="mt-2 text-sm text-ink-400">{t.history.subtitle}</p>
      </header>

      {entries.length === 0 ? (
        <div className="card p-12 text-center">
          <Icon name="clock" size={34} className="mx-auto text-ink-600" />
          <p className="mt-3 font-semibold">{t.history.empty}</p>
        </div>
      ) : (
        <div className="card overflow-hidden">
          {entries.map((entry) => (
            <div key={entry.id} className="row flex items-start gap-3">
              <span
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[color:var(--color-line)] bg-night-900 ${entry.tone}`}
              >
                <Icon name={entry.icon} size={16} />
              </span>

              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-ink-100">{entry.title}</p>
                {entry.detail && (
                  <p className="mt-0.5 font-mono text-[11px] text-ink-500">{entry.detail}</p>
                )}
                <p className="mt-1 font-mono text-[10px] text-ink-600">
                  {dateTime(entry.at, locale)}
                </p>
              </div>

              {entry.state && entry.stateLabel && (
                <RequestStatus className="shrink-0" state={entry.state} label={entry.stateLabel} />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
