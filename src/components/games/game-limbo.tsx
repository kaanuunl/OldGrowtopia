"use client";

import { useRef, useState } from "react";
import { CRASH_MAX_TARGET, CRASH_MIN_TARGET, RTP100, maxBetFor, payoutOf } from "@/lib/games-config";
import { wl } from "@/lib/format";
import { dur, sfx, tween } from "./fx";
import { BetBox, GameLayout, Recent, Stat, multText, type GameCtx, StepButtons, stepMult } from "./shared";

/** Limbo: one multiplier is drawn; it wins if it reaches your target. */

const QUICK = [150, 200, 500, 1000, 10000, 100000];

export function Limbo({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const [target, setTarget] = useState(200);
  const [text, setText] = useState("2.00");
  const [shown, setShown] = useState(100);
  const [state, setState] = useState<"idle" | "run" | "win" | "lose">("idle");
  const [bump, setBump] = useState(0);
  const numRef = useRef<HTMLDivElement>(null);

  async function show(point: number, tgt: number) {
    setState("run");
    const end = Math.log(point / 100);
    let lastWhole = 1;
    await tween(dur(Math.min(1500, 650 + end * 140)), (p) => {
      const m = Math.max(100, Math.floor(Math.exp(end * p) * 100));
      setShown(m);
      if (Math.floor(m / 100) > lastWhole) {
        lastWhole = Math.floor(m / 100);
        sfx.tick(1 + Math.min(1, lastWhole / 50));
      }
    }, (t) => 1 - (1 - t) ** 3);
    setShown(point);
    setState(point >= tgt ? "win" : "lose");
    setBump((b) => b + 1);
  }

  const setFromText = (v: string) => {
    setText(v);
    const n = Math.round(Number(v.replace(",", ".")) * 100);
    if (Number.isFinite(n)) setTarget(Math.max(CRASH_MIN_TARGET, Math.min(CRASH_MAX_TARGET, n)));
  };
  const max = maxBetFor(target);
  const bet = Math.min(ctx.bet, max);
  const recent = ctx.history.filter((h) => h.game === "LIMBO").slice(0, 12).map((h) => ({
    key: h.id, text: multText(h.result), tone: h.payout > 0 ? "win" as const : "lose" as const,
  }));
  const color = state === "win" ? "text-grass-300" : state === "lose" ? "text-lava-400" : "text-[#fff6e6]";

  return (
    <GameLayout
      action={
        <>
          <button type="button" className="gx-go" disabled={ctx.busy} onClick={() => ctx.play({ game: "LIMBO", bet, target }, (r) => show(r[0].outcome.result, target))}>
            {ctx.busy ? "…" : L.play}
          </button>
        </>
      }
      controls={
        <>
          <BetBox ctx={ctx} max={max} />
          <div>
            <span className="gx-label">{L.targetMult}</span>
            <StepButtons disabled={ctx.busy} onStep={(d) => { const n = stepMult(target, d, CRASH_MIN_TARGET, CRASH_MAX_TARGET); setTarget(n); setText((n / 100).toFixed(2)); }}>
              <input className="gx-field" inputMode="decimal" value={text} disabled={ctx.busy} onChange={(e) => setFromText(e.target.value)} onBlur={() => setText((target / 100).toFixed(2))} />
            </StepButtons>
            <div className="mt-1.5 grid grid-cols-6 gap-1">
              {QUICK.map((q) => (
                <button key={q} type="button" className="gx-chip py-1 text-[11px]" aria-pressed={target === q} disabled={ctx.busy} onClick={() => { setTarget(q); setText((q / 100).toFixed(2)); }}>
                  {q >= 10000 ? `${q / 100}` : `${q / 100}×`}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Stat label={L.winChance}>{(RTP100 / (target / 100)).toFixed(target > 9600 ? 4 : 2)}%</Stat>
            <Stat label={L.profit} tone="good">+{wl(Math.max(0, payoutOf(bet, target) - bet))}</Stat>
          </div>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage flex h-[340px] flex-col items-center justify-center sm:h-[440px]">
            <Stars />
            <div
              key={bump}
              ref={numRef}
              className={`relative font-display text-6xl font-bold tabular-nums drop-shadow-[0_6px_0_#0009] sm:text-8xl ${color} ${state === "win" || state === "lose" ? "gx-pop" : ""}`}
            >
              {multText(shown)}
            </div>
            <div className="relative mt-4 flex items-center gap-3 rounded-full bg-[#1d140c]/80 px-4 py-1.5 font-mono text-xs text-[#e2cfae]">
              <span>{L.target} <b className="text-gold-300">{multText(target)}</b></span>
              <span className="text-[#8a6a48]">|</span>
              <span>{L.winChance} <b>{(RTP100 / (target / 100)).toFixed(2)}%</b></span>
            </div>
          </div>
        </div>
      }
    />
  );
}

/** A slow field of twinkling dots behind the number. */
function Stars() {
  const dots = Array.from({ length: 28 }, (_, i) => ({ x: (i * 37) % 100, y: (i * 53) % 100, d: (i % 5) * 0.6, s: 1 + (i % 3) }));
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {dots.map((d, i) => (
        <span
          key={i}
          className="absolute rounded-full bg-white/70"
          style={{ left: `${d.x}%`, top: `${d.y}%`, width: d.s, height: d.s, animation: `blink ${2 + d.d}s ease-in-out ${d.d}s infinite` }}
        />
      ))}
    </div>
  );
}
