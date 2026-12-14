"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { fetchTicketAction, replyTicketAction, type TicketView } from "@/lib/support-actions";
import type { FormState } from "@/lib/actions";
import { Alert } from "@/components/form";
import { dateTime } from "@/lib/datetime";
import type { Locale } from "@/i18n/config";
import { Icon } from "@/components/icon";

const REFRESH_MS = 6000;

type Labels = {
  reply: string;
  replyPlaceholder: string;
  staff: string;
  you: string;
  closed: string;
  sending: string;
};

/** Live support conversation - fetches new replies by itself. */
export function TicketThread({
  initial,
  meGrowId,
  labels,
  locale,
}: {
  initial: TicketView;
  meGrowId: string;
  labels: Labels;
  locale: Locale;
}) {
  const [ticket, setTicket] = useState(initial);
  const [state, formAction] = useActionState(replyTicketAction, {} as FormState);
  const formRef = useRef<HTMLFormElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastId = useRef(initial.messages.at(-1)?.id ?? "");

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const fresh = await fetchTicketAction(initial.id);
        if (alive && fresh) setTicket(fresh);
      } catch {
        // temporary error
      }
    };
    const id = setInterval(tick, REFRESH_MS);
    const onFocus = () => void tick();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [initial.id]);

  useEffect(() => {
    const newest = ticket.messages.at(-1)?.id ?? "";
    if (newest !== lastId.current) {
      lastId.current = newest;
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [ticket.messages]);

  useEffect(() => {
    if (state?.ok === "") formRef.current?.reset();
  }, [state]);

  const closed = ticket.status === "CLOSED";

  return (
    <div className="gt-panel overflow-hidden">
      <div className="max-h-[55vh] space-y-3 overflow-y-auto p-5">
        {ticket.messages.map((m) => {
          const mine = m.growId === meGrowId;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-xl border px-4 py-3 ${
                  m.fromStaff
                    ? "border-gold-400/25 bg-gold-400/8"
                    : mine
                      ? "border-grass-400/25 bg-grass-400/8"
                      : "border-white/8 bg-white/3"
                }`}
              >
                <div className="mb-1 flex items-center gap-2">
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      m.fromStaff ? "text-gold-400" : mine ? "text-grass-400" : "text-ink-300"
                    }`}
                  >
                    {m.fromStaff && <Icon name="star" size={11} filled className="mr-1 inline text-gold-400" />}
                    {mine ? labels.you : m.growId}
                  </span>
                  {m.fromStaff && <span className="chip">{labels.staff}</span>}
                  <span className="ml-auto text-[10px] text-ink-600">
                    {dateTime(new Date(m.createdAt), locale)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-200">
                  {m.text}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <div className="border-t border-white/8 p-4">
        {closed ? (
          <p className="text-center text-sm text-ink-500">{labels.closed}</p>
        ) : (
          <>
            {state?.error && (
              <div className="mb-2">
                <Alert kind="error">{state.error}</Alert>
              </div>
            )}
            <form ref={formRef} action={formAction} className="flex gap-2">
              <input type="hidden" name="ticketId" value={ticket.id} />
              <textarea
                name="text"
                required
                rows={2}
                maxLength={2000}
                className="field flex-1 resize-none"
                placeholder={labels.replyPlaceholder}
                aria-label={labels.replyPlaceholder}
              />
              <ReplyButton label={labels.reply} sending={labels.sending} />
            </form>
          </>
        )}
      </div>
    </div>
  );
}

function ReplyButton({ label, sending }: { label: string; sending: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="btn btn-primary self-end">
      {pending ? sending : label}
    </button>
  );
}
