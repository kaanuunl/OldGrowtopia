import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { isStaff } from "@/lib/roles";
import { deleteTicketAction, fetchTicketAction, setTicketStatusAction } from "@/lib/support-actions";
import { staffDeleteLabels } from "@/i18n/staff-delete";
import { TicketThread } from "@/components/ticket-thread";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.support.title };
}

const STATUS_STYLE: Record<string, string> = {
  OPEN: "border-gem-400/30 bg-gem-400/10 text-gem-400",
  ANSWERED: "border-grass-400/30 bg-grass-400/10 text-grass-400",
  CLOSED: "border-white/10 text-ink-500",
};

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [t, ticket] = await Promise.all([getT(), fetchTicketAction(id)]);
  if (!ticket) notFound();

  const statusLabel =
    ticket.status === "OPEN" ? t.support.open : ticket.status === "ANSWERED" ? t.support.answered : t.support.closed;

  const categoryLabel =
    {
      GENERAL: t.support.catGeneral,
      ACCOUNT: t.support.catAccount,
      PAYMENT: t.support.catPayment,
      BUG: t.support.catBug,
      REPORT: t.support.catReport,
    }[ticket.category] ?? ticket.category;

  const closed = ticket.status === "CLOSED";

  return (
    <div className="max-w-3xl">
      <nav className="flex items-center gap-2 text-xs text-ink-500">
        <Link href="/support" className="hover:text-grass-400">
          {t.support.title}
        </Link>
        <span>/</span>
        <span className="truncate text-ink-300">{ticket.subject}</span>
      </nav>

      <header className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight">{ticket.subject}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className={`chip ${STATUS_STYLE[ticket.status] ?? STATUS_STYLE.CLOSED}`}>{statusLabel}</span>
            <span className="chip">{categoryLabel}</span>
            {isStaff(user.role) && <span className="chip font-mono">{ticket.owner}</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-2">
          <form action={setTicketStatusAction}>
            <input type="hidden" name="ticketId" value={ticket.id} />
            <input type="hidden" name="status" value={closed ? "OPEN" : "CLOSED"} />
            <button type="submit" className="gt-btn gt-btn-blue gt-btn-sm">
              {closed ? t.support.reopen : t.support.close}
            </button>
          </form>
          {/* Staff only: deleting removes the ticket for good (and its Discord post) */}
          {isStaff(user.role) && (
            <form action={deleteTicketAction} className="flex flex-col items-end gap-1" title={staffDeleteLabels(t.locale).deleteTicketHint}>
              <input type="hidden" name="ticketId" value={ticket.id} />
              <label className="flex items-center gap-1.5 text-[11px] text-ink-500">
                <input type="checkbox" name="confirm" value="1" required className="accent-lava-400" />
                {staffDeleteLabels(t.locale).deleteTicketConfirm}
              </label>
              <button type="submit" className="gt-btn gt-btn-sm border-lava-400/40 text-lava-400">
                {staffDeleteLabels(t.locale).deleteTicket}
              </button>
            </form>
          )}
        </div>
      </header>

      <div className="mt-6">
        <TicketThread
          locale={t.locale}
          initial={ticket}
          meGrowId={user.growId}
          labels={{
            reply: t.support.reply,
            replyPlaceholder: t.support.replyPlaceholder,
            staff: t.support.staff,
            you: t.support.you,
            closed: t.support.closed,
            sending: t.chat.sending,
          }}
        />
      </div>
    </div>
  );
}
