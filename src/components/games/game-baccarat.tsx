"use client";

import { useState } from "react";
import { BACCARAT_MULT, BACCARAT_SIDES, baccaratDeal, maxBetFor, type BaccaratSide } from "@/lib/games-config";
import { dur, sfx, sleep } from "./fx";
import { BetBox, GameLayout, Recent, Sprite, multText, type GameCtx } from "./shared";

/**
 * Baccarat (punto banco, an endless shoe): bet on the Player, the Banker or a Tie. The cards are
 * dealt one by one on the server's result; the third cards follow the usual drawing rules.
 */

const RANK = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS = ["♠", "♥", "♦", "♣"];

function Card({ rank, suit, delay = 0 }: { rank: number; suit: number; delay?: number }) {
  const red = suit === 1 || suit === 2;
  return (
    <div
      className="gx-flip-in flex h-24 w-16 flex-col justify-between rounded-lg border border-[#d9c9a8] bg-gradient-to-b from-[#fffaf0] to-[#f2e3c8] p-1.5 shadow-[0_4px_0_#0006] sm:h-28 sm:w-20"
      style={{ animationDelay: `${delay}ms`, color: red ? "#c9372d" : "#1d140c" }}
    >
      <span className="font-display text-lg font-bold leading-none">{RANK[rank]}</span>
      <span className="self-center text-2xl leading-none">{SUITS[suit]}</span>
      <span className="rotate-180 font-display text-lg font-bold leading-none">{RANK[rank]}</span>
    </div>
  );
}

type Hand = { cards: number[]; total: number };

export function Baccarat({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const [side, setSide] = useState<BaccaratSide>("PLAYER");
  const [player, setPlayer] = useState<Hand | null>(null);
  const [banker, setBanker] = useState<Hand | null>(null);
  const [winner, setWinner] = useState<BaccaratSide | null>(null);
  const [code, setCode] = useState(0);

  async function show(result: number) {
    setWinner(null);
    setCode(result);
    const d = baccaratDeal(result);
    const val = (h: number[]) => h.reduce((a, r) => a + (r >= 10 ? 0 : r), 0) % 10;
    const p: number[] = [], b: number[] = [];
    const order: ["P" | "B", number][] = [["P", d.player[0]], ["B", d.banker[0]], ["P", d.player[1]], ["B", d.banker[1]]];
    if (d.player[2]) order.push(["P", d.player[2]]);
    if (d.banker[2]) order.push(["B", d.banker[2]]);
    setPlayer({ cards: [], total: 0 });
    setBanker({ cards: [], total: 0 });
    for (const [who, card] of order) {
      await sleep(dur(420));
      sfx.click();
      if (who === "P") { p.push(card); setPlayer({ cards: [...p], total: val(p) }); }
      else { b.push(card); setBanker({ cards: [...b], total: val(b) }); }
    }
    await sleep(dur(300));
    setWinner(d.winner);
  }

  const recent = ctx.history.filter((h) => h.game === "BACCARAT").slice(0, 14).map((h) => {
    const w = baccaratDeal(h.result).winner;
    return { key: h.id, text: w === "PLAYER" ? "P" : w === "BANKER" ? "B" : "T", tone: h.payout > h.bet ? "win" as const : "lose" as const };
  });
  const name = (s: BaccaratSide) => (s === "PLAYER" ? L.bacPlayer : s === "BANKER" ? L.bacBanker : L.bacTie);
  const suitOf = (i: number) => (code >> (i * 2)) & 3;

  return (
    <GameLayout
      action={
        <>
          <button type="button" className="gx-go" data-tone="gold" disabled={ctx.busy} onClick={() => ctx.play({ game: "BACCARAT", bet: ctx.bet, side }, (r) => show(r[0].outcome.result))}>
            {ctx.busy ? "…" : <><Sprite src="/items/roulette-wheel.png" size={20} className="inline-block align-[-4px]" /> {L.deal}</>}
          </button>
        </>
      }
      controls={
        <>
          <BetBox ctx={ctx} max={maxBetFor(BACCARAT_MULT[side])} />
          <div className="grid grid-cols-3 gap-1.5">
            {BACCARAT_SIDES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={side === s}
                disabled={ctx.busy}
                onClick={() => { setSide(s); sfx.click(); }}
                className={`flex flex-col items-center gap-0.5 rounded-xl border-2 px-1 py-2 transition ${side === s ? (s === "TIE" ? "border-grass-400 bg-grass-500/15" : s === "PLAYER" ? "border-gem-400 bg-gem-400/15" : "border-lava-400 bg-lava-500/15") : "border-[#6b4a2d] bg-[#1d140c] hover:border-[#8a6a48]"}`}
              >
                <span className="text-xs font-bold text-[#fff6e6]">{name(s)}</span>
                <span className="font-mono text-[11px] text-[#c9ad86]">{multText(BACCARAT_MULT[s])}</span>
              </button>
            ))}
          </div>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage grid h-[340px] grid-cols-2 items-center gap-2 px-3 sm:h-[440px]">
            {(["PLAYER", "BANKER"] as const).map((who) => {
              const hand = who === "PLAYER" ? player : banker;
              const won = winner === who || winner === "TIE";
              return (
                <div key={who} className={`flex flex-col items-center gap-3 rounded-2xl p-3 transition ${winner && won ? "bg-grass-500/10 ring-2 ring-grass-400/60" : ""}`}>
                  <div className="flex items-center gap-2">
                    <span className={`font-display text-sm font-bold uppercase tracking-widest ${who === "PLAYER" ? "text-gem-400" : "text-lava-400"}`}>{name(who)}</span>
                    {hand && <span className="rounded-md bg-black/40 px-2 py-0.5 font-mono text-lg font-bold text-[#fff6e6]">{hand.total}</span>}
                  </div>
                  <div className="flex min-h-28 gap-1.5">
                    {hand?.cards.map((c, i) => <Card key={i} rank={c} suit={suitOf(who === "PLAYER" ? i * 2 : i * 2 + 1)} />)}
                  </div>
                </div>
              );
            })}
            <div className="col-span-2 h-9 text-center">
              {winner && (
                <span className={`gx-pop inline-block rounded-lg px-4 py-1.5 font-display text-xl font-bold ${winner === side ? "bg-grass-500/20 text-grass-300" : winner === "TIE" ? "bg-gold-400/15 text-gold-300" : "bg-lava-500/20 text-lava-300"}`}>
                  {name(winner)}
                </span>
              )}
            </div>
          </div>
        </div>
      }
    />
  );
}
