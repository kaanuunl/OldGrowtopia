"use client";

import { useEffect, useState } from "react";
import { GtIcon } from "@/components/gt-icon";

/**
 * The lock balance in the profile box: WL -> DL -> BGL when clicked.
 *
 * 100 World Lock = 1 Diamond Lock, 100 Diamond Lock = 1 Blue Gem Lock
 * (the in-game conversion). The choice is remembered in the browser. Whole
 * locks only: what does not make a whole DL/BGL is written out next to the
 * label (19,800 DL + 2 WL), never as a rounded fraction (19,800.02).
 */
const UNITS = [
  { key: "wl", label: "World Lock", div: 1, tone: "text-gold-300", icon: "worldLock" },
  { key: "dl", label: "Diamond Lock", div: 100, tone: "text-gem-400", icon: "diamondLock" },
  { key: "bgl", label: "Blue Gem Lock", div: 10_000, tone: "text-mythic-400", icon: "blueGemLock" },
] as const;
const STORE_KEY = "ogt_lock_unit";

/** The chance games announce the balance they show (stake out at once, payout at the end). */
export const SITE_WL_EVENT = "ogt:site-wl";

export function CurrencyCycle({ worldLocks: serverLocks, hint, live = false, compact = false }: { worldLocks: number; hint: string; live?: boolean; compact?: boolean }) {
  const [index, setIndex] = useState(0);
  const [override, setOverride] = useState<number | null>(null);
  // A fresh server value wins over the last live one.
  useEffect(() => setOverride(null), [serverLocks]);
  useEffect(() => {
    if (!live) return;
    const on = (e: Event) => {
      const v = (e as CustomEvent<number>).detail;
      if (Number.isSafeInteger(v) && v >= 0) setOverride(v);
    };
    window.addEventListener(SITE_WL_EVENT, on);
    return () => window.removeEventListener(SITE_WL_EVENT, on);
  }, [live]);
  const worldLocks = override ?? serverLocks;

  useEffect(() => {
    try {
      const saved = UNITS.findIndex((u) => u.key === localStorage.getItem(STORE_KEY));
      if (saved >= 0) setIndex(saved);
    } catch {
      // storage is blocked: starts with WL
    }
  }, []);

  const unit = UNITS[index];
  const fmt = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
  const whole = Math.floor(worldLocks / unit.div);
  const rest = worldLocks - whole * unit.div;
  const restDl = Math.floor(rest / 100), restWl = rest % 100;
  const extra = [restDl ? `${fmt.format(restDl)} DL` : "", restWl ? `${fmt.format(restWl)} WL` : ""].filter(Boolean).join(" ");
  // compact: 1953106 -> "1.95M" (the side column); the full figure stays in the label
  const shown = compact ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: whole >= 1e6 ? 2 : 1 }).format(whole) : fmt.format(whole);

  const next = () => {
    const i = (index + 1) % UNITS.length;
    setIndex(i);
    try {
      localStorage.setItem(STORE_KEY, UNITS[i].key);
    } catch {
      // ignore
    }
  };

  return (
    <button
      type="button"
      onClick={next}
      className="w-full py-2.5 transition hover:bg-white/5"
      title={hint}
      aria-label={`${shown} ${unit.label}${extra ? ` + ${extra}` : ""} - ${hint}`}
    >
      <span className={`flex items-center justify-center gap-1.5 font-display text-base font-bold tabular-nums ${unit.tone}`}>
        <GtIcon name={unit.icon} size="sm" />
        {shown}
      </span>
      <span className="mt-0.5 block text-[11px] text-ink-400">{unit.label}{extra ? ` + ${extra}` : ""}</span>
    </button>
  );
}
