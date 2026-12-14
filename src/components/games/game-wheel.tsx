"use client";

import { useRef, useState } from "react";
import { WHEEL_RISKS, WHEEL_SEGMENTS, maxBetFor, type WheelRisk } from "@/lib/games-config";
import { dur, ease, sfx, tween } from "./fx";
import { BetBox, GameLayout, Recent, Segmented, multText, type GameCtx } from "./shared";

/** Wheel: 20 segments, three risk levels; the pointer clicks over every peg. */

const SEG = 360 / 20;

function fillOf(mult100: number) {
  if (mult100 === 0) return "#262c45";
  if (mult100 < 150) return "#3f9029";
  if (mult100 < 200) return "#2a78b8";
  if (mult100 < 400) return "#d99a1c";
  if (mult100 < 1000) return "#d8392f";
  return "#7a4fc9";
}

export function Wheel({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const [risk, setRisk] = useState<WheelRisk>("MEDIUM");
  const [hit, setHit] = useState<number | null>(null);
  const [lights, setLights] = useState(0);
  const wheel = useRef<SVGGElement>(null);
  const pointer = useRef<SVGGElement>(null);
  const deg = useRef(0);
  const segments = WHEEL_SEGMENTS[risk];

  async function show(seg: number) {
    setHit(null);
    const jitter = (Math.random() - 0.5) * SEG * 0.7;
    const want = (360 - (seg * SEG + SEG / 2) + jitter + 720) % 360;
    const from = deg.current;
    const cur = ((from % 360) + 360) % 360;
    const to = from + 6 * 360 + ((want - cur + 360) % 360);
    let last = Math.floor(from / SEG);
    let flick = 0;
    await tween(dur(5000), (p) => {
      const a = from + (to - from) * p;
      wheel.current?.setAttribute("transform", `rotate(${a})`);
      const s = Math.floor((a + SEG / 2) / SEG);
      if (s !== last) {
        last = s;
        flick = 1;
        sfx.tick(1 - p * 0.4);
        setLights((l) => l + 1);
      }
      flick *= 0.8;
      pointer.current?.setAttribute("transform", `rotate(${-22 * flick} 0 -150)`);
    }, ease.outQuint);
    pointer.current?.setAttribute("transform", "rotate(0 0 -150)");
    deg.current = to;
    setHit(seg);
  }

  const R = 140;
  const arc = (k: number) => {
    const a0 = ((k * SEG - 90) * Math.PI) / 180;
    const a1 = (((k + 1) * SEG - 90) * Math.PI) / 180;
    return `M0 0 L${(R * Math.cos(a0)).toFixed(2)} ${(R * Math.sin(a0)).toFixed(2)} A${R} ${R} 0 0 1 ${(R * Math.cos(a1)).toFixed(2)} ${(R * Math.sin(a1)).toFixed(2)} Z`;
  };
  const distinct = [...new Set(segments)].sort((a, b) => a - b);
  const recent = ctx.history.filter((h) => h.game === "WHEEL").slice(0, 12).map((h) => ({
    key: h.id, text: multText(WHEEL_SEGMENTS[h.choice as WheelRisk]?.[h.result] ?? 0), tone: h.payout > 0 ? "win" as const : "lose" as const,
  }));

  return (
    <GameLayout
      action={
        <>
          <button type="button" className="gx-go" disabled={ctx.busy} onClick={() => ctx.play({ game: "WHEEL", bet: ctx.bet, risk }, (r) => show(r[0].outcome.result))}>
            {ctx.busy ? L.spinning : L.spinWheel}
          </button>
        </>
      }
      controls={
        <>
          <BetBox ctx={ctx} max={maxBetFor(Math.max(...segments))} />
          <div>
            <span className="gx-label">{L.risk}</span>
            <Segmented value={risk} disabled={ctx.busy} onChange={(v) => { setRisk(v); setHit(null); }} options={WHEEL_RISKS.map((k) => [k, k === "LOW" ? L.low : k === "MEDIUM" ? L.medium : L.high] as [WheelRisk, string])} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {distinct.map((m) => (
              <span key={m} className="rounded-md px-2 py-0.5 font-mono text-[11px] font-bold text-white" style={{ background: fillOf(m) }}>
                {multText(m)} · {segments.filter((s) => s === m).length}/20
              </span>
            ))}
          </div>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage flex items-center justify-center p-4">
            <svg viewBox="-170 -170 340 340" className="w-full max-w-[380px] drop-shadow-[0_10px_24px_#000a]">
              <circle r="162" fill="#1a1f33" stroke="#ffd04a" strokeWidth="4" />
              {Array.from({ length: 20 }, (_, k) => {
                const a = ((k * SEG + SEG / 2 - 90) * Math.PI) / 180;
                const on = (k + lights) % 2 === 0;
                return <circle key={k} cx={153 * Math.cos(a)} cy={153 * Math.sin(a)} r="4" fill={on ? "#ffe17a" : "#6b5a2a"} />;
              })}
              <g ref={wheel}>
                {segments.map((m, k) => (
                  <g key={k}>
                    <path d={arc(k)} fill={fillOf(m)} stroke="#170f09" strokeWidth="2" opacity={hit === null || hit === k ? 1 : 0.45} />
                    <text transform={`rotate(${k * SEG + SEG / 2}) translate(0 ${-R + 24})`} textAnchor="middle" className="fill-white font-mono text-[12px] font-black">
                      {m === 0 ? "0" : multText(m).replace("×", "")}
                    </text>
                  </g>
                ))}
                <circle r="34" fill="#170f09" stroke="#ffd04a" strokeWidth="3" />
              </g>
              <circle r="20" fill="#ffd04a" />
              <text textAnchor="middle" dominantBaseline="middle" className="fill-[#2a1a00] font-display text-[12px] font-bold">
                {hit !== null ? multText(segments[hit]) : "?"}
              </text>
              <g ref={pointer}>
                <path d="M0 -128 L-13 -164 Q0 -172 13 -164 Z" fill="#ffd04a" stroke="#7a5a10" strokeWidth="2.5" />
              </g>
            </svg>
          </div>
        </div>
      }
    />
  );
}
