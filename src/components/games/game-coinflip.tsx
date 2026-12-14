"use client";

import { useRef, useState } from "react";
import { COINFLIP_MULT, maxBetFor, type CoinSide } from "@/lib/games-config";
import { dur, sfx, tween } from "./fx";
import { BetBox, GameLayout, Recent, Sprite, multText, type GameCtx } from "./shared";

/** Coin Flip: a World Lock side and a Diamond Lock side, 1.92x. */

function Face({ side, back = false }: { side: 0 | 1; back?: boolean }) {
  const gold = side === 0;
  return (
    <div
      className="absolute inset-0 flex items-center justify-center rounded-full"
      style={{
        backfaceVisibility: "hidden",
        transform: back ? "rotateY(180deg)" : undefined,
        background: gold
          ? "radial-gradient(circle at 35% 30%, #fff1a8 0%, #ffd04a 35%, #e0a21e 70%, #a8740c 100%)"
          : "radial-gradient(circle at 35% 30%, #ffffff 0%, #c9f1ff 35%, #62d5ff 70%, #2a86b0 100%)",
        boxShadow: gold ? "inset 0 0 0 7px #c98a16, inset 0 0 0 11px #ffe17a" : "inset 0 0 0 7px #2a86b0, inset 0 0 0 11px #bdf0ff",
      }}
    >
      <Sprite src={gold ? "/currency/world-lock.png" : "/currency/diamond-lock.png"} size={84} className="drop-shadow-[0_3px_0_#0005]" />
    </div>
  );
}

export function CoinFlip({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const [side, setSide] = useState<CoinSide>("WL");
  const coin = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const angle = useRef(0);
  const [result, setResult] = useState<{ res: 0 | 1; won: boolean } | null>(null);

  async function show(res: 0 | 1, won: boolean) {
    setResult(null);
    const from = angle.current;
    const base = Math.ceil(from / 360) * 360;
    const to = base + 360 * 7 + (res === 1 ? 180 : 0);
    sfx.whoosh();
    let lastHalf = Math.floor(from / 180);
    await tween(dur(2100), (p, raw) => {
      const a = from + (to - from) * p;
      const lift = Math.sin(Math.PI * Math.min(1, raw * 1.08)) * 70;
      const scale = 1 + Math.sin(Math.PI * raw) * 0.18;
      if (coin.current) coin.current.style.transform = `translateY(${-Math.max(0, lift)}px) rotateY(${a}deg) scale(${scale})`;
      if (shadow.current) {
        shadow.current.style.transform = `scale(${1 - Math.max(0, lift) / 150})`;
        shadow.current.style.opacity = String(0.55 - Math.max(0, lift) / 240);
      }
      const half = Math.floor(a / 180);
      if (half !== lastHalf) {
        lastHalf = half;
        if (raw > 0.6) sfx.tick(0.7);
      }
    }, (t) => 1 - (1 - t) ** 3);
    angle.current = to;
    sfx.click();
    setResult({ res, won });
  }

  const recent = ctx.history.filter((h) => h.game === "COINFLIP").slice(0, 14).map((h) => ({
    key: h.id, text: h.result === 0 ? "WL" : "DL", tone: h.payout > 0 ? "win" as const : "lose" as const,
  }));

  return (
    <GameLayout
      action={
        <>
          <button type="button" className="gx-go" data-tone="gold" disabled={ctx.busy} onClick={() => ctx.play({ game: "COINFLIP", bet: ctx.bet, side }, (r) => show(r[0].outcome.result as 0 | 1, r[0].outcome.payout > 0))}>
            {ctx.busy ? "…" : <><Sprite src="/items/coin-7th-anniversary-block.png" size={20} className="inline-block align-[-4px]" /> {L.flip}</>}
          </button>
        </>
      }
      controls={
        <>
          <BetBox ctx={ctx} max={maxBetFor(COINFLIP_MULT)} />
          <div>
            <span className="gx-label">{L.pickSide}</span>
            <div className="grid grid-cols-2 gap-2">
              {(["WL", "DL"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={side === s}
                  disabled={ctx.busy}
                  onClick={() => { setSide(s); sfx.click(); }}
                  className={`flex flex-col items-center gap-1 rounded-xl border-2 p-2.5 transition ${side === s ? (s === "WL" ? "border-gold-400 bg-gold-400/15" : "border-gem-400 bg-gem-400/15") : "border-[#6b4a2d] bg-[#1d140c] hover:border-[#8a6a48]"}`}
                >
                  <Sprite src={s === "WL" ? "/currency/world-lock.png" : "/currency/diamond-lock.png"} size={40} />
                  <span className="text-xs font-bold text-[#fff6e6]">{s === "WL" ? L.sideWL : L.sideDL}</span>
                  <span className="font-mono text-[11px] text-[#c9ad86]">{multText(COINFLIP_MULT)}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage flex h-[340px] flex-col items-center justify-end pb-6 sm:h-[440px] sm:pb-8">
            <div className="relative" style={{ perspective: 900 }}>
              <div ref={coin} className="relative h-40 w-40 will-change-transform" style={{ transformStyle: "preserve-3d" }}>
                <Face side={0} />
                <Face side={1} back />
              </div>
            </div>
            <div ref={shadow} className="mt-3 h-4 w-32 rounded-[50%] bg-black/60 blur-[3px]" style={{ opacity: 0.55 }} />
            <div className="mt-3 h-7">
              {result !== null && (
                <span className={`gx-pop inline-block rounded-lg px-3 py-1 font-display text-lg font-bold ${result.won ? "bg-grass-500/20 text-grass-300" : "bg-lava-500/20 text-lava-300"}`}>
                  {result.res === 0 ? L.sideWL : L.sideDL}
                </span>
              )}
            </div>
          </div>
        </div>
      }
    />
  );
}
