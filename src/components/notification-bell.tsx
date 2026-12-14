"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  fetchNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
  type NotificationView,
} from "@/lib/notify-actions";

const REFRESH_MS = 20_000;

export type BellLabels = {
  notifications: string;
  empty: string;
  markAllRead: string;
};

/**
 * The notification bell in the top bar.
 *
 * It used to be a floating button at the bottom right; it shared the same
 * corner with chat and both were cramped. Notifications moved to the top
 * bar, chat to the right panel.
 */
export function NotificationBell({ labels }: { labels: BellLabels }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationView[]>([]);
  const [unread, setUnread] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  /* The badge has to stay current even while the panel is closed */
  useEffect(() => {
    let alive = true;

    const tick = async () => {
      try {
        const feed = await fetchNotificationsAction();
        if (!alive) return;
        setItems(feed.items);
        setUnread(feed.unread);
      } catch {
        // temporary error - retried on the next round
      }
    };

    void tick();
    const id = setInterval(tick, REFRESH_MS);
    const onFocus = () => void tick();
    window.addEventListener("focus", onFocus);

    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);

    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function toggle() {
    const next = !open;
    setOpen(next);

    // On open everything counts as read; the badge resets immediately
    if (next && unread > 0) {
      await markAllNotificationsReadAction();
      setUnread(0);
      setItems((list) => list.map((n) => ({ ...n, read: true })));
    }
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => void toggle()}
        className="gt-icon-btn"
        aria-label={labels.notifications}
        aria-expanded={open}
      >
{/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/nav/bell.png" alt="" width={24} height={24} draggable={false} className="select-none [image-rendering:pixelated]" />
        {unread > 0 && <span className="gt-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>

      {open && (
        <div className="gt-panel absolute end-0 z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] overflow-hidden">
          <div className="gt-panel-title">{labels.notifications}</div>

          <div className="max-h-80 overflow-y-auto">
            {items.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-400">{labels.empty}</p>
            ) : (
              <ul className="divide-y divide-[color:var(--color-line)]">
                {items.map((n) => (
                  <li key={n.id}>
                    <Row item={n} onGo={() => setOpen(false)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ item, onGo }: { item: NotificationView; onGo: () => void }) {
  const body = (
    <div className={`px-4 py-3 ${item.read ? "" : "bg-[#5c3f25]"}`}>
      <p className="flex items-center gap-2 text-sm font-semibold text-ink-100">
        {!item.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-grass-400" />}
        {item.title}
      </p>
      {item.body && <p className="mt-0.5 text-xs leading-relaxed text-ink-300">{item.body}</p>}
    </div>
  );

  if (!item.href) return body;

  return (
    <Link
      href={item.href}
      onClick={() => {
        void markNotificationReadAction(item.id);
        onGo();
      }}
    >
      {body}
    </Link>
  );
}
