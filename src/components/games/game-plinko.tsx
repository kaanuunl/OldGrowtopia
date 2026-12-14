"use client";

import { useEffect, useRef, useState } from "react";
import { PLINKO_RISKS, PLINKO_ROWS, PLINKO_TABLE, maxBetFor, type PlinkoRisk, type PlinkoRows } from "@/lib/games-config";
import { prefs, reduceMotion, sfx } from "./fx";
import { BetBox, GameLayout, Segmented, multText, type GameCtx, Sprite } from "./shared";

/**
 * Plinko: the ball drops through the pins into a slot. The server picks the
 * slot; the page draws a path that ends there (each slot keeps its real chance).
 * Several balls may fall at once.
 */

type Ball = { path: number[]; slot: number; t0: number; seg: number; done: () => void; hitRow: number };

function binColor(mult: number, top: number) {
  const r = Math.log(Math.max(mult, 10) / 10) / Math.log(Math.max(top, 20) / 10);
  if (mult < 100) return "#f2b632";
  if (r > 0.75) return "#e2483d";
  if (r > 0.45) return "#ef6a33";
  if (r > 0.25) return "#f28c2e";
  return "#f5a623";
}

export function Plinko({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const [rows, setRows] = useState<PlinkoRows>(12);
  const [risk, setRisk] = useState<PlinkoRisk>("MEDIUM");
  const [flying, setFlying] = useState(0);
  const [recent, setRecent] = useState<{ key: number; mult: number }[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const balls = useRef<Ball[]>([]);
  const pegFlash = useRef(new Map<string, number>());
  const binBump = useRef(new Map<number, number>());
  const raf = useRef(0);
  const lastDrop = useRef(0);
  const cfg = useRef({ rows, risk });
  cfg.current = { rows, risk };

  const table = PLINKO_TABLE[rows][risk];
  const top = Math.max(...table);

  function geometry(w: number, h: number, n: number) {
    const binH = 30;
    const s = Math.min((w - 16) / (n + 2), (h - binH - 34) / (n + 0.6));
    const cx = w / 2;
    const top = 22;
    return { s, cx, top, binY: top + (n - 1) * s + s * 0.7, binH };
  }

  function draw(now = performance.now()) {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const c = cv.getContext("2d")!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const { rows: n, risk: rk } = cfg.current;
    const tbl = PLINKO_TABLE[n][rk];
    const tp = Math.max(...tbl);
    const g = geometry(w, h, n);
    const pegR = Math.max(2.2, g.s * 0.12);

    // pins
    for (let r = 0; r < n; r++) {
      const count = r + 3;
      for (let i = 0; i < count; i++) {
        const x = g.cx + (i - (count - 1) / 2) * g.s;
        const y = g.top + r * g.s;
        const f = pegFlash.current.get(`${r}:${i}`);
        const glow = f ? Math.max(0, 1 - (now - f) / 300) : 0;
        if (glow > 0) {
          c.fillStyle = `rgba(255,208,74,${0.35 * glow})`;
          c.beginPath();
          c.arc(x, y, pegR * 3, 0, Math.PI * 2);
          c.fill();
        }
        c.fillStyle = glow > 0 ? "#ffe17a" : "#e9edf7";
        c.beginPath();
        c.arc(x, y, pegR, 0, Math.PI * 2);
        c.fill();
      }
    }

    // slots
    const bw = g.s - 3;
    c.font = `bold ${Math.max(8, Math.min(12, g.s * 0.32))}px ui-monospace, monospace`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (let k = 0; k <= n; k++) {
      const x = g.cx + (k - n / 2) * g.s;
      const b = binBump.current.get(k);
      const bump = b ? Math.max(0, 1 - (now - b) / 320) : 0;
      const y = g.binY + Math.sin(bump * Math.PI) * 6;
      c.fillStyle = binColor(tbl[k], tp);
      roundRect(c, x - bw / 2, y, bw, g.binH, 5);
      c.fill();
      c.fillStyle = "#00000040";
      c.fillRect(x - bw / 2, y + g.binH - 4, bw, 4);
      c.fillStyle = "#1b0d00";
      const m = tbl[k] / 100;
      c.fillText(m >= 100 ? `${Math.round(m)}` : `${m}`, x, y + g.binH / 2 - 1);
    }

    // balls
    for (const ball of balls.current) {
      const pos = ballPos(ball, now, g);
      c.fillStyle = "#ffd04a";
      c.strokeStyle = "#a8740c";
      c.lineWidth = 2;
      c.beginPath();
      c.arc(pos.x, pos.y, Math.max(4, g.s * 0.2), 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
  }

  /** Where a ball is: hopping from pin to pin along its path. */
  function ballPos(ball: Ball, now: number, g: ReturnType<typeof geometry>) {
    const n = ball.path.length;
    const t = (now - ball.t0) / ball.seg; // segments since the start
    const rightsBefore = (r: number) => ball.path.slice(0, r).reduce((a, b) => a + b, 0);
    // contact point on row r: right above pin (rightsBefore(r) + 1) of that row
    const contact = (r: number) => {
      if (r < 0) return { x: g.cx, y: g.top - g.s * 1.1 };
      if (r >= n) return { x: g.cx + (ball.slot - n / 2) * g.s, y: g.binY + 4 };
      return { x: g.cx + (rightsBefore(r) - r / 2) * g.s, y: g.top + r * g.s - g.s * 0.32 };
    };
    const r = Math.min(n, Math.floor(t));
    const f = Math.min(1, t - Math.floor(t));
    const a = contact(r - 1);
    const b = contact(r);
    const hop = r === 0 ? 0 : g.s * 0.28;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f * f - hop * Math.sin(Math.PI * f) * (1 - f) };
  }

  function loop() {
    const now = performance.now();
    {
      for (const ball of [...balls.current]) {
        const t = (now - ball.t0) / ball.seg;
        const row = Math.floor(t) - 1; // the pin row just touched
        if (row > ball.hitRow && row < ball.path.length) {
          ball.hitRow = row;
          const rb = ball.path.slice(0, row).reduce((x, y) => x + y, 0);
          pegFlash.current.set(`${row}:${rb + 1}`, now);
          sfx.pin(0.8 + row / 30);
        }
        if (t >= ball.path.length + 1) {
          balls.current = balls.current.filter((x) => x !== ball);
          binBump.current.set(ball.slot, now);
          ball.done();
        }
      }
    }
    draw(now);
    const busy = balls.current.length > 0 || [...binBump.current.values(), ...pegFlash.current.values()].some((v) => now - v < 340);
    raf.current = busy ? requestAnimationFrame(loop) : 0;
  }

  useEffect(() => {
    draw();
    const onResize = () => draw();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(raf.current);
      balls.current.forEach((b) => b.done());
      balls.current = [];
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => draw(), [rows, risk]); // eslint-disable-line react-hooks/exhaustive-deps

  function dropBall(slot: number, n: number) {
    return new Promise<void>((resolve) => {
      // A random path with exactly `slot` right turns.
      const path: number[] = Array.from({ length: n }, (_, i) => (i < slot ? 1 : 0));
      for (let i = path.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [path[i], path[j]] = [path[j], path[i]];
      }
      if (reduceMotion()) {
        binBump.current.set(slot, performance.now());
        draw();
        resolve();
        return;
      }
      const seg = (prefs.turbo ? 55 : 120) * (12 / Math.max(10, n)) + 20;
      balls.current.push({ path, slot, t0: performance.now(), seg, done: resolve, hitRow: -1 });
      if (!raf.current) raf.current = requestAnimationFrame(loop);
    });
  }

  const max = maxBetFor(top);
  const bet = Math.min(ctx.bet, max);

  async function drop() {
    const now = performance.now();
    if (now - lastDrop.current < 520) return;
    lastDrop.current = now;
    const n = rows;
    setFlying((f) => f + 1);
    await ctx.play({ game: "PLINKO", bet, rows: n, risk }, async (r) => {
      const o = r[0].outcome;
      await dropBall(o.result, n);
      if (o.mult >= 1000) {
        sfx.win(true);
        ctx.celebrate(o.payout, o.mult, o.bet);
      } else if (o.mult >= 200) sfx.win(false);
      else if (o.mult >= 100) sfx.cash();
      else sfx.pin(0.6);
      setRecent((x) => [{ key: Date.now() + Math.random(), mult: o.mult }, ...x].slice(0, 8));
    }, { parallel: true, quiet: true });
    setFlying((f) => f - 1);
  }

  return (
    <GameLayout
      action={
        <>
          <button type="button" className="gx-go" disabled={ctx.busy || flying >= 6} onClick={drop}>
            <Sprite src="/items/disco-ball.png" size={20} className="inline-block align-[-4px]" /> {L.drop}
          </button>
        </>
      }
      controls={
        <>
          <BetBox ctx={{ ...ctx, busy: ctx.busy || flying > 0 }} max={max} />
          <div>
            <span className="gx-label">{L.risk}</span>
            <Segmented value={risk} disabled={flying > 0} onChange={setRisk} options={PLINKO_RISKS.map((k) => [k, k === "LOW" ? L.low : k === "MEDIUM" ? L.medium : L.high] as [PlinkoRisk, string])} />
          </div>
          <div>
            <span className="gx-label">{L.rows}</span>
            <Segmented value={rows} disabled={flying > 0} onChange={setRows} options={PLINKO_ROWS.map((k) => [k, String(k)] as [PlinkoRows, string])} />
          </div>
        </>
      }
      stage={
        <div className="gx-stage relative">
          <canvas ref={canvas} className="block h-[380px] w-full sm:h-[480px] xl:h-[560px]" aria-hidden />
          <div className="absolute right-2 top-2 flex flex-col gap-1">
            {recent.map((r, i) => (
              <span key={r.key} className={`rounded-md px-1.5 py-0.5 text-center font-mono text-[10px] font-bold ${r.mult >= 100 ? "bg-grass-500 text-white" : "bg-[#4a3320] text-[#cdb796]"} ${i === 0 ? "gx-pop" : ""}`}>
                {multText(r.mult)}
              </span>
            ))}
          </div>
        </div>
      }
    />
  );
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
