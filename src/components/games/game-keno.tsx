"use client";

import { useState } from "react";
import { KENO_MAX_PICKS, KENO_NUMBERS, KENO_TABLE, MAX_BET, maxBetFor } from "@/lib/games-config";
import { dur, sfx, sleep } from "./fx";
import { BetBox, GameLayout, Recent, multText, type GameCtx, Sprite } from "./shared";

/** Keno: pick 1-10 of 40 numbers; 10 are drawn one by one; the more hits, the higher the multiplier. */

export function Keno({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const [picks, setPicks] = useState<number[]>([]);
  const [drawn, setDrawn] = useState<number[]>([]);
  const [hits, setHits] = useState<number | null>(null);

  const toggle = (n: number) => {
    if (ctx.busy) return;
    setDrawn([]);
    setHits(null);
    setPicks((p) => (p.includes(n) ? p.filter((x) => x !== n) : p.length >= KENO_MAX_PICKS ? p : [...p, n]));
    sfx.click();
  };
  const auto = () => {
    const want = picks.length || KENO_MAX_PICKS;
    const pool = Array.from({ length: KENO_NUMBERS }, (_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    setPicks(pool.slice(0, want));
    setDrawn([]);
    setHits(null);
    sfx.click();
  };

  async function show(draw: number[], chosen: number[]) {
    setDrawn([]);
    setHits(null);
    let h = 0;
    const order = [...draw].sort(() => Math.random() - 0.5);
    for (const n of order) {
      await sleep(dur(170));
      setDrawn((d) => [...d, n]);
      if (chosen.includes(n)) {
        h++;
        sfx.gem(h * 2);
      } else sfx.tick(0.9);
    }
    await sleep(dur(150));
    setHits(h);
  }

  const table = picks.length ? KENO_TABLE[picks.length] : [];
  const max = picks.length ? maxBetFor(Math.max(...table)) : MAX_BET;
  const bet = Math.min(ctx.bet, max);
  const recent = ctx.history.filter((h) => h.game === "KENO").slice(0, 12).map((h) => ({
    key: h.id, text: `${h.result}/${h.choice.split(",").length}`, tone: h.payout > 0 ? "win" as const : "lose" as const,
  }));

  return (
    <GameLayout
      action={
        <>
          <button
            type="button"
            className="gx-go"
            disabled={ctx.busy || !picks.length}
            onClick={() => {
              const chosen = [...picks];
              void ctx.play({ game: "KENO", bet, picks: chosen }, (r) => show(r[0].outcome.detail ?? [], chosen));
            }}
          >
            {ctx.busy ? "…" : L.play}
          </button>
        </>
      }
      controls={
        <>
          <BetBox ctx={ctx} max={max} />
          <p className="text-xs text-[#c9ad86]">{L.kenoPick} · <b className="text-[#fff6e6]">{picks.length}/{KENO_MAX_PICKS}</b></p>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className="gx-chip py-2 text-sm" disabled={ctx.busy} onClick={auto}><Sprite src="/items/dice-block.png" size={16} className="inline-block align-[-4px]" /> {L.autoPick}</button>
            <button type="button" className="gx-chip py-2 text-sm" disabled={ctx.busy || !picks.length} onClick={() => { setPicks([]); setDrawn([]); setHits(null); }}>{L.clear}</button>
          </div>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage space-y-3 p-3 sm:p-4">
            <div className="mx-auto grid max-w-[560px] grid-cols-8 gap-1.5 sm:gap-2">
              {Array.from({ length: KENO_NUMBERS }, (_, n) => {
                const picked = picks.includes(n);
                const isDrawn = drawn.includes(n);
                let cls = "gx-tile text-[#e2cfae]";
                if (picked && isDrawn) cls = "rounded-[10px] bg-gradient-to-b from-[#ffe17a] to-[#f2b632] text-[#2a1a00] shadow-[0_3px_0_#c98a16] gx-pop";
                else if (isDrawn) cls = "rounded-[10px] bg-gradient-to-b from-[#7a2e2a] to-[#4f1c19] text-lava-300 shadow-[0_3px_0_#2e0f0d] gx-pop";
                else if (picked) cls = "rounded-[10px] bg-gradient-to-b from-[#7a4fc9] to-[#553196] text-white shadow-[0_3px_0_#3a1f6b]";
                return (
                  <button key={n} type="button" disabled={ctx.busy} onClick={() => toggle(n)} className={`flex aspect-square items-center justify-center font-display text-base font-bold sm:text-lg ${cls}`}>
                    {n + 1}
                  </button>
                );
              })}
            </div>
            {picks.length > 0 ? (
              <div className="flex flex-wrap justify-center gap-1">
                {table.map((m, h) => (
                  <span key={h} className={`rounded-md px-2 py-1 text-center font-mono text-[11px] font-bold ${hits === h ? (m > 0 ? "bg-grass-500 text-white gx-pop" : "bg-lava-500 text-white gx-pop") : m > 0 ? "bg-[#1d140c] text-[#fff6e6]" : "bg-[#1d140c] text-[#8a6a48]"}`}>
                    <span className="block text-[9px] font-normal text-current opacity-70">{h} {L.hits}</span>
                    {multText(m)}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-center text-xs text-[#c9ad86]">{L.kenoPick}</p>
            )}
          </div>
        </div>
      }
    />
  );
}
