"use client";

import { HILO_MAX_STEPS, maxBetFor, payoutOf } from "@/lib/games-config";
import { wl } from "@/lib/format";
import { sfx } from "./fx";
import { BetBox, GameLayout, Sprite, Stat, multText, type GameCtx } from "./shared";

/**
 * Hi-Lo: a card is showing; guess whether the next is higher-or-same or lower-or-same. Every right
 * guess raises the multiplier (the rarer the guess, the more); cash out any time after the first.
 * The deck of the round comes from its roll when it starts and stays on the server until it ends.
 */

const RANK = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUIT = ["♠", "♥", "♦", "♣"];

function Card({ rank, index, big = false, tone = "plain" }: { rank: number; index: number; big?: boolean; tone?: "plain" | "lost" | "won" }) {
  const suit = (rank * 7 + index * 3) % 4;
  const red = suit === 1 || suit === 2;
  const ring = tone === "lost" ? "ring-4 ring-lava-400" : tone === "won" ? "ring-2 ring-grass-400" : "";
  return (
    <div
      className={`gx-flip-in flex flex-col justify-between rounded-xl border border-[#d9c9a8] bg-gradient-to-b from-[#fffaf0] to-[#f2e3c8] shadow-[0_5px_0_#0006] ${ring} ${big ? "h-44 w-32 p-2.5 sm:h-52 sm:w-36" : "h-16 w-11 p-1"}`}
      style={{ color: red ? "#c9372d" : "#1d140c" }}
    >
      <span className={`font-display font-bold leading-none ${big ? "text-3xl" : "text-sm"}`}>{RANK[rank]}</span>
      <span className={`self-center leading-none ${big ? "text-6xl" : "text-lg"}`}>{SUIT[suit]}</span>
      <span className={`rotate-180 font-display font-bold leading-none ${big ? "text-3xl" : "text-sm"}`}>{RANK[rank]}</span>
    </div>
  );
}

export function HiLo({ ctx }: { ctx: GameCtx }) {
  const { L, step } = ctx;
  const view = step.active?.game === "HILO" ? step.active : null;
  const active = view?.status === "ACTIVE";
  const cards = view?.cards ?? [];
  const current = cards.length ? cards[active ? cards.length - 1 : Math.max(0, cards.length - 1)] : null;
  const maxBet = maxBetFor(200);

  async function start() {
    const v = await step.start({ game: "HILO", bet: Math.min(ctx.bet, maxBet) });
    if (v) sfx.start();
  }
  async function guess(pick: 0 | 1) {
    if (!active || step.busy) return;
    const v = await step.pick(pick);
    if (!v) return;
    if (v.busted) sfx.boom();
    else sfx.gem(v.picks.length);
  }

  return (
    <GameLayout
      action={
        <>
          {active ? (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" className="gx-go px-1 py-2.5 text-sm" disabled={step.busy} onClick={() => guess(1)}>
                  ▲ {L.higher}
                  <span className="block font-mono text-xs opacity-80">{view!.hi ? multText(view!.hi) : ""}</span>
                </button>
                <button type="button" className="gx-go px-1 py-2.5 text-sm" disabled={step.busy} onClick={() => guess(0)}>
                  ▼ {L.lower}
                  <span className="block font-mono text-xs opacity-80">{view!.lo ? multText(view!.lo) : ""}</span>
                </button>
              </div>
              <Stat label={L.current} tone="gold">{view!.mult ? `${multText(view!.mult)} · ${wl(payoutOf(view!.bet, view!.mult))}` : "—"}</Stat>
              <button type="button" className="gx-go" data-tone="gold" disabled={step.busy || view!.picks.length < 1} onClick={() => step.cashOut()}>
                <Sprite src="/items/giant-pot-o-gold.png" size={20} className="inline-block align-[-4px]" /> {L.cashOut}
              </button>
            </>
          ) : (
            <button type="button" className="gx-go" disabled={ctx.busy} onClick={start}>
              <Sprite src="/items/treasure-chest.png" size={20} className="inline-block align-[-4px]" /> {L.startHilo}
            </button>
          )}
        </>
      }
      controls={
        <>
          <BetBox ctx={{ ...ctx, busy: ctx.busy || active }} max={maxBet} />
        </>
      }
      stage={
        <div className="gx-stage flex h-[340px] flex-col items-center justify-center gap-4 px-3 sm:h-[440px]">
          {current ? (
            <>
              <div className="flex items-end gap-3">
                <Card key={`${view?.id}-${cards.length}`} rank={current} index={cards.length - 1} big tone={view?.status === "DONE" ? (view.busted ? "lost" : "won") : "plain"} />
              </div>
              <div className="flex max-w-full flex-wrap justify-center gap-1">
                {cards.slice(0, -1).map((c, i) => <Card key={i} rank={c} index={i} tone="won" />)}
              </div>
              <div className="font-mono text-[11px] text-[color:var(--gx-muted)]">{Math.min(view?.picks.length ?? 0, HILO_MAX_STEPS)} / {HILO_MAX_STEPS}</div>
              {view?.status === "DONE" && (
                <div className={`gx-pop rounded-xl px-5 py-2 font-display text-lg font-bold ${view.busted ? "bg-lava-500/20 text-lava-300" : "bg-grass-500/20 text-grass-300"}`}>
                  {view.busted ? `${L.lost}: ${wl(view.bet)}` : `${L.won}: ${wl(view.payout)} (${multText(view.mult)})`}
                </div>
              )}
            </>
          ) : (
            <div className="flex gap-2 opacity-60">
              {[13, 1, 7].map((r, i) => <Card key={i} rank={r} index={i} big />)}
            </div>
          )}
        </div>
      }
    />
  );
}
