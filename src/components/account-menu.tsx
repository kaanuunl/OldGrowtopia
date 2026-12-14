"use client";

import { GameText } from "@/components/game-text";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";

export type AccountMenuLabels = {
  billing: string;
  settings: string;
  support: string;
  logout: string;
  level: string;
};

/**
 * Account menu.
 *
 * Opens when the user name is pressed: the plan page, settings and logout.
 * The plan name, level and support are not repeated here (the profile box and
 * the bottom-right buttons have them).
 *
 * Closes on an outside click and on Esc - an open menu does not lock the page.
 */
export function AccountMenu({
  growId,
  namePrefix = "",
  nameColor,
  labels,
  logout,
}: {
  growId: string;
  /** The staff mark before the name (`ROLE_META.prefix`, "@" for staff), as in the profile box and the game */
  namePrefix?: string;
  /** The role colour of the name (the same as the profile box: founder/developer orange, staff purple) */
  nameColor?: string;
  /** No longer shown (the profile box has them); kept so callers needn't change */
  planName?: string;
  planColor?: string;
  level?: number;
  labels: AccountMenuLabels;
  /** Logout server action; submitted as a form. */
  logout: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const shown = `${namePrefix}${growId}`;
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onClick = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={shown}
        className="gt-icon-btn gap-2 px-1.5 sm:px-2"
      >
        <span className="max-w-[9rem] overflow-hidden ps-1 text-sm text-white" style={nameColor ? { color: nameColor } : undefined}><GameText text={shown} /></span>
        <Icon name="chevronDown" size={14} className="hidden opacity-70 sm:block" />
      </button>

      {open && (
        <div
          role="menu"
          className="gt-panel absolute end-0 z-50 mt-2 w-60 overflow-hidden p-0"
        >
          {/* Plan, level and support are in the profile box and at the bottom right already: only what isn't */}
          <div className="gt-panel-title">
            <span className="overflow-hidden text-base text-white" style={nameColor ? { color: nameColor } : undefined}><GameText text={shown} /></span>
          </div>

          <nav className="p-2">
            <MenuLink href="/panel/plan" sprite="billing" label={labels.billing} onGo={() => setOpen(false)} />
            <MenuLink href="/panel/settings" sprite="settings" label={labels.settings} onGo={() => setOpen(false)} />
          </nav>

          <div className="border-t border-[color:var(--color-line)] p-2">
            {/* The EXIT sign from the game, with the white Main Door (item 6) every world is left through */}
            <form action={logout}>
              <button type="submit" className="gt-sign gt-sign-sm inline-flex w-full items-center justify-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/items/id/6.png" alt="" width={22} height={22} draggable={false} className="select-none [image-rendering:pixelated]" />
                {labels.logout}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuLink({
  href,
  sprite,
  label,
  onGo,
}: {
  href: string;
  /** The side menu's Growtopia item for the same page (public/nav) */
  sprite: "billing" | "settings";
  label: string;
  onGo: () => void;
}) {
  return (
    <Link
      href={href}
      role="menuitem"
      onClick={onGo}
      className="gt-nav-link"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/nav/${sprite}.png`} alt="" width={18} height={18} draggable={false} className="shrink-0 select-none [image-rendering:pixelated]" />
      {label}
    </Link>
  );
}
