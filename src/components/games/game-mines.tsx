"use client";

import { useEffect, useRef, useState } from "react";
import { maxBetFor, MINES_MAX, MINES_MIN, MINES_TILES, minesMult, payoutOf } from "@/lib/games-config";
import { wl } from "@/lib/format";
import { sfx } from "./fx";
import { Mine } from "./lobby";
import { BetBox, GameLayout, Sprite, Stat, multText, type GameCtx } from "./shared";

/** Mines: 25 tiles, 1-24 mines. Every gem raises the multiplier; a mine takes the bet. */

const QUICK = [1, 3, 5, 10, 24];

export function Mines({ ctx }: { ctx: GameCtx }) {
  const { L, step } = ctx;
  const last = step.active?.game === "MINES" ? step.active : null;
  const [minesPick, setMinesPick] = useState<number>(last ? Number(last.choice) : 3);
  // A finished round stays on the board until the mine count changes.
  const view = last && (last.status === "ACTIVE" || Number(last.choice) === minesPick) ? last : null;
  const active = view?.status === "ACTIVE";
  const mines = active ? Number(view!.choice) : minesPick;
  const [shake, setShake] = useState(0);
  const [popTile, setPopTile] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const safeCount = view ? view.picks.length - (view.busted ? 1 : 0) : 0;

  useEffect(() => {
    // Keep the current step of the multiplier strip in view.
    const box = strip.current;
    const el = box?.querySelector<HTMLElement>("[data-now]");
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [safeCount]);

  async function pick(tile: number) {
    if (!active || step.busy || view!.picks.includes(tile)) return;
    const v = await step.pick(tile);
    if (!v) return;
    setPopTile(tile);
    if (v.busted) {
      sfx.boom();
      setShake((n) => n + 1);
    } else sfx.gem(v.picks.length);
  }

  async function start() {
    const v = await step.start({ game: "MINES", bet: ctx.bet, mines: minesPick });
    if (v) {
      setPopTile(null);
      sfx.start();
    }
  }

  function randomPick() {
    if (!view) return;
    const free = Array.from({ length: MINES_TILES }, (_, i) => i).filter((i) => !view.picks.includes(i));
    if (free.length) void pick(free[Math.floor(Math.random() * free.length)]);
  }

  const board = view?.board as number[] | null | undefined;
  const done = view?.status === "DONE";
  const steps = Array.from({ length: MINES_TILES - mines }, (_, i) => i + 1);

  return (
    <GameLayout
      action={
        <>
          {active ? (
            <>
              <div className="grid grid-cols-3 gap-1.5">
                <Stat label={L.current} tone="gold">{view!.mult ? multText(view!.mult) : "—"}</Stat>
                <Stat label={L.nextMult}>{view!.next ? multText(view!.next) : "—"}</Stat>
                <Stat label={L.gemsLeft}>{MINES_TILES - mines - safeCount}</Stat>
              </div>
              <button type="button" className="gx-go" data-tone="gold" disabled={step.busy || safeCount < 1} onClick={() => step.cashOut()}>
                {L.cashOut} {safeCount ? `· ${wl(payoutOf(view!.bet, view!.mult))}` : ""}
              </button>
              <button type="button" className="gx-chip w-full py-2 text-sm" disabled={step.busy} onClick={randomPick}><Sprite src="/items/dice-block.png" size={16} className="inline-block align-[-4px]" /> {L.randomPick}</button>
              <p className="text-[11px] text-[#c9ad86]">{L.stepHint}</p>
            </>
          ) : (
            <button type="button" className="gx-go" disabled={ctx.busy} onClick={start}>{L.start}</button>
          )}
        </>
      }
      controls={
        <>
          <BetBox ctx={{ ...ctx, busy: ctx.busy || active }} max={maxBetFor(200)} />
          <div>
            <span className="gx-label">{L.minesCount}: <b className="text-[#fff6e6]">{mines}</b></span>
            <input type="range" min={MINES_MIN} max={MINES_MAX} value={mines} disabled={ctx.busy || active} onChange={(e) => setMinesPick(Number(e.target.value))} className="w-full accent-[#ffd04a]" />
            <div className="mt-1 grid grid-cols-5 gap-1">
              {QUICK.map((q) => (
                <button key={q} type="button" className="gx-chip py-1 text-xs" aria-pressed={mines === q} disabled={ctx.busy || active} onClick={() => setMinesPick(q)}>{q}</button>
              ))}
            </div>
          </div>
        </>
      }
      stage={
        <div className="gx-stage space-y-3 p-3 sm:p-4">
          <div ref={strip} className="relative flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
            {steps.map((k) => {
              const now = k === safeCount;
              return (
                <span key={k} data-now={now ? "" : undefined} className={`shrink-0 rounded-md px-2 py-1 font-mono text-[11px] font-bold ${now ? "bg-grass-500 text-white" : k < safeCount ? "bg-grass-600/30 text-grass-300" : "bg-[#1d140c] text-[#c9ad86]"}`}>
                  {multText(minesMult(mines, k))}
                </span>
              );
            })}
          </div>
          <div key={shake} className={`mx-auto grid max-w-[440px] grid-cols-5 gap-2 ${shake ? "gx-shake" : ""}`}>
            {Array.from({ length: MINES_TILES }, (_, t) => {
              const isPick = !!view?.picks.includes(t);
              const isMine = board ? board.includes(t) : false;
              let content: React.ReactNode = null;
              let cls = "gx-tile";
              if (isPick && !(done && isMine)) {
                content = <Sprite src="/currency/gems-purple.png" size={34} className={popTile === t ? "gx-pop" : ""} />;
                cls = "rounded-[10px] bg-gradient-to-b from-[#3c6e2a] to-[#2b4f1f] shadow-[0_3px_0_#1b3313]";
              } else if (isPick && isMine) {
                content = <span className="gx-pop inline-flex"><Mine size={40} /></span>;
                cls = "rounded-[10px] bg-gradient-to-b from-[#ff6b5e] to-[#b8322a] shadow-[0_3px_0_#7a1d17]";
              } else if (done && board) {
                content = isMine ? <span className="inline-flex"><Mine size={34} /></span> : <Sprite src="/currency/gems-purple.png" size={24} className="opacity-30" />;
                cls = isMine ? "rounded-[10px] bg-[#4a2230] shadow-[inset_0_0_0_2px_#7a3040]" : "rounded-[10px] bg-[#2e2015]";
              }
              return (
                <button
                  key={t}
                  type="button"
                  disabled={!active || isPick || step.busy}
                  onClick={() => pick(t)}
                  className={`flex aspect-square items-center justify-center ${cls}`}
                  aria-label={`${t + 1}`}
                >
                  {content}
                </button>
              );
            })}
          </div>
          {done && (
            <div className={`gx-pop mx-auto w-fit rounded-xl px-5 py-2 text-center font-display text-lg font-bold ${view!.busted ? "bg-lava-500/20 text-lava-300" : "bg-grass-500/20 text-grass-300"}`}>
              {view!.busted ? `${L.lost}: ${wl(view!.bet)}` : `${L.won}: ${wl(view!.payout)} (${multText(view!.mult)})`}
            </div>
          )}
        </div>
      }
    />
  );
}
