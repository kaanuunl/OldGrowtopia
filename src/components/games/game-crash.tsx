"use client";

import { GameText } from "@/components/game-text";
import { useEffect, useRef, useState } from "react";
import { CRASH_MAX_TARGET, CRASH_MIN_TARGET, CRASH_RATE, crashCapOf, maxBetFor, payoutOf } from "@/lib/games-config";
import type { SharedCrashView } from "@/lib/games-play";
import { wl } from "@/lib/format";
import { fill } from "@/i18n/games";
import { sfx } from "./fx";
import { BetBox, GameLayout, LockIcon, Recent, Stat, StepButtons, multText, stepMult, type GameCtx, Sprite } from "./shared";

/**
 * Crash, one round for everyone (src/lib/games-play.ts sharedCrashState): bets are taken for a
 * few seconds, then the rocket flies on the server's clock for every player at once. Each player
 * cashes out by hand (or at their auto cash out) before it blows up; the list shows everyone in
 * the round, names partly hidden. The page asks the server about the round several times a second
 * and draws the curve e^(rate * t) from the round's start in between.
 */

type Scene = { m: number; t: number; target: number; cashedAt: number | null; crashed: boolean; sparks: Spark[]; idle: boolean };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string };

const QUICK = [150, 200, 300, 500, 1000, 10000];
const AUTO_KEY = "ogt-crash-auto";

export function Crash({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene>({ m: 1, t: 0, target: 0, cashedAt: null, crashed: false, sparks: [], idle: true });
  const [round, setRound] = useState<SharedCrashView | null>(null);
  const roundRef = useRef<SharedCrashView | null>(null);
  const offset = useRef(0);
  const [target, setTarget] = useState(200);
  const [text, setText] = useState("2.00");
  const [auto, setAutoState] = useState(false);
  const [acting, setActing] = useState(false);
  const [view, setView] = useState<{ m: number; phase: "wait" | "fly" | "crashed"; left: number }>({ m: 100, phase: "wait", left: 0 });
  const viewRef = useRef(view);
  const exploded = useRef(0);
  const reported = useRef(0);

  useEffect(() => {
    try { if (localStorage.getItem(AUTO_KEY) === "1") setAutoState(true); } catch { /* private mode */ }
  }, []);
  const setAuto = (on: boolean) => {
    setAutoState(on);
    try { localStorage.setItem(AUTO_KEY, on ? "1" : "0"); } catch { /* ignore */ }
  };

  // The round, several times a second
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const s = await ctx.shared.state();
      if (!alive || !s) return;
      offset.current = s.now - Date.now();
      roundRef.current = s;
      setRound(s);
      // The lobby stays locked while the player's own bet is in the air
      ctx.shared.lock(!!s.mine && s.mine.status === "IN");
      // The player's bet ended (cashed out or crashed): into the history once
      if (s.mine && s.mine.status !== "IN" && s.phase === "CRASHED" && s.point !== null && reported.current !== s.seq) {
        reported.current = s.seq;
        ctx.shared.finished({ seq: s.seq, bet: s.mine.bet, payout: s.mine.payout, cashedAt: s.mine.cashedAt, point: s.point });
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 400);
    return () => { alive = false; window.clearInterval(id); ctx.shared.lock(false); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The drawing loop
  useEffect(() => {
    let raf = 0;
    let lastWhole = 1;
    const frame = () => {
      const s = roundRef.current;
      const sc = scene.current;
      if (s) {
        const now = Date.now() + offset.current;
        let next = viewRef.current;
        if (s.phase === "CRASHED" && s.point !== null) {
          if (exploded.current !== s.seq) {
            exploded.current = s.seq;
            sc.idle = false;
            sc.m = s.point / 100;
            sc.t = Math.log(Math.max(1.0001, sc.m)) / CRASH_RATE;
            if (s.point < CRASH_MAX_TARGET) boom();
          }
          for (const p of sc.sparks) { p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life -= 1; }
          sc.sparks = sc.sparks.filter((p) => p.life > 0);
          next = { m: s.point, phase: "crashed", left: 0 };
        } else if (now < s.bettingEndsAt) {
          Object.assign(sc, { m: 1, t: 0, cashedAt: null, crashed: false, sparks: [], idle: true });
          lastWhole = 1;
          next = { m: 100, phase: "wait", left: Math.ceil((s.bettingEndsAt - now) / 100) / 10 };
        } else {
          const m = Math.min(CRASH_MAX_TARGET / 100, Math.exp((CRASH_RATE * (now - s.bettingEndsAt)) / 1000));
          Object.assign(sc, { m, t: Math.log(m) / CRASH_RATE, crashed: false, idle: false });
          if (Math.floor(m) > lastWhole) { lastWhole = Math.floor(m); sfx.tick(1 + Math.min(1, lastWhole / 20)); }
          next = { m: Math.floor(m * 100), phase: "fly", left: 0 };
        }
        const mine = s.mine;
        sc.cashedAt = mine && mine.cashedAt > 0 ? mine.cashedAt / 100 : null;
        sc.target = auto && mine?.status === "IN" ? mine.auto : 0;
        const prev = viewRef.current;
        if (prev.m !== next.m || prev.phase !== next.phase || prev.left !== next.left) {
          viewRef.current = next;
          setView(next);
        }
        draw();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const onResize = () => draw();
    window.addEventListener("resize", onResize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); };
  }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps

  function boom() {
    const s = scene.current;
    s.crashed = true;
    sfx.boom();
    const cv = canvas.current;
    if (!cv) return;
    const at = tip(cv, s);
    const colors = ["#ffd04a", "#ff8a3d", "#e2483d", "#fff6e6"];
    s.sparks = Array.from({ length: 46 }, (_, i) => {
      const a = Math.random() * Math.PI * 2;
      const v = 1.5 + Math.random() * 4.5;
      return { x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 30 + Math.random() * 20, color: colors[i % 4] };
    });
  }

  function draw() {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const c = cv.getContext("2d")!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const s = scene.current;
    const padL = 44;
    const padB = 26;
    const gw = w - padL - 16;
    const gh = h - padB - 18;
    const tMax = Math.max(6, s.t * 1.12);
    const mMax = Math.max(2, s.m * 1.18, s.idle ? s.target / 100 * 1.1 : 0);
    const X = (t: number) => padL + (t / tMax) * gw;
    const Y = (m: number) => 18 + gh - ((m - 1) / (mMax - 1)) * gh;

    // Grid and axis labels
    c.font = "11px ui-monospace, monospace";
    c.fillStyle = "#b89a72";
    c.strokeStyle = "#ffffff10";
    c.lineWidth = 1;
    const stepM = niceStep((mMax - 1) / 4);
    for (let m = 1; m <= mMax + 1e-9; m += stepM) {
      const y = Y(m);
      c.beginPath();
      c.moveTo(padL, y);
      c.lineTo(w - 10, y);
      c.stroke();
      c.fillText(`${m.toFixed(m < 10 ? 1 : 0)}×`, 4, y + 4);
    }
    const stepT = niceStep(tMax / 5);
    for (let t = 0; t <= tMax; t += stepT) {
      c.fillText(`${Math.round(t)}s`, X(t) - 6, h - 8);
    }

    // Target line
    const tm = s.target / 100;
    if (s.target > 0 && tm <= mMax) {
      c.setLineDash([6, 6]);
      c.strokeStyle = "#ffd04a88";
      c.beginPath();
      c.moveTo(padL, Y(tm));
      c.lineTo(w - 10, Y(tm));
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = "#ffd04a";
      c.fillText(`${L.target} ${tm.toFixed(2)}×`, w - 110, Y(tm) - 6);
    }

    if (s.idle) return;

    // The curve: m(t) follows the same exponential as the animation.
    const rate = s.t > 0 ? Math.log(Math.max(1.0001, s.m)) / s.t : 0.6;
    c.beginPath();
    c.moveTo(X(0), Y(1));
    const steps = 60;
    for (let i = 1; i <= steps; i++) {
      const t = (s.t * i) / steps;
      c.lineTo(X(t), Y(Math.exp(rate * t)));
    }
    const tipX = X(s.t);
    const tipY = Y(s.m);
    const grad = c.createLinearGradient(0, 18, 0, 18 + gh);
    const tone = s.crashed ? "#e2483d" : s.cashedAt ? "#86d94f" : "#ffd04a";
    grad.addColorStop(0, `${tone}55`);
    grad.addColorStop(1, `${tone}00`);
    c.lineTo(tipX, Y(1));
    c.closePath();
    c.fillStyle = grad;
    c.fill();
    c.beginPath();
    c.moveTo(X(0), Y(1));
    for (let i = 1; i <= steps; i++) {
      const t = (s.t * i) / steps;
      c.lineTo(X(t), Y(Math.exp(rate * t)));
    }
    c.strokeStyle = tone;
    c.lineWidth = 4;
    c.lineCap = "round";
    c.stroke();

    // Cash-out flag
    if (s.cashedAt) {
      const ct = Math.log(s.cashedAt) / rate;
      const fx = X(ct);
      const fy = Y(s.cashedAt);
      c.fillStyle = "#86d94f";
      c.beginPath();
      c.arc(fx, fy, 6, 0, Math.PI * 2);
      c.fill();
      c.font = "bold 12px ui-monospace, monospace";
      c.fillText(`${L.cashedOut} ${s.cashedAt.toFixed(2)}×`, Math.min(fx + 8, w - 150), fy - 10);
    }

    // Rocket at the tip
    if (!s.crashed) {
      const slope = Math.atan2(Y(Math.exp(rate * (s.t + 0.05))) - tipY, X(s.t + 0.05) - tipX);
      c.save();
      c.translate(tipX, tipY);
      c.rotate(slope);
      // flame
      const fl = 10 + Math.random() * 8;
      c.fillStyle = "#ff8a3d";
      c.beginPath();
      c.moveTo(-14, -5);
      c.lineTo(-14 - fl, 0);
      c.lineTo(-14, 5);
      c.fill();
      c.fillStyle = "#ffd04a";
      c.beginPath();
      c.moveTo(-14, -3);
      c.lineTo(-14 - fl * 0.6, 0);
      c.lineTo(-14, 3);
      c.fill();
      // body
      c.fillStyle = "#e9edf7";
      c.beginPath();
      c.moveTo(16, 0);
      c.quadraticCurveTo(8, -9, -14, -7);
      c.lineTo(-14, 7);
      c.quadraticCurveTo(8, 9, 16, 0);
      c.fill();
      c.fillStyle = "#e2483d";
      c.beginPath();
      c.moveTo(-8, -7);
      c.lineTo(-16, -13);
      c.lineTo(-14, -6);
      c.moveTo(-8, 7);
      c.lineTo(-16, 13);
      c.lineTo(-14, 6);
      c.fill();
      c.fillStyle = "#62d5ff";
      c.beginPath();
      c.arc(4, 0, 3.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // Explosion sparks
    for (const p of s.sparks) {
      c.globalAlpha = Math.max(0, p.life / 40);
      c.fillStyle = p.color;
      c.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    c.globalAlpha = 1;
  }

  function tip(cv: HTMLCanvasElement, s: Scene) {
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    const padL = 44;
    const gw = w - padL - 16;
    const gh = h - 26 - 18;
    const tMax = Math.max(6, s.t * 1.12);
    const mMax = Math.max(2, s.m * 1.18);
    return { x: padL + (s.t / tMax) * gw, y: 18 + gh - ((s.m - 1) / (mMax - 1)) * gh };
  }

  const setFromText = (v: string) => {
    setText(v);
    const n = Math.round(Number(v.replace(",", ".")) * 100);
    if (Number.isFinite(n)) setTarget(Math.max(CRASH_MIN_TARGET, Math.min(CRASH_MAX_TARGET, n)));
  };

  async function placeBet() {
    if (acting) return;
    setActing(true);
    await ctx.shared.bet(Math.min(ctx.bet, maxBet), auto ? target : 0);
    setActing(false);
  }

  async function cashNow() {
    const s = roundRef.current;
    if (!s || acting) return;
    setActing(true);
    const now = Date.now() + offset.current;
    const claimed = Math.floor(Math.exp((CRASH_RATE * Math.max(0, now - s.bettingEndsAt)) / 1000) * 100);
    const res = await ctx.shared.cashOut(claimed);
    setActing(false);
    if (res && res.cashedAt > 0) {
      sfx.cash();
      ctx.celebrate(res.payout, res.cashedAt, res.bet);
    }
  }

  const maxBet = maxBetFor(200);
  const mine = round?.mine ?? null;
  const betting = view.phase === "wait" && round?.phase !== "CRASHED";
  const flying = view.phase === "fly";
  const inAir = !!mine && mine.status === "IN";
  const recent = (round?.recent ?? []).slice(0, 12).map((r) => ({
    key: String(r.seq), text: multText(r.point), tone: r.point >= 200 ? "win" as const : "lose" as const,
  }));
  const color = view.phase === "crashed" ? "text-lava-400" : mine?.status === "CASHED" ? "text-grass-300" : "text-[#fff6e6]";
  const stake = Math.min(ctx.bet, maxBet);
  const cap = crashCapOf(stake);

  let button: React.ReactNode;
  if (betting && !mine)
    button = <button type="button" className="gx-go" disabled={acting || ctx.busy} onClick={() => void placeBet()}><Sprite src="/items/jetpack.png" size={22} className="inline-block align-[-4px]" /> {L.placeBet}</button>;
  else if (betting && mine)
    button = <button type="button" className="gx-go" disabled>✓ {L.betPlaced}</button>;
  else if (flying && inAir)
    button = (
      <button type="button" className="gx-go" data-tone="gold" disabled={acting || view.m < CRASH_MIN_TARGET} onClick={() => void cashNow()}>
        <Sprite src="/items/giant-pot-o-gold.png" size={22} className="inline-block align-[-4px]" /> {L.cashNow} {multText(view.m)} · +{wl(Math.max(0, payoutOf(mine!.bet, Math.min(view.m, crashCapOf(mine!.bet))) - mine!.bet))}
      </button>
    );
  else button = <button type="button" className="gx-go" disabled>{view.phase === "crashed" ? L.nextRound : L.waitNext}</button>;

  return (
    <GameLayout
      action={button}
      controls={
        <>
          <BetBox ctx={{ ...ctx, busy: ctx.busy || !!mine }} max={maxBet} />
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="gx-label mb-0">{L.cashoutAt}</span>
              <button type="button" role="switch" aria-checked={auto} aria-label={L.cashoutAt} disabled={!!mine} onClick={() => setAuto(!auto)} className="gx-switch">
                <span className="gx-switch-knob" aria-hidden />
                <span className="text-[11px] font-bold">{auto ? L.on : L.off}</span>
              </button>
            </div>
            <StepButtons disabled={!!mine || !auto} onStep={(d) => { const n = stepMult(target, d, CRASH_MIN_TARGET, CRASH_MAX_TARGET); setTarget(n); setText((n / 100).toFixed(2)); }}>
              <input className="gx-field disabled:opacity-40" inputMode="decimal" value={text} disabled={!!mine || !auto} onChange={(e) => setFromText(e.target.value)} onBlur={() => setText((target / 100).toFixed(2))} />
            </StepButtons>
            <div className="mt-1.5 grid grid-cols-6 gap-1">
              {QUICK.map((q) => (
                <button key={q} type="button" className="gx-chip py-1 text-[11px] disabled:opacity-40" aria-pressed={auto && target === q} disabled={!!mine || !auto} onClick={() => { setTarget(q); setText((q / 100).toFixed(2)); }}>
                  {q / 100}×
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Stat label={L.multiplier}>{multText(view.phase === "wait" ? 100 : view.m)}</Stat>
            <Stat label={L.profit} tone="good">+{wl(Math.max(0, payoutOf(stake, Math.min(cap, auto ? target : Math.max(CRASH_MIN_TARGET, view.m))) - stake))}</Stat>
          </div>
        </>
      }
      stage={
        <div className="space-y-2">
          <Recent items={recent} />
          <div className="gx-stage">
            <canvas ref={canvas} className="block h-[340px] w-full sm:h-[440px] xl:h-[520px]" aria-hidden />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              {view.phase === "wait" ? (
                <>
                  <div className="font-display text-sm font-bold uppercase tracking-widest text-[color:var(--gx-muted)]">{L.round} #{round?.seq ?? "…"}</div>
                  <div className="font-display text-4xl font-bold text-gold-300 drop-shadow-[0_4px_0_#0008] sm:text-5xl">{fill(L.startsIn, { s: view.left.toFixed(1) })}</div>
                </>
              ) : (
                <>
                  <div className={`font-display text-5xl font-bold drop-shadow-[0_4px_0_#0008] sm:text-6xl ${color}`}>{multText(view.m)}</div>
                  {view.phase === "crashed" && <div className="gx-pop mt-1 font-display text-lg font-bold tracking-widest text-lava-400">{L.crashed}</div>}
                  {mine?.status === "CASHED" && <div className="gx-pop mt-1 font-display text-lg font-bold tracking-widest text-grass-300">{L.cashedOut} {multText(mine.cashedAt)}</div>}
                </>
              )}
            </div>
          </div>
          <Players L={L} round={round} />
        </div>
      }
    />
  );
}

/** Everyone in the round: name (partly hidden), bet, and how it went. */
function Players({ L, round }: { L: GameCtx["L"]; round: SharedCrashView | null }) {
  const bets = round?.bets ?? [];
  const over = round?.phase === "CRASHED";
  return (
    <div className="gx-panel p-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[color:var(--gx-muted)]">
        <span>{L.players} · {bets.length}</span>
        <span className="font-mono normal-case">{wl(bets.reduce((a, b) => a + b.bet, 0))}</span>
      </div>
      {bets.length === 0 ? (
        <p className="py-2 text-center text-xs text-[color:var(--gx-muted)]">—</p>
      ) : (
        <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs [scrollbar-width:thin]">
          {bets.map((b, i) => (
            <li key={`${b.name}-${i}`} className={`grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-md px-2 py-1 ${b.me ? "bg-gold-400/10" : ""}`}>
              <span className="overflow-hidden text-white"><GameText text={b.name} /></span>
              <span className="flex items-center gap-1 font-mono text-[#e2cfae]"><LockIcon amount={b.bet} size={13} />{wl(b.bet)}</span>
              <span className={`w-24 text-right font-mono font-bold ${b.status === "CASHED" ? "text-grass-300" : b.status === "LOST" || over ? "text-lava-400" : "text-[color:var(--gx-muted)]"}`}>
                {b.status === "CASHED" ? `${multText(b.cashedAt)} +${wl(b.payout - b.bet)}` : b.status === "LOST" || over ? `-${wl(b.bet)}` : b.auto ? `→ ${multText(b.auto)}` : "…"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-6)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}
