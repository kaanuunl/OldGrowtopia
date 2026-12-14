"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CONSENT_COOKIE, parseConsent, type ConsentChoice } from "@/lib/consent";

/**
 * The cookie banner. Asks once (again when CONSENT_VERSION changes or the
 * visitor opens the cookie settings); with "all" every page change is counted
 * by a beacon to /api/pv. "Necessary only" counts nothing.
 */
type Labels = { title: string; body: string; acceptAll: string; necessaryOnly: string; policy: string };

const OPEN_EVENT = "ogt:cookie-settings";

function readChoice(): ConsentChoice | null {
  const raw = document.cookie.split(/;\s*/).find((c) => c.startsWith(`${CONSENT_COOKIE}=`));
  return parseConsent(raw ? decodeURIComponent(raw.slice(CONSENT_COOKIE.length + 1)) : null);
}

export function CookieConsent({ labels }: { labels: Labels }) {
  const [choice, setChoice] = useState<ConsentChoice | null>(null);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const current = readChoice();
    setChoice(current);
    setOpen(current === null);
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, reopen);
    return () => window.removeEventListener(OPEN_EVENT, reopen);
  }, []);

  useEffect(() => {
    if (choice === "all" && pathname) navigator.sendBeacon?.("/api/pv", pathname);
  }, [choice, pathname]);

  const decide = async (next: ConsentChoice) => {
    setOpen(false);
    try {
      await fetch("/api/consent", { method: "POST", body: next, credentials: "same-origin" });
    } catch {
      /* not saved: the banner asks again on the next visit */
    }
    setChoice(readChoice());
  };

  if (!open) return null;
  return (
    <div role="dialog" aria-label={labels.title} className="fixed inset-x-0 bottom-0 z-[90] p-3 sm:p-4">
      <div className="gt-panel mx-auto max-w-3xl gap-4 p-4 sm:flex sm:items-center">
        <div className="text-sm text-ink-200">
          <p className="font-semibold text-white">{labels.title}</p>
          <p className="mt-1">
            {labels.body}{" "}
            <Link href="/terms#cookies" className="gt-link">{labels.policy}</Link>
          </p>
        </div>
        <div className="mt-3 flex shrink-0 gap-2 sm:mt-0">
          <button type="button" className="gt-btn gt-btn-sm" onClick={() => decide("all")}>{labels.acceptAll}</button>
          <button type="button" className="gt-btn gt-btn-sm gt-btn-wood" onClick={() => decide("necessary")}>{labels.necessaryOnly}</button>
        </div>
      </div>
    </div>
  );
}

/** Reopens the banner (footer and cookie policy). */
export function CookieSettingsButton({ label, className }: { label: string; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      {label}
    </button>
  );
}
