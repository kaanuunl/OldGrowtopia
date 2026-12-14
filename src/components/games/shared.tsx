"use client";

import { useEffect, useState } from "react";
import { MAX_BET, MIN_BET, type GameKind, type RoundInput, type StepInput } from "@/lib/games-config";
import type { PlayedRound, SharedCrashView, StepView } from "@/lib/games-play";
import { WL_PER_BGL, WL_PER_DL, wl } from "@/lib/format";
import type { GamesLabels } from "@/i18n/games";

/** Shared pieces of the chance games: the bet box, lock icons, the context every game gets. */

export type HistoryRow = {
  id: string;
  game: GameKind;
  bet: number;
  payout: number;
  choice: string;
  result: number;
  nonce: number;
  at: string;
};

export type PlayInput = RoundInput & { count?: number };
export type PlayOpts = {
  /** The page may send the next round while this one still animates (Plinko balls). */
  parallel?: boolean;
  /** No win banner and no end sound from the board: the game shows its own. */
  quiet?: boolean;
};

export type GameCtx = {
  L: GamesLabels;
  balance: number;
  busy: boolean;
  bet: number;
  setBet: (n: number) => void;
  play: (input: PlayInput, show: (rounds: PlayedRound[]) => Promise<void>, opts?: PlayOpts) => Promise<PlayedRound[] | null>;
  step: {
    active: StepView | null;
    busy: boolean;
    start: (input: StepInput) => Promise<StepView | null>;
    pick: (tile: number) => Promise<StepView | null>;
    cashOut: () => Promise<StepView | null>;
  };
  /** Shared Crash (one round for everyone): the board talks to the server, the game draws it. */
  shared: {
    state: () => Promise<SharedCrashView | null>;
    bet: (bet: number, auto: number) => Promise<boolean>;
    cashOut: (claimed: number) => Promise<{ payout: number; cashedAt: number; bet: number } | null>;
    /** While the player's bet is in the air: the lobby is locked, the live refresh waits. */
    lock: (on: boolean) => void;
    finished: (r: { seq: number; bet: number; payout: number; cashedAt: number; point: number }) => void;
  };
  history: HistoryRow[];
  /** The win banner and confetti over the game (used by games that end on their own, like Mines). */
  celebrate: (payout: number, mult: number, bet: number) => void;
};

export const multText = (mult100: number) => `${(mult100 / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`;

/** The lock sprite that fits an amount. */
export function LockIcon({ amount, size = 16, className = "" }: { amount: number; size?: number; className?: string }) {
  const src = amount >= WL_PER_BGL ? "/currency/blue-gem-lock.png" : amount >= WL_PER_DL ? "/currency/diamond-lock.png" : "/currency/world-lock.png";
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" width={size} height={size} className={`inline-block shrink-0 gx-pixel ${className}`} />;
}

/** A sprite under public/ (pixel art stays sharp). */
export function Sprite({ src, size, className = "" }: { src: string; size: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" width={size} height={size} draggable={false} className={`gx-pixel select-none ${className}`} />;
}

type Unit = "WL" | "DL" | "BGL";
const UNIT_WL: Record<Unit, number> = { WL: 1, DL: WL_PER_DL, BGL: WL_PER_BGL };
const UNIT_ICON: Record<Unit, string> = { WL: "/currency/world-lock.png", DL: "/currency/diamond-lock.png", BGL: "/currency/blue-gem-lock.png" };

/** The biggest lock an amount fills at least once. */
const unitFor = (wls: number): Unit => (wls >= WL_PER_BGL ? "BGL" : wls >= WL_PER_DL ? "DL" : "WL");
/** `wls` written in `unit`: 10,000 WL = "1" BGL, 250 WL = "2.5" DL (no trailing zeros). */
const inUnit = (wls: number, unit: Unit) => String(Number((wls / UNIT_WL[unit]).toFixed(unit === "BGL" ? 4 : unit === "DL" ? 2 : 0)));

/**
 * Bet input with ½ / 2× / min / max; keeps the bet inside this game's max. The amount is typed in
 * World, Diamond or Blue Gem Locks (the unit switch, its icon in the field): "1 BGL" shows 1 with
 * the Blue Gem Lock, not 10000. Rounds always stake whole World Locks.
 */
export function BetBox({ ctx, max = MAX_BET }: { ctx: GameCtx; max?: number }) {
  const { L, bet, setBet, busy, balance } = ctx;
  const top = Math.max(MIN_BET, Math.min(MAX_BET, max));
  const clamp = (n: number) => Math.max(MIN_BET, Math.min(top, Math.floor(n) || MIN_BET));
  const [unit, setUnit] = useState<Unit>(() => unitFor(bet));
  const [text, setText] = useState(() => inUnit(bet, unitFor(bet)));
  useEffect(() => {
    if (bet > top) setBet(top);
  }, [bet, top, setBet]);
  // When the bet changes from outside the field (½, 2×, quick buttons, the max), show it in a fitting unit.
  useEffect(() => {
    const typed = Math.round(Number(text.replace(",", ".")) * UNIT_WL[unit]);
    if (typed === bet) return;
    const u = bet < UNIT_WL[unit] ? unitFor(bet) : unit;
    setUnit(u);
    setText(inUnit(bet, u));
  }, [bet]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (wls: number, u?: Unit) => {
    const n = clamp(wls);
    let next = u ?? unit;
    if (n < UNIT_WL[next]) next = unitFor(n); // @note never "0.0001 BGL": a smaller lock instead
    setUnit(next);
    setText(inUnit(n, next));
    setBet(n);
  };
  // − at exactly one lock steps in the next smaller lock: 1 BGL -> 99 DL -> ... -> 1 DL -> 99 WL
  const stepDown = () => {
    const u: Unit = bet <= UNIT_WL[unit] && unit !== "WL" ? (unit === "BGL" ? "DL" : "WL") : unit;
    set(bet - UNIT_WL[u], u);
  };
  const type = (v: string) => {
    setText(v);
    const n = Number(v.replace(",", "."));
    if (Number.isFinite(n) && n > 0) setBet(clamp(Math.round(n * UNIT_WL[unit])));
  };
  const pickUnit = (u: Unit) => {
    setUnit(u);
    setText(inUnit(bet, u));
  };
  return (
    <div>
      <span className="gx-label">{L.bet}</span>
      {/* − amount + on one row (the field keeps room for the number in the narrow column) */}
      <div className="flex items-stretch gap-1.5">
        <button type="button" className="gx-chip w-10 shrink-0 text-lg" aria-label="−" disabled={busy || bet <= MIN_BET} onClick={stepDown}>−</button>
        <div className="relative min-w-0 flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={UNIT_ICON[unit]} alt="" width={18} height={18} className="gx-pixel pointer-events-none absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            inputMode="decimal"
            className="gx-field pl-8 pr-9 text-center"
            value={text}
            disabled={busy}
            aria-label={`${L.bet} (${unit})`}
            onChange={(e) => type(e.target.value)}
            onBlur={() => setText(inUnit(bet, unit))}
          />
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] font-bold text-[color:var(--gx-muted)]">{unit}</span>
        </div>
        <button type="button" className="gx-chip w-10 shrink-0 text-lg" aria-label="+" disabled={busy || bet >= top} onClick={() => set(bet + UNIT_WL[unit], unit)}>+</button>
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={L.bet}>
        {(["WL", "DL", "BGL"] as Unit[]).map((u) => (
          <button key={u} type="button" role="radio" aria-checked={unit === u} aria-pressed={unit === u} className="gx-chip flex items-center justify-center gap-1 py-1 text-[11px] disabled:opacity-35" disabled={busy || UNIT_WL[u] > top} onClick={() => pickUnit(u)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={UNIT_ICON[u]} alt="" width={14} height={14} className="gx-pixel" />
            {u}
          </button>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        {([
          ["½", bet / 2, undefined],
          ["2×", bet * 2, undefined],
          ["Min", MIN_BET, "WL"],
          ["1 DL", WL_PER_DL, "DL"],
          ["1 BGL", WL_PER_BGL, "BGL"],
          [L.max, Math.min(top, Math.max(MIN_BET, balance)), undefined],
        ] as [string, number, Unit | undefined][]).map(([label, n, u]) => (
          <button
            key={label}
            type="button"
            className="gx-chip py-1 text-[11px] disabled:opacity-35"
            disabled={busy || (u !== undefined && UNIT_WL[u] > top)}
            onClick={() => set(n, u ?? (label === "½" || label === "2×" ? undefined : unitFor(clamp(n))))}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-1 font-mono text-[11px] text-[color:var(--gx-muted)]">= {wl(bet)}{unit !== "WL" ? ` (${bet.toLocaleString("en-GB")} WL)` : ""}{bet >= top ? ` · ${L.max}` : ""}</p>
    </div>
  );
}

/** − and + beside a field (every amount the player sets). */
export function StepButtons({ onStep, disabled, children }: { onStep: (dir: -1 | 1) => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-stretch gap-1.5">
      <button type="button" className="gx-chip w-9 shrink-0 text-base" aria-label="−" disabled={disabled} onClick={() => onStep(-1)}>−</button>
      <div className="relative min-w-0 flex-1">{children}</div>
      <button type="button" className="gx-chip w-9 shrink-0 text-base" aria-label="+" disabled={disabled} onClick={() => onStep(1)}>+</button>
    </div>
  );
}

/** One step of a target multiplier (x100): 0.10x up to 10x, 1x up to 100x, 10x above. */
export function stepMult(t: number, dir: -1 | 1, min: number, max: number) {
  const size = (v: number) => (v < 1000 ? 10 : v < 10000 ? 100 : 1000);
  const step = dir > 0 ? size(t) : size(t - 1);
  const next = dir > 0 ? Math.floor(t / step) * step + step : Math.ceil(t / step) * step - step;
  return Math.max(min, Math.min(max, next));
}

/** A small readout: label over a value. */
export function Stat({ label, children, tone = "plain" }: { label: string; children: React.ReactNode; tone?: "plain" | "good" | "gold" }) {
  const color = tone === "good" ? "text-grass-300" : tone === "gold" ? "text-gold-300" : "text-[#fff6e6]";
  return (
    <div className="rounded-lg bg-[#1d140c] px-2.5 py-1.5">
      <div className="text-[10px] font-bold uppercase tracking-wide text-[#c9ad86]">{label}</div>
      <div className={`truncate font-mono text-sm font-bold ${color}`}>{children}</div>
    </div>
  );
}

/** The row of recent results above a stage. */
export function Recent({ items }: { items: { key: string; text: string; tone: "win" | "lose" | "red" | "black" | "green" }[] }) {
  if (!items.length) return null;
  const cls = {
    win: "bg-grass-500/90 text-white",
    lose: "bg-[#4a3320] text-[#cdb796]",
    red: "bg-lava-500 text-white",
    black: "bg-[#140f0a] text-[#f2e3c8]",
    green: "bg-grass-500 text-white",
  } as const;
  return (
    <div className="flex gap-1.5 overflow-hidden" aria-hidden>
      {items.map((it, i) => (
        <span key={it.key} className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${cls[it.tone]} ${i === 0 ? "gx-pop" : ""}`}>
          {it.text}
        </span>
      ))}
    </div>
  );
}

/** Two-column game layout: controls on the left, the stage on the right (stacked on phones). */
/**
 * A game: the controls panel and the stage. `action` (the game's Play / Open / Cash out buttons) sits
 * right under the stage's Bedrock floor, so on a phone it is there without scrolling past the bet
 * settings (owner, 2026-11-22).
 */
export function GameLayout({ controls, stage, action }: { controls: React.ReactNode; stage: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="grid gap-3 lg:grid-cols-[264px_minmax(0,1fr)]">
      <div className="gx-panel order-2 space-y-3 p-3.5 lg:order-1">{controls}</div>
      <div className="order-1 min-w-0 space-y-2.5 lg:order-2">
        {stage}
        {action && <div className="gx-action space-y-2">{action}</div>}
      </div>
    </div>
  );
}

/** A segmented choice (risk, rows, level...). */
export function Segmented<T extends string | number>({ value, options, onChange, disabled }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" aria-pressed={v === value} disabled={disabled} onClick={() => onChange(v)} className="gx-chip px-1 py-1.5 text-xs">
          {text}
        </button>
      ))}
    </div>
  );
}
