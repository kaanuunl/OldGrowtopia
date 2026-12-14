"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { LOCALES, LOCALE_META, type Locale } from "@/i18n/config";
import { setLocaleAction } from "@/lib/settings-actions";
import { Icon } from "@/components/icon";
import { Flag } from "@/components/flag";

/**
 * The language picker in the top bar.
 *
 * A native <select> is not used: when closed it shows the FULL text of the
 * selected option ("TR · Türkçe") and overflowed the top bar with 11 languages.
 * When the width was fixed, the text got cut off in the middle.
 *
 * Instead we have our own dropdown: only the flag and abbreviation while
 * closed, the full name when open. The form is submitted when a choice is made.
 */
export function LocaleSwitcher({ current }: { current: Locale }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const meta = LOCALE_META[current];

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

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="gt-icon-btn"
        aria-label={meta.label}
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        <Flag locale={current} size={18} />
        <span className="font-mono text-[11px] font-bold">{meta.short}</span>
        <Icon name="chevronDown" size={12} className="opacity-60" />
      </button>

      {open && (
        <div
          role="listbox"
          className="gt-panel absolute end-0 z-50 mt-2 max-h-[70vh] w-56 overflow-y-auto p-1.5"
        >
          <form action={setLocaleAction}>
            <input type="hidden" name="next" value={pathname} />

            {LOCALES.map((l) => {
              const m = LOCALE_META[l];
              const active = l === current;

              return (
                <button
                  key={l}
                  type="submit"
                  name="locale"
                  value={l}
                  role="option"
                  aria-selected={active}
                  className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm transition ${
                    active
                      ? "bg-[#3f8023] text-white"
                      : "text-ink-300 hover:bg-white/6 hover:text-ink-100"
                  }`}
                >
                  <Flag locale={l} size={20} />
                  <span className="min-w-0 flex-1 truncate">{m.label}</span>
                  <span className="shrink-0 text-xs text-ink-400">{m.short}</span>
                </button>
              );
            })}
          </form>
        </div>
      )}
    </div>
  );
}

/**
 * The wide language picker on the settings page.
 *
 * There is plenty of room here; each language appears with its own flag and full name.
 */
export function LocaleChoice({ current }: { current: Locale }) {
  const pathname = usePathname();

  return (
    <form action={setLocaleAction} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <input type="hidden" name="next" value={pathname} />
      {LOCALES.map((l) => {
        const meta = LOCALE_META[l];
        const active = l === current;
        return (
          <button
            key={l}
            type="submit"
            name="locale"
            value={l}
            className={`flex min-h-14 items-center gap-3 rounded-xl border px-4 py-3 text-start transition ${
              active
                ? "border-[#a57a4f] bg-[#5c3f25]"
                : "border-[color:var(--color-line)] bg-night-900 hover:border-[#a57a4f]"
            }`}
          >
            <Flag locale={l} size={24} />
            <span className="min-w-0 flex-1">
              <span
                className={`block truncate text-sm font-bold ${
                  active ? "text-white" : ""
                }`}
              >
                {meta.label}
              </span>
              <span className="block text-xs text-ink-400">{meta.short}</span>
            </span>
            {active && <Icon name="check" size={13} className="text-grass-400" />}
          </button>
        );
      })}
    </form>
  );
}
