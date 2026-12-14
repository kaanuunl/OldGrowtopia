"use client";

import { GameText } from "@/components/game-text";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/i18n/config";
import { LocaleSwitcher } from "@/components/locale-switcher";

type NavLink = { href: string; label: string };

export function MobileNav({
  links,
  authed,
  growId,
  locale,
  labels,
}: {
  links: NavLink[];
  authed: boolean;
  growId?: string;
  locale: Locale;
  labels: { openMenu: string; login: string; register: string; panel: string };
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={labels.openMenu}
        aria-expanded={open}
        className="gt-icon-btn"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          {open ? (
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          ) : (
            <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
          )}
        </svg>
      </button>

      {open && (
        <div className="gt-panel absolute inset-x-0 top-full z-50 mt-2 p-3">
          <nav className="flex flex-col gap-1">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="gt-nav-link text-[15px]"
              >
                {l.label}
              </Link>
            ))}

            <div className="mt-2 border-t border-[color:var(--color-line)] pt-3">
              <LocaleSwitcher current={locale} />
            </div>

            <div className="mt-3 grid gap-2">
              {authed ? (
                <Link href="/panel" onClick={() => setOpen(false)} className="gt-btn gt-btn-block">
                  <GameText text={growId ?? ""} className="text-white" />
                  <span aria-hidden>·</span>
                  {labels.panel}
                </Link>
              ) : (
                <>
                  <Link href="/register" onClick={() => setOpen(false)} className="gt-btn gt-btn-block">
                    {labels.register}
                  </Link>
                  <Link href="/login" onClick={() => setOpen(false)} className="gt-btn gt-btn-blue gt-btn-block">
                    {labels.login}
                  </Link>
                </>
              )}
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}
