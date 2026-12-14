import type { Metadata } from "next";
import { timeAgo } from "@/lib/datetime";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { isStaff as isStaffRole } from "@/lib/roles";

import { createTicketAction } from "@/lib/support-actions";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icon";
import { PLAN_RANK, getPlan } from "@/lib/plans";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.support.title, description: t.support.subtitle };
}

const STATUS_STYLE: Record<string, string> = {
  OPEN: "border-gem-400/30 bg-gem-400/10 text-gem-400",
  ANSWERED: "border-grass-400/30 bg-grass-400/10 text-grass-400",
  CLOSED: "border-white/10 text-ink-500",
};

export default async function SupportPage() {
  const [t, user] = await Promise.all([getT(), requireUser()]);

  const staff = isStaffRole(user?.role);
  /*
    ORDERING.

    `status: "asc"` used to sort alphabetically (ANSWERED, CLOSED, OPEN): open
    tickets fell to the END and, since only the first 30 records are taken,
    might never show up. Now open tickets come first; in the staff list, among
    those with the same status, the priority support plan (Super Supporter) comes first.
  */
  const STATUS_RANK: Record<string, number> = { OPEN: 0, ANSWERED: 1, CLOSED: 2 };
  const rows = user
    ? await db.supportTicket.findMany({
        where: staff ? { status: { not: "CLOSED" } } : { userId: user.id },
        orderBy: { updatedAt: "desc" },
        take: 200,
        include: {
          user: { select: { growId: true, plan: true } },
          _count: { select: { messages: true } },
        },
      })
    : [];
  const closed = user && staff
    ? await db.supportTicket.findMany({
        where: { status: "CLOSED" },
        orderBy: { updatedAt: "desc" },
        take: 20,
        include: {
          user: { select: { growId: true, plan: true } },
          _count: { select: { messages: true } },
        },
      })
    : [];
  const tickets = [...rows, ...closed]
    .sort(
      (a, b) =>
        (STATUS_RANK[a.status] ?? 3) - (STATUS_RANK[b.status] ?? 3) ||
        (staff ? (PLAN_RANK[getPlan(a.user.plan).id] ?? 2) - (PLAN_RANK[getPlan(b.user.plan).id] ?? 2) : 0) ||
        b.updatedAt.getTime() - a.updatedAt.getTime(),
    )
    .slice(0, staff ? 100 : 30);

  const statusLabel = (s: string) =>
    s === "OPEN" ? t.support.open : s === "ANSWERED" ? t.support.answered : t.support.closed;

  const categories = [
    ["GENERAL", t.support.catGeneral],
    ["ACCOUNT", t.support.catAccount],
    ["PAYMENT", t.support.catPayment],
    ["BUG", t.support.catBug],
    ["REPORT", t.support.catReport],
  ];

  return (
    <div className="max-w-5xl">
      <header className="max-w-2xl">
        <h1 className="gt-title text-2xl sm:text-3xl">{t.support.title}</h1>
      </header>

      {!user ? (
        <div className="card mt-8 flex flex-wrap items-center justify-between gap-4 p-6">
          <p className="text-sm text-ink-300">{t.support.loginRequired}</p>
          <Link href="/login" className="gt-btn">
            {t.common.login}
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
          {/* Tickets */}
          <section className="order-2 lg:order-1">
            <div className="flex items-center justify-between">
              <h2 className="gt-h2">
                {staff ? t.support.allTickets : t.support.myTickets}
              </h2>
              <span className="chip">{tickets.length}</span>
            </div>

            {tickets.length === 0 ? (
              <div className="card mt-4 p-12 text-center">
                <Icon name="chat" size={38} className="mx-auto text-ink-600" />
                <p className="mt-3 font-semibold">{t.support.noTickets}</p>
              </div>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {tickets.map((ticket) => (
                  <li key={ticket.id}>
                    <Link href={`/support/${ticket.id}`} className="card card-hover block p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="min-w-0 flex-1 truncate font-semibold">{ticket.subject}</span>
                        <span className={`chip ${STATUS_STYLE[ticket.status] ?? STATUS_STYLE.CLOSED}`}>
                          {statusLabel(ticket.status)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] text-ink-500">
                        {staff && <span className="font-mono text-ink-400">{ticket.user.growId} · </span>}
                        {(ticket._count.messages === 1 ? t.support.messageOne : t.support.messageMany).replace("{n}", String(ticket._count.messages))} · {timeAgo(ticket.updatedAt, t.locale)}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* New ticket */}
          <aside className="order-1 lg:order-2">
            <div className="card sticky top-24 p-5">
              <h2 className="gt-h2">
                {t.support.newTicket}
              </h2>

              <div className="mt-4">
                <ActionForm action={createTicketAction} submitLabel={t.support.send} pendingLabel="...">
                  <div>
                    <label className="label" htmlFor="subject">
                      {t.support.subject}
                    </label>
                    <input
                      id="subject"
                      name="subject"
                      required
                      maxLength={120}
                      className="field"
                      placeholder={t.support.subjectPlaceholder}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="category">
                      {t.support.category}
                    </label>
                    <select id="category" name="category" defaultValue="GENERAL" className="field">
                      {categories.map(([value, label]) => (
                        <option key={value} value={value} className="bg-night-850">
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="message">
                      {t.support.message}
                    </label>
                    <textarea
                      id="message"
                      name="message"
                      required
                      rows={5}
                      maxLength={2000}
                      className="field resize-y"
                      placeholder={t.support.messagePlaceholder}
                    />
                  </div>
                </ActionForm>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
