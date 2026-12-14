"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import {
  chatPulseAction,
  deleteChatAction,
  fetchChatAction,
  sendChatAction,
} from "@/lib/chat-actions";
import { CHAT_MAX_LENGTH, type ChatMessageView } from "@/lib/chat-config";
import { clock } from "@/lib/datetime";
import { canActOn } from "@/lib/roles";
import type { Locale } from "@/i18n/config";
import type { FormState } from "@/lib/actions";
import { Icon } from "@/components/icon";
import { RoleName, roleTextStyle } from "@/components/role-name";
import { isStaff } from "@/lib/roles";
import { clearChatAction, setChatEnabledAction } from "@/lib/staff-actions";

/** While the window is open the feed refreshes at this interval. */
const OPEN_REFRESH_MS = 4000;
/** While closed it only asks "is there a new message". */
const CLOSED_REFRESH_MS = 20000;
/** Last seen message - so the badge does not reset when the page changes. */
const SEEN_KEY = "ogt_chat_seen";

export type ChatRailLabels = {
  chat: string;
  send: string;
  sending: string;
  placeholder: string;
  empty: string;
  close: string;
  open: string;
  support: string;
  beta: string;
  onlineNow: string;
  deleted: string;
  delete: string;
  deleteConfirm: string;
  rules: string;
  closedNotice: string;
  closeChat: string;
  openChat: string;
  clearAll: string;
  clearConfirm: string;
  rule1: string;
  rule2: string;
  rule3: string;
};

function readSeen(): string {
  try {
    return localStorage.getItem(SEEN_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeSeen(id: string) {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    // private window / blocked storage - the badge stays correct only on this page
  }
}

/**
 * The chat window in the bottom right corner.
 *
 * This is the ONLY place for chat: the separate `/sohbet` page was removed,
 * the same window opens and closes on every page. It is drawn only for a
 * signed-in user (see chat-rail-host.tsx); server actions also ask for a
 * session separately.
 *
 * - While closed, a one-line poll every 20 s: the unread badge.
 * - While open, the feed every 4 s; no requests at all while the tab is in the background.
 * - Esc closes it, and the input is focused when it opens.
 * - On a phone it opens full width from the bottom.
 */
export function ChatRail({
  labels,
  locale,
  me,
  defaultOpen = false,
}: {
  labels: ChatRailLabels;
  locale: Locale;
  me: { id: string; role: string };
  /** The "open the chat panel automatically" preference from settings. */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [active, setActive] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [unread, setUnread] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [closed, setClosed] = useState(false);
  const staff = isStaff(me.role);
  const [state, formAction] = useActionState(sendChatAction, {} as FormState);

  const listRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const stickToBottom = useRef(true);

  const load = useCallback(async () => {
    try {
      const feed = await fetchChatAction();
      if (!feed.signedIn) {
        // The session dropped (logout, ban) - the window closes
        setOpen(false);
        return;
      }
      setMessages(feed.messages);
      setActive(feed.activeCount);
      setClosed(Boolean(feed.closed));
      setLoaded(true);
      const newest = feed.messages.at(-1)?.id;
      if (newest) writeSeen(newest);
      setUnread(false);
    } catch {
      // temporary error - retried on the next round
    }
  }, []);

  const pulse = useCallback(async () => {
    try {
      const p = await chatPulseAction();
      if (p.latestId && !p.mine && p.latestId !== readSeen()) setUnread(true);
    } catch {
      // temporary error
    }
  }, []);

  // Polling: the feed when open, a heartbeat when closed; it stops while the tab is hidden
  useEffect(() => {
    const run = open ? load : pulse;
    const every = open ? OPEN_REFRESH_MS : CLOSED_REFRESH_MS;
    let id: ReturnType<typeof setInterval> | undefined;

    const start = () => {
      if (id) return;
      void run();
      id = setInterval(run, every);
    };
    const stop = () => {
      if (id) clearInterval(id);
      id = undefined;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [open, load, pulse]);

  // On open focus the input; close with Esc and return to the button
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // If the user has scrolled up to read an old message, do not force them down
  useEffect(() => {
    const list = listRef.current;
    if (!open || !list || !stickToBottom.current) return;
    list.scrollTop = list.scrollHeight;
  }, [messages, open]);

  // Send succeeded: clear the field, refresh the feed immediately
  useEffect(() => {
    if (state?.ok !== "") return;
    formRef.current?.reset();
    stickToBottom.current = true;
    void load();
  }, [state, load]);

  const onScroll = () => {
    const list = listRef.current;
    if (!list) return;
    stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
  };

  const remove = async (formData: FormData) => {
    if (!window.confirm(labels.deleteConfirm)) return;
    await deleteChatAction(formData);
    await load();
  };

  return (
    <>
      {open && (
        <section
          id="ogt-chat"
          className="gt-chat-rail"
          role="dialog"
          aria-modal="false"
          aria-label={labels.chat}
        >
          <div className="gt-panel flex min-h-0 flex-1 flex-col overflow-hidden">
            <header className="gt-panel-title justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/nav/chat.png" alt="" width={18} height={18} draggable={false} className="select-none [image-rendering:pixelated]" />
                <span className="truncate">{labels.chat}</span>
                <span className="gt-beta">{labels.beta}</span>
              </span>
              <span className="flex shrink-0 items-center gap-0.5">
                <span className="me-1.5 flex items-center gap-1.5 font-sans text-xs font-semibold text-ink-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-grass-400" aria-hidden />
                  {active} {labels.onlineNow}
                </span>
                {staff && (
                  <>
                    {/* Staff: close/open the chat and clear all of it */}
                    <button
                      type="button"
                      onClick={async () => {
                        const fd = new FormData();
                        fd.set("on", closed ? "1" : "0");
                        await setChatEnabledAction(fd);
                        await load();
                      }}
                      className={`grid h-9 w-9 place-items-center rounded-lg transition-colors hover:bg-white/10 ${closed ? "text-lava-400 hover:text-ink-100" : "text-ink-300 hover:text-ink-100"}`}
                      aria-label={closed ? labels.openChat : labels.closeChat}
                      title={closed ? labels.openChat : labels.closeChat}
                    >
                      <Icon name={closed ? "unlock" : "lock"} size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(labels.clearConfirm)) return;
                        await clearChatAction();
                        await load();
                      }}
                      className="grid h-9 w-9 place-items-center rounded-lg transition-colors hover:bg-white/10 text-ink-300 hover:text-lava-400"
                      aria-label={labels.clearAll}
                      title={labels.clearAll}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowRules((v) => !v)}
                  className="grid h-9 w-9 place-items-center rounded-lg transition-colors hover:bg-white/10 text-ink-300 hover:text-ink-100"
                  aria-label={labels.rules}
                  aria-expanded={showRules}
                  title={labels.rules}
                >
                  <Icon name="info" size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="grid h-9 w-9 place-items-center rounded-lg transition-colors hover:bg-white/10 text-ink-300 hover:text-ink-100"
                  aria-label={labels.close}
                >
                  <Icon name="close" size={15} />
                </button>
              </span>
            </header>

            {showRules && (
              <ul className="space-y-1 border-b border-[color:var(--color-line)] px-3 py-2 text-xs text-ink-400">
                {[labels.rule1, labels.rule2, labels.rule3].map((rule) => (
                  <li key={rule} className="flex gap-2">
                    <span className="text-grass-400" aria-hidden>•</span>
                    {rule}
                  </li>
                ))}
              </ul>
            )}

            <div
              ref={listRef}
              onScroll={onScroll}
              className="gt-chat-dark min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-2 py-2"
              aria-live="polite"
              aria-relevant="additions"
            >
              {!loaded ? (
                <div className="space-y-2 p-2" aria-hidden>
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="sk h-4 rounded" style={{ width: `${55 + ((i * 17) % 40)}%` }} />
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <p className="py-8 text-center text-sm text-ink-500">{labels.empty}</p>
              ) : (
                messages.map((m) => (
                  <ChatLine key={m.id} m={m} me={me} locale={locale} labels={labels} onDelete={remove} />
                ))
              )}
            </div>

            <div className="border-t border-[color:var(--color-line)] p-2">
              {closed && (
                <p className="mb-2 rounded-md border border-gold-400/30 bg-gold-400/10 px-2.5 py-1.5 text-xs text-gold-400">
                  <Icon name="lock" size={12} className="mr-1 inline" />
                  {labels.closedNotice}
                </p>
              )}
              {state?.error && (
                <p role="alert" className="mb-2 rounded-md border border-[#ff786f33] bg-[#ff786f14] px-2.5 py-1.5 text-xs text-lava-400">
                  {state.error}
                </p>
              )}
              <form ref={formRef} action={formAction} className="flex gap-2">
                <input
                  ref={inputRef}
                  name="text"
                  maxLength={CHAT_MAX_LENGTH}
                  autoComplete="off"
                  enterKeyHint="send"
                  required
                  disabled={closed && !staff}
                  className="field min-w-0 flex-1 text-sm"
                  placeholder={labels.placeholder}
                  aria-label={labels.placeholder}
                />
                <SendButton send={labels.send} sending={labels.sending} />
              </form>
            </div>
          </div>
        </section>
      )}

      {/* The buttons at the bottom right: live support and chat */}
      <div className="gt-dock">
        <Link href="/support" className="gt-icon-btn" aria-label={labels.support} title={labels.support}>
{/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/nav/support.png" alt="" width={26} height={26} draggable={false} className="select-none [image-rendering:pixelated]" />
        </Link>

        <button
          ref={toggleRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="gt-icon-btn"
          data-active={open || undefined}
          aria-label={open ? labels.close : labels.open}
          title={labels.chat}
          aria-expanded={open}
          aria-controls="ogt-chat"
        >
{/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/nav/chat.png" alt="" width={26} height={26} draggable={false} className="select-none [image-rendering:pixelated]" />
          {unread && !open && <span className="gt-dot" aria-hidden />}
        </button>
      </div>
    </>
  );
}

function SendButton({ send, sending }: { send: string; sending: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="gt-btn gt-btn-sm shrink-0 gap-1.5" aria-busy={pending}>
      {/* The game's Megaphone (item 2480) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/items/id/2480.png" alt="" width={22} height={22} draggable={false} className="gt-send-icon select-none [image-rendering:pixelated]" />
      {pending ? sending : send}
    </button>
  );
}

function ChatLine({
  m,
  me,
  locale,
  labels,
  onDelete,
}: {
  m: ChatMessageView;
  me: { id: string; role: string };
  locale: Locale;
  labels: ChatRailLabels;
  onDelete: (formData: FormData) => Promise<void>;
}) {
  const time = clock(new Date(m.createdAt), locale);

  if (m.deleted) {
    return (
      <p className="px-1.5 py-0.5 text-xs italic text-ink-600">
        <span className="font-mono not-italic">{time}</span> {m.growId} — {labels.deleted}
      </p>
    );
  }

  // Same rule as on the server: your own message, or you outrank the author
  const canDelete = m.userId === me.id || canActOn(me, { id: m.userId, role: m.role });

  return (
    <div className="group flex items-baseline gap-2 rounded px-1.5 py-1 text-[15px] leading-relaxed hover:bg-white/5">
      <span className="shrink-0 font-mono text-[11px] font-semibold text-ink-600">{time}</span>
      <p className="min-w-0 flex-1 break-words">
        <RoleName growId={m.growId} role={m.role} size="sm" className="mr-1.5" titles={m.titles} />
        <span style={roleTextStyle(m.role)}>{m.text}</span>
      </p>
      {canDelete && (
        <form action={onDelete} className="shrink-0 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <input type="hidden" name="id" value={m.id} />
          <button type="submit" className="grid h-6 w-6 place-items-center rounded text-ink-500 hover:text-lava-400" aria-label={labels.delete} title={labels.delete}>
            <Icon name="close" size={12} />
          </button>
        </form>
      )}
    </div>
  );
}
