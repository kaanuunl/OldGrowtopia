"use client";

import { useState } from "react";
import {
  maxBetFor, TOWER_FLOORS, TOWER_LEVELS, TOWER_LEVEL_IDS, payoutOf, towersMult, type TowerLevel,
} from "@/lib/games-config";
import { wl } from "@/lib/format";
import { sfx } from "./fx";
import { Mine } from "./lobby";
import { BetBox, GameLayout, LockIcon, Segmented, Sprite, Stat, multText, type GameCtx } from "./shared";

/** Towers: climb 8 floors; each floor hides bombs. Cash out any time after the first floor. */

export function Towers({ ctx }: { ctx: GameCtx }) {
  const { L, step } = ctx;
  const last = step.active?.game === "TOWERS" ? step.active : null;
  const [levelPick, setLevelPick] = useState<TowerLevel>((last?.choice as TowerLevel) ?? "MEDIUM");
  // A finished round stays on the board until the level changes.
  const view = last && (last.status === "ACTIVE" || last.choice === levelPick) ? last : null;
  const active = view?.status === "ACTIVE";
  const level = (active ? view!.choice : levelPick) as TowerLevel;
  const { tiles } = TOWER_LEVELS[level];
  const [flash, setFlash] = useState<{ floor: number; tile: number } | null>(null);
  const floor = view && active ? view.picks.length : -1;
  const board = view?.board as number[][] | null | undefined;

  async function pick(tile: number) {
    if (!active || step.busy) return;
    const f = floor;
    const v = await step.pick(tile);
    if (!v) return;
    setFlash({ floor: f, tile });
    if (v.busted) sfx.boom();
    else sfx.gem(f + 1);
  }

  async function start() {
    const v = await step.start({ game: "TOWERS", bet: ctx.bet, level: levelPick });
    if (v) {
      setFlash(null);
      sfx.start();
    }
  }

  const payoutNow = view ? payoutOf(view.bet, view.mult) : 0;
  const nextPay = view && view.next ? payoutOf(view.bet, view.next) : 0;

  return (
    <GameLayout
      action={
        <>
          {active ? (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <Stat label={L.current} tone="gold">{view!.mult ? multText(view!.mult) : "—"}</Stat>
                <Stat label={L.nextMult}>{view!.next ? multText(view!.next) : "—"}</Stat>
              </div>
              <button type="button" className="gx-go" data-tone="gold" disabled={step.busy || view!.picks.length < 1} onClick={() => step.cashOut()}>
                {L.cashOut} {view!.picks.length ? `· ${wl(payoutNow)}` : ""}
              </button>
              <button type="button" className="gx-chip w-full py-2 text-sm" disabled={step.busy} onClick={() => pick(Math.floor(Math.random() * tiles))}>
                <Sprite src="/items/dice-block.png" size={16} className="inline-block align-[-4px]" /> {L.randomPick}
              </button>
              <p className="text-[11px] text-[#c9ad86]">{L.stepHint}{nextPay ? ` ${L.nextMult}: ${wl(nextPay)}` : ""}</p>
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
            <span className="gx-label">{L.risk}</span>
            <Segmented value={level} disabled={ctx.busy || active} onChange={(v) => setLevelPick(v)} options={TOWER_LEVEL_IDS.map((k) => [k, L.levels[k]] as [TowerLevel, string])} />
            <p className="mt-1 text-[11px] text-[#c9ad86]">
              {TOWER_LEVELS[level].tiles - TOWER_LEVELS[level].bombs}/{TOWER_LEVELS[level].tiles} <Sprite src="/currency/gems-purple.png" size={14} className="inline-block align-[-4px]" /> · {L.floor} 8: {multText(towersMult(level, TOWER_FLOORS))}
            </p>
          </div>
        </>
      }
      stage={
        <div className="gx-stage p-3 sm:p-4">
          <div className="mx-auto max-w-[560px] space-y-1.5">
            {Array.from({ length: TOWER_FLOORS }, (_, i) => TOWER_FLOORS - 1 - i).map((f) => {
              const mult = towersMult(level, f + 1);
              const isCurrent = f === floor;
              const picked = view?.picks[f];
              return (
                <div key={f} className={`grid items-stretch gap-1.5 ${f > floor && active ? "opacity-70" : ""}`} style={{ gridTemplateColumns: `86px repeat(${tiles}, minmax(0, 1fr))` }}>
                  <div className={`flex flex-col items-center justify-center rounded-lg border px-1 py-1 ${isCurrent ? "border-grass-400 bg-grass-500/15" : "border-[#6b4a2d] bg-[#1d140c]"}`}>
                    <span className="text-[9px] font-bold uppercase tracking-wider text-[#c9ad86]">{L.floor} {f + 1}</span>
                    <span className={`font-mono text-sm font-bold ${isCurrent ? "text-grass-300" : "text-[#fff6e6]"}`}>{multText(mult)}</span>
                    {isCurrent && <span className="flex items-center gap-1 font-mono text-[10px] text-grass-300"><LockIcon amount={payoutOf(view!.bet, mult)} size={11} />{wl(payoutOf(view!.bet, mult))}</span>}
                  </div>
                  {Array.from({ length: tiles }, (_, t) => {
                    const isPick = picked === t;
                    const bomb = board ? board[f]?.includes(t) : false;
                    const done = view?.status === "DONE";
                    const hitHere = flash && flash.floor === f && flash.tile === t;
                    let content: React.ReactNode = null;
                    let cls = "gx-tile";
                    if (isPick && (!done || !bomb)) {
                      content = <Sprite src="/currency/gems-purple.png" size={30} className={hitHere ? "gx-pop" : ""} />;
                      cls = "rounded-[10px] bg-gradient-to-b from-[#5cb83a] to-[#3f9029] shadow-[0_3px_0_#2b661c]";
                    } else if (isPick && bomb) {
                      content = <span className="gx-pop inline-flex"><Mine size={34} /></span>;
                      cls = "rounded-[10px] bg-gradient-to-b from-[#ff6b5e] to-[#b8322a] shadow-[0_3px_0_#7a1d17] gx-shake";
                    } else if (done && board) {
                      content = bomb ? <span className="inline-flex"><Mine size={30} /></span> : <Sprite src="/currency/gems-purple.png" size={22} className="opacity-35" />;
                      cls = bomb ? "rounded-[10px] bg-[#4a2230] shadow-[inset_0_0_0_2px_#7a3040]" : "rounded-[10px] bg-[#2e2015]";
                    }
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={!isCurrent || step.busy}
                        onClick={() => pick(t)}
                        className={`flex h-11 items-center justify-center sm:h-12 ${cls} ${isCurrent ? "ring-1 ring-grass-400/50" : ""}`}
                        aria-label={`${L.floor} ${f + 1} · ${t + 1}`}
                      >
                        {content}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {view?.status === "DONE" && (
            <div className={`gx-pop mx-auto mt-3 w-fit rounded-xl px-5 py-2 text-center font-display text-lg font-bold ${view.busted ? "bg-lava-500/20 text-lava-300" : "bg-grass-500/20 text-grass-300"}`}>
              {view.busted ? `${L.lost}: ${wl(view.bet)}` : `${L.won}: ${wl(view.payout)} (${multText(view.mult)})`}
            </div>
          )}
        </div>
      }
    />
  );
}
