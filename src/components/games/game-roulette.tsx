"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ROULETTE_MULT, ROULETTE_STRIP, maxBetFor, rouletteColor, type RouletteColor } from "@/lib/games-config";
import { dur, ease, sfx, tween } from "./fx";
import { BetBox, GameLayout, LockIcon, Recent, multText, type GameCtx } from "./shared";

/** Roulette: a strip of 15 slots rolls under the marker (red/black 2x, green 14x). */

const TILE = 76;
const LAPS = 10;

const TILE_CLASS: Record<RouletteColor, string> = {
  RED: "bg-gradient-to-b from-[#ff6b5e] to-[#c9372d] text-white shadow-[inset_0_-4px_0_#8e2119]",
  BLACK: "bg-gradient-to-b from-[#3a4060] to-[#241a12] text-[#fff1dc] shadow-[inset_0_-4px_0_#170f09]",
  GREEN: "bg-gradient-to-b from-[#8fe25a] to-[#3f9029] text-white shadow-[inset_0_-4px_0_#2b661c]",
};

export function Roulette({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const box = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const pos = useRef(7 + ROULETTE_STRIP.length); // the slot under the marker (starts on green)
  const [landed, setLanded] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const tiles = useMemo(() => Array.from({ length: LAPS }, () => ROULETTE_STRIP).flat(), []);

  const offsetFor = (i: number) => -(i * TILE + TILE / 2 - (box.current?.clientWidth ?? 600) / 2);
  const place = (x: number) => {
    if (strip.current) strip.current.style.transform = `translate3d(${x}px,0,0)`;
  };
  useEffect(() => {
    place(offsetFor(pos.current));
    const onResize = () => place(offsetFor(pos.current));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function show(slot: number) {
    setLanded(null);
    setRolling(true);
    const from = (Math.round(pos.current) % ROULETTE_STRIP.length) + ROULETTE_STRIP.length;
    const to = (LAPS - 3) * ROULETTE_STRIP.length + ROULETTE_STRIP.indexOf(slot as (typeof ROULETTE_STRIP)[number]);
    const jitter = (Math.random() - 0.5) * 0.7;
    const x0 = offsetFor(from);
    const x1 = offsetFor(to + jitter);
    let lastIdx = from;
    sfx.whoosh();
    await tween(dur(5600), (p) => {
      const x = x0 + (x1 - x0) * p;
      place(x);
      const idx = Math.round(-(x - (box.current?.clientWidth ?? 600) / 2) / TILE - 0.5);
      if (idx !== lastIdx) {
        lastIdx = idx;
        sfx.tick(1 - p * 0.35);
      }
    }, ease.reel);
    // Settle onto the centre of the slot.
    const x2 = offsetFor(to);
    const xs = offsetFor(to + jitter);
    await tween(dur(260), (p) => place(xs + (x2 - xs) * p), ease.inOutCubic);
    pos.current = to;
    setLanded(to);
    setRolling(false);
  }

  const recent = ctx.history.filter((h) => h.game === "ROULETTE").slice(0, 14).map((h) => {
    const c = rouletteColor(h.result);
    return { key: h.id, text: String(h.result), tone: c === "RED" ? "red" as const : c === "BLACK" ? "black" as const : "green" as const };
  });

  const bets: [RouletteColor, string][] = [["RED", L.red], ["GREEN", L.green], ["BLACK", L.black]];
  const max = maxBetFor(ROULETTE_MULT.GREEN);

  return (
    <GameLayout
      action={
        <>
          <p className="text-xs text-[#c9ad86]">{L.pickColor}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {bets.map(([c, name]) => (
              <button
                key={c}
                type="button"
                disabled={ctx.busy}
                onClick={() => ctx.play({ game: "ROULETTE", bet: ctx.bet, color: c }, (r) => show(r[0].outcome.result))}
                className={`flex items-center justify-between rounded-xl px-4 py-3 font-display text-base font-bold transition hover:brightness-110 disabled:opacity-60 ${TILE_CLASS[c]}`}
              >
                <span>{name}</span>
                <span className="rounded-md bg-black/25 px-2 py-0.5 font-mono text-sm">{multText(ROULETTE_MULT[c])}</span>
              </button>
            ))}
          </div>
        </>
      }
      controls={
        <>
          <BetBox ctx={ctx} max={max} />
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div ref={box} className="gx-stage py-6">
            <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-20 bg-gradient-to-r from-[#170f09] to-transparent" />
            <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-20 bg-gradient-to-l from-[#170f09] to-transparent" />
            <div className="pointer-events-none absolute left-1/2 top-0 z-20 -translate-x-1/2">
              <svg width="22" height="14" viewBox="0 0 22 14"><path d="M0 0 H22 L11 14Z" fill="#ffd04a" /></svg>
            </div>
            <div className="pointer-events-none absolute bottom-0 left-1/2 z-20 -translate-x-1/2">
              <svg width="22" height="14" viewBox="0 0 22 14"><path d="M0 14 H22 L11 0Z" fill="#ffd04a" /></svg>
            </div>
            <div className="pointer-events-none absolute inset-y-3 left-1/2 z-20 w-[3px] -translate-x-1/2 rounded bg-gold-400 shadow-[0_0_14px_#ffd04acc]" />
            <div ref={strip} className="flex will-change-transform">
              {tiles.map((slot, i) => (
                <div key={i} className="shrink-0 px-1" style={{ width: TILE }}>
                  <div
                    className={`relative flex h-[72px] flex-col items-center justify-center rounded-xl font-display text-2xl font-bold transition-transform duration-300 ${TILE_CLASS[rouletteColor(slot)]} ${landed === i ? "z-10 scale-110 gx-glow" : ""}`}
                  >
                    {slot === 0 ? <LockIcon amount={1} size={26} /> : slot}
                  </div>
                </div>
              ))}
            </div>
            {rolling && <div className="pointer-events-none absolute right-3 top-2 z-20 text-[11px] font-bold uppercase tracking-wider text-[#c9ad86]">{L.spinning}</div>}
          </div>
        </div>
      }
    />
  );
}
