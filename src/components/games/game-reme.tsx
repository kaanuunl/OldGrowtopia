"use client";

import { useRef, useState } from "react";
import { REME_REME, REME_WIN, maxBetFor, remeOf } from "@/lib/games-config";
import { dur, ease, sfx, sleep, tween } from "./fx";
import { BetBox, GameLayout, Recent, multText, type GameCtx } from "./shared";

/**
 * Reme (Growtopia's roulette game): you spin 0-36, then the house does. A
 * number's reme is the last digit of its digit sum; 0, 19 and 28 are reme 0.
 */

/** European wheel order. */
const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const SEG = 360 / ORDER.length;
const fillOf = (n: number) => (n === 0 ? "#3f9029" : RED.has(n) ? "#c9372d" : "#241a12");

function digits(n: number) {
  if (n < 10) return "";
  const s = Math.floor(n / 10) + (n % 10);
  return `${Math.floor(n / 10)}+${n % 10}=${s}`;
}

type Side = { n: number | null; spinning: boolean };

export function Reme({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const wheels = [useRef<SVGGElement>(null), useRef<SVGGElement>(null)];
  const pointers = [useRef<SVGPathElement>(null), useRef<SVGPathElement>(null)];
  const angles = useRef([0, 0]);
  const [sides, setSides] = useState<[Side, Side]>([{ n: null, spinning: false }, { n: null, spinning: false }]);
  const [verdict, setVerdict] = useState<{ mult: number } | null>(null);

  async function spin(i: 0 | 1, n: number) {
    setSides((s) => s.map((x, k) => (k === i ? { n: null, spinning: true } : x)) as [Side, Side]);
    const idx = ORDER.indexOf(n);
    const jitter = (Math.random() - 0.5) * SEG * 0.6;
    const want = (360 - (idx * SEG) + jitter + 720) % 360;
    const from = angles.current[i];
    const cur = ((from % 360) + 360) % 360;
    const to = from + 4 * 360 + ((want - cur + 360) % 360);
    let lastSeg = Math.floor(from / SEG);
    await tween(dur(3200), (p) => {
      const a = from + (to - from) * p;
      wheels[i].current?.setAttribute("transform", `rotate(${a})`);
      const seg = Math.floor(a / SEG);
      if (seg !== lastSeg) {
        lastSeg = seg;
        sfx.tick(i === 0 ? 1 : 0.85);
        pointers[i].current?.setAttribute("transform", "rotate(-18 0 -128)");
      } else {
        pointers[i].current?.setAttribute("transform", "rotate(0 0 -128)");
      }
    }, ease.outQuart);
    pointers[i].current?.setAttribute("transform", "rotate(0 0 -128)");
    angles.current[i] = to;
    setSides((s) => s.map((x, k) => (k === i ? { n, spinning: false } : x)) as [Side, Side]);
    if (remeOf(n) === 0) sfx.gem(8);
    else sfx.click();
  }

  async function show(index: number) {
    setVerdict(null);
    const player = Math.floor(index / 37);
    const house = index % 37;
    setSides([{ n: null, spinning: false }, { n: null, spinning: false }]);
    await spin(0, player);
    await sleep(dur(450));
    await spin(1, house);
    await sleep(dur(250));
    const p = remeOf(player);
    const h = remeOf(house);
    setVerdict({ mult: p === 0 ? (h === 0 ? 0 : REME_REME) : h === 0 ? 0 : p > h ? REME_WIN : 0 });
  }

  const recent = ctx.history.filter((h) => h.game === "REME").slice(0, 12).map((h) => ({
    key: h.id, text: `${remeOf(Math.floor(h.result / 37))}:${remeOf(h.result % 37)}`, tone: h.payout > 0 ? "win" as const : "lose" as const,
  }));

  return (
    <GameLayout
      action={
        <>
          <button type="button" className="gx-go" disabled={ctx.busy} onClick={() => ctx.play({ game: "REME", bet: ctx.bet }, (r) => show(r[0].outcome.result))}>
            {ctx.busy ? L.spinning : L.spin}
          </button>
        </>
      }
      controls={
        <>
          <BetBox ctx={ctx} max={maxBetFor(REME_REME)} />
          <ul className="space-y-1.5 rounded-lg bg-[#1d140c] p-2.5 text-[12px] leading-snug text-[#e2cfae]">
            {L.remeRules.map((line) => <li key={line}>• {line}</li>)}
          </ul>
          <div className="grid grid-cols-2 gap-1.5 text-center font-mono text-xs font-bold">
            <span className="rounded-lg bg-grass-600/30 py-1.5 text-grass-300">{L.won} · {multText(REME_WIN)}</span>
            <span className="rounded-lg bg-gold-400/20 py-1.5 text-gold-300">{L.remeHit} · {multText(REME_REME)}</span>
          </div>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage p-3 sm:p-5">
            <div className="grid grid-cols-2 gap-3 sm:gap-6">
              {([0, 1] as const).map((i) => {
                const side = sides[i];
                const r = side.n === null ? null : remeOf(side.n);
                return (
                  <div key={i} className="flex flex-col items-center gap-2">
                    <div className={`font-display text-sm font-bold uppercase tracking-widest ${i === 0 ? "text-gt-blue-light" : "text-lava-300"}`}>{i === 0 ? L.you : L.house}</div>
                    <svg viewBox="-140 -140 280 280" className="w-full max-w-[230px] drop-shadow-[0_8px_20px_#0009]">
                      <circle r="136" fill="#3a2a14" stroke="#c98a16" strokeWidth="6" />
                      <g ref={wheels[i]}>
                        {ORDER.map((n, k) => {
                          const a0 = ((k * SEG - SEG / 2 - 90) * Math.PI) / 180;
                          const a1 = (((k + 1) * SEG - SEG / 2 - 90) * Math.PI) / 180;
                          const R = 122;
                          return (
                            <g key={n}>
                              <path d={`M0 0 L${(R * Math.cos(a0)).toFixed(2)} ${(R * Math.sin(a0)).toFixed(2)} A${R} ${R} 0 0 1 ${(R * Math.cos(a1)).toFixed(2)} ${(R * Math.sin(a1)).toFixed(2)}Z`} fill={fillOf(n)} stroke="#140f0a" strokeWidth="1" />
                              <text transform={`rotate(${k * SEG}) translate(0 -104)`} textAnchor="middle" dominantBaseline="middle" className="fill-white font-mono text-[11px] font-bold">{n}</text>
                            </g>
                          );
                        })}
                        <circle r="78" fill="#2b1f10" stroke="#c98a16" strokeWidth="3" />
                        {Array.from({ length: 8 }, (_, k) => (
                          <rect key={k} x="-3" y="-74" width="6" height="40" rx="3" fill="#c98a16" transform={`rotate(${k * 45})`} />
                        ))}
                        <circle r="22" fill="#ffd04a" stroke="#7a5a10" strokeWidth="3" />
                      </g>
                      <path ref={pointers[i]} d="M0 -112 L-11 -138 L11 -138Z" fill="#ffd04a" stroke="#7a5a10" strokeWidth="2" />
                    </svg>
                    <div className="flex h-[68px] flex-col items-center justify-center">
                      {side.n !== null ? (
                        <div className="gx-pop text-center">
                          <div className="flex items-center justify-center gap-2">
                            <span className="flex h-10 min-w-10 items-center justify-center rounded-lg px-2 font-display text-2xl font-bold text-white" style={{ background: fillOf(side.n) }}>{side.n}</span>
                            <span className="font-mono text-xs text-[#c9ad86]">{digits(side.n)}</span>
                          </div>
                          <div className={`mt-1 font-display text-base font-bold ${r === 0 ? "text-gold-300" : "text-[#fff6e6]"}`}>
                            {r === 0 ? L.remeHit : `reme ${r}`}
                          </div>
                        </div>
                      ) : (
                        <span className="font-mono text-2xl text-[#8a6a48]">{side.spinning ? "…" : "?"}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {verdict && (
              <div className={`gx-pop mx-auto mt-2 w-fit rounded-xl px-5 py-2 text-center font-display text-lg font-bold ${verdict.mult ? "bg-grass-500/20 text-grass-300" : "bg-lava-500/20 text-lava-300"}`}>
                {verdict.mult ? `${L.won} · ${multText(verdict.mult)}` : L.lost}
              </div>
            )}
          </div>
        </div>
      }
    />
  );
}
