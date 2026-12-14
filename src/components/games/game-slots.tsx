"use client";

import { useRef, useState } from "react";
import { SLOT_MACHINES, SLOT_MACHINE_IDS, maxBetFor, slotReelsOf, type SlotMachine } from "@/lib/games-config";
import { wl } from "@/lib/format";
import { dur, sfx, tween } from "./fx";
import { BetBox, GameLayout, Recent, Sprite, multText, type GameCtx } from "./shared";

/**
 * Slots: three machines of Growtopia items - Classic (Dirt ... Blue Gem Lock), Fruit Garden (wins
 * often, small) and Dragon Hoard (rare, up to 2,000x). The reels spin and stop one after another on
 * the server's result.
 */

/** Each machine's frame colours and its button item. */
const LOOK: Record<SlotMachine, { rim: string; glow: string; icon: string }> = {
  CLASSIC: { rim: "#c98a16", glow: "#ffd04a", icon: "/items/slot-machine.png" },
  FRUIT: { rim: "#5cb83a", glow: "#b6ec8a", icon: "/items/pineapple.png" },
  DRAGON: { rim: "#b8322a", glow: "#ff8a7a", icon: "/items/chaos-dragon.png" },
};

const CELL = 92;
const STRIP = 24;

export function Slots({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const reels = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const [machine, setMachine] = useState<SlotMachine>("CLASSIC");
  const M = SLOT_MACHINES[machine];
  const syms = M.symbols;
  const [strips, setStrips] = useState<number[][]>(() => [0, 1, 2].map((i) => [i + 3]));
  const [win, setWin] = useState<{ mult: number; payout: number; reels: number[] } | null>(null);

  async function show(result: number, mult: number, payout: number) {
    setWin(null);
    const final = slotReelsOf(result, machine);
    const next = final.map((f) => [...Array.from({ length: STRIP }, () => Math.floor(Math.random() * syms.length)), f]);
    setStrips(next);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    sfx.whoosh();
    await Promise.all(reels.map((ref, i) => {
      const el = ref.current;
      const end = STRIP * CELL;
      let lastCell = 0;
      return tween(dur(1300 + i * 450), (p) => {
        const y = end * p;
        if (el) el.style.transform = `translateY(${-y}px)`;
        const cell = Math.floor(y / CELL);
        if (cell !== lastCell) { lastCell = cell; sfx.tick(1 + i * 0.15); }
      }, (t) => 1 - (1 - t) ** 3.2).then(() => sfx.click());
    }));
    setWin({ mult, payout, reels: final });
  }

  const look = LOOK[machine];
  const recent = ctx.history.filter((h) => h.game === "SLOTS").slice(0, 12).map((h) => ({
    key: h.id, text: multText(h.payout > 0 ? Math.round((h.payout * 100) / h.bet) : 0), tone: h.payout > h.bet ? "win" as const : "lose" as const,
  }));
  const winners = win && win.mult > 0 ? (() => {
    const [a, b, c] = win.reels;
    const sym = a === b || a === c ? a : b;
    return win.reels.map((r) => r === sym);
  })() : [false, false, false];

  return (
    <GameLayout
      action={
        <>
          <button type="button" className="gx-go" data-tone="gold" disabled={ctx.busy} onClick={() => ctx.play({ game: "SLOTS", bet: ctx.bet, machine }, (r) => show(r[0].outcome.result, r[0].outcome.mult, r[0].outcome.payout))}>
            {ctx.busy ? "…" : <><Sprite src={look.icon} size={22} className="inline-block align-[-5px]" /> {L.spinSlots}</>}
          </button>
        </>
      }
      controls={
        <>
          <div className="grid grid-cols-3 gap-1.5">
            {SLOT_MACHINE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={machine === id}
                disabled={ctx.busy}
                onClick={() => { setMachine(id); setWin(null); setStrips([0, 1, 2].map((i) => [Math.min(i + 2, SLOT_MACHINES[id].symbols.length - 1)])); }}
                className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-1 py-1.5 text-[10px] font-bold text-[#fff6e6] transition"
                style={{ borderColor: machine === id ? LOOK[id].rim : "#6b4a2d", background: machine === id ? `${LOOK[id].rim}26` : "#1d140c" }}
              >
                <Sprite src={LOOK[id].icon} size={26} />
                <span className="truncate">{L.slotMachines[id]}</span>
              </button>
            ))}
          </div>
          <BetBox ctx={ctx} max={maxBetFor(Math.max(...M.three))} />
          <div className="gx-panel p-2">
            <p className="gx-label">{L.paytable}</p>
            <ul className="space-y-0.5 text-[11px]">
              {syms.map((s, i) => (
                <li key={s.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-1.5">
                  <span className="flex gap-0.5">{[0, 1, 2].map((k) => <Sprite key={k} src={s.sprite} size={14} />)}</span>
                  <span className="font-mono font-bold text-gold-300">{multText(M.three[i])}</span>
                  <span className="font-mono text-[color:var(--gx-muted)]">{M.two[i] ? `×2 ${multText(M.two[i])}` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage flex h-[340px] flex-col items-center justify-center gap-4 sm:h-[440px]">
            <div className="flex gap-3 rounded-2xl border-4 bg-[#140d07] p-3 transition-colors" style={{ borderColor: look.rim, boxShadow: `0 0 0 4px #5a3d22, 0 12px 30px #0009, 0 0 ${win && win.mult >= 1000 ? 40 : 0}px ${look.glow}` }}>
              {[0, 1, 2].map((i) => (
                <div key={i} className={`relative overflow-hidden rounded-xl bg-gradient-to-b from-[#2b1d12] via-[#3f2b19] to-[#2b1d12] ${winners[i] ? "gx-glow" : ""}`} style={{ width: CELL, height: CELL }}>
                  <div ref={reels[i]} className="will-change-transform">
                    {strips[i].map((sym, k) => (
                      <div key={k} className="flex items-center justify-center" style={{ height: CELL }}>
                        <Sprite src={syms[Math.min(sym, syms.length - 1)].sprite} size={64} />
                      </div>
                    ))}
                  </div>
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/35" />
                </div>
              ))}
            </div>
            <div className="h-9">
              {win && (
                <span className={`gx-pop inline-block rounded-lg px-4 py-1.5 font-display text-xl font-bold ${win.mult >= 100 ? "bg-grass-500/20 text-grass-300" : win.mult > 0 ? "bg-gold-400/15 text-gold-300" : "bg-lava-500/20 text-lava-300"}`}>
                  {win.mult > 0 ? `${multText(win.mult)} · ${wl(win.payout)}` : multText(0)}
                </span>
              )}
            </div>
          </div>
        </div>
      }
    />
  );
}
