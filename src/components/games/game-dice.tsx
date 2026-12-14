"use client";

import { useRef, useState } from "react";
import { DICE_MAX_WINS, DICE_MIN_WINS, diceMult, diceWins, maxBetFor, payoutOf } from "@/lib/games-config";
import { wl } from "@/lib/format";
import { dur, ease, sfx, tween } from "./fx";
import { BetBox, GameLayout, Recent, Stat, multText, type GameCtx, StepButtons, Sprite } from "./shared";

/** Dice: a number 0.00-99.99; win under (or over) the target. Lower chance, higher multiplier. */

const fix = (n: number) => (n / 100).toFixed(2);

export function Dice({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const [over, setOver] = useState(false);
  const [target, setTarget] = useState(5000);
  const [marker, setMarker] = useState<{ n: number; win: boolean } | null>(null);
  const [pos, setPos] = useState(5000);
  const [bump, setBump] = useState(0);
  const lastSlide = useRef(0);

  const lo = over ? 9_999 - DICE_MAX_WINS : DICE_MIN_WINS;
  const hi = over ? 9_999 - DICE_MIN_WINS : DICE_MAX_WINS;
  const clampT = (t: number, o = over) => Math.max(o ? 9_999 - DICE_MAX_WINS : DICE_MIN_WINS, Math.min(o ? 9_999 - DICE_MIN_WINS : DICE_MAX_WINS, Math.round(t)));
  const wins = diceWins(target, over);
  const mult = diceMult(target, over);
  const max = maxBetFor(mult);
  const bet = Math.min(ctx.bet, max);

  async function show(n: number, win: boolean) {
    const from = marker ? marker.n : pos;
    setMarker({ n: from, win: false });
    let last = Math.floor(from / 500);
    await tween(dur(800), (p) => {
      const v = from + (n - from) * p;
      setPos(v);
      const b = Math.floor(v / 500);
      if (b !== last) {
        last = b;
        sfx.tick(0.8 + v / 20000);
      }
    }, ease.outBack);
    setPos(n);
    setMarker({ n, win });
    setBump((b) => b + 1);
  }

  function slide(t: number) {
    setTarget(clampT(t));
    const now = performance.now();
    if (now - lastSlide.current > 45) {
      lastSlide.current = now;
      sfx.tick(0.6 + t / 20000);
    }
  }

  const flip = () => {
    const o = !over;
    setOver(o);
    setTarget(clampT(9_999 - target, o));
  };

  const recent = ctx.history.filter((h) => h.game === "DICE").slice(0, 12).map((h) => ({
    key: h.id, text: fix(h.result), tone: h.payout > 0 ? "win" as const : "lose" as const,
  }));

  const pct = (n: number) => `${(n / 9999) * 100}%`;
  const winLeft = over ? pct(target) : "0%";
  const winWidth = over ? `${100 - (target / 9999) * 100}%` : pct(target);

  return (
    <GameLayout
      action={
        <>
          <button type="button" className="gx-go" disabled={ctx.busy} onClick={() => ctx.play({ game: "DICE", bet, target, over }, (r) => show(r[0].outcome.result, r[0].outcome.payout > 0))}>
            {ctx.busy ? "…" : <><Sprite src="/items/dice-block.png" size={20} className="inline-block align-[-4px]" /> {L.rollDice}</>}
          </button>
        </>
      }
      controls={
        <>
          <BetBox ctx={ctx} max={max} />
          <div className="grid grid-cols-2 gap-1.5">
            <Stat label={L.multiplier} tone="gold">{multText(mult)}</Stat>
            <Stat label={L.winChance}>{(wins / 100).toFixed(2)}%</Stat>
          </div>
          <div>
            <span className="gx-label">{over ? L.rollOver : L.rollUnder}</span>
            <div className="flex gap-1.5">
              <div className="min-w-0 flex-1">
                <StepButtons disabled={ctx.busy} onStep={(d) => setTarget(clampT(target + d * 100))}>
                  <input
                    className="gx-field"
                    inputMode="decimal"
                    value={fix(target)}
                    disabled={ctx.busy}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value.replace(",", ".")) * 100);
                      if (Number.isFinite(v)) setTarget(clampT(v));
                    }}
                  />
                </StepButtons>
              </div>
              <button type="button" className="gx-chip shrink-0 px-3 text-sm" disabled={ctx.busy} onClick={flip} title={over ? L.rollUnder : L.rollOver}>⇄</button>
            </div>
          </div>
          <Stat label={L.profit} tone="good">+{wl(Math.max(0, payoutOf(bet, mult) - bet))}</Stat>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage flex h-[340px] flex-col justify-center px-5 sm:h-[440px] sm:px-10">
            <div className="mb-8 text-center">
              <div key={bump} className={`font-display text-6xl font-bold tabular-nums sm:text-7xl ${marker ? (marker.win ? "gx-pop text-grass-300" : "gx-pop text-lava-400") : "text-[#8a6a48]"}`}>
                {marker ? fix(marker.n) : "00.00"}
              </div>
            </div>
            <div className="relative pt-12">
              {/* the result marker */}
              <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2" style={{ left: pct(pos) }}>
                <div className={`flex h-10 w-14 items-center justify-center rounded-lg font-mono text-sm font-black shadow-lg ${marker?.win ? "bg-grass-500 text-white" : marker ? "bg-lava-500 text-white" : "bg-[#5a3e27] text-[#e2cfae]"}`}>
                  {fix(Math.round(pos))}
                </div>
                <div className={`mx-auto h-0 w-0 border-x-[7px] border-t-[8px] border-x-transparent ${marker?.win ? "border-t-grass-500" : marker ? "border-t-lava-500" : "border-t-[#5a3e27]"}`} />
              </div>
              <div className="relative h-4 rounded-full bg-lava-500/80 shadow-[inset_0_2px_4px_#0006]">
                <div className="absolute inset-y-0 rounded-full bg-grass-500" style={{ left: winLeft, width: winWidth }} />
              </div>
              <input
                type="range"
                min={lo}
                max={hi}
                value={target}
                disabled={ctx.busy}
                onChange={(e) => slide(Number(e.target.value))}
                className="absolute inset-x-0 bottom-[-6px] h-7 w-full cursor-pointer appearance-none bg-transparent accent-[#ffd04a] [&::-webkit-slider-thumb]:h-7 [&::-webkit-slider-thumb]:w-7 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-lg [&::-webkit-slider-thumb]:border-4 [&::-webkit-slider-thumb]:border-[#1b1300] [&::-webkit-slider-thumb]:bg-gold-400 [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:w-6 [&::-moz-range-thumb]:rounded-lg [&::-moz-range-thumb]:bg-gold-400"
                aria-label={over ? L.rollOver : L.rollUnder}
              />
              <div className="mt-7 flex justify-between font-mono text-[11px] text-[#c9ad86]">
                {[0, 25, 50, 75, 100].map((n) => <span key={n}>{n}</span>)}
              </div>
            </div>
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" disabled={ctx.busy} onClick={() => { if (over) flip(); }} className="gx-chip px-4 py-1.5 text-xs" aria-pressed={!over}>{L.rollUnder}</button>
              <button type="button" disabled={ctx.busy} onClick={() => { if (!over) flip(); }} className="gx-chip px-4 py-1.5 text-xs" aria-pressed={over}>{L.rollOver}</button>
            </div>
          </div>
        </div>
      }
    />
  );
}
