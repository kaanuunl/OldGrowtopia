"use client";

import { GameText } from "@/components/game-text";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cashOutSharedAction, cashOutStepAction, liveFeedAction, pickStepAction, placeSharedBetAction, playRoundAction, sharedCrashStateAction, startStepAction,
  type PlayResult, type SharedBetResult, type SharedStateResult, type StepResult,
} from "@/lib/games-actions";
import type { FeedRow, PlayedRound, SharedCrashView, StepView } from "@/lib/games-play";
import {
  HILO_MAX_STEPS, SLOT_MACHINES, baccaratDeal, slotMachineOf, slotMult, slotReelsOf, CASE_TABLES, KENO_TABLE, PLINKO_TABLE, TOWER_LEVELS, WHEEL_SEGMENTS, findCase, findItemCase, minesMult, parseDiceChoice,
  parsePlinkoChoice, remeOf, rouletteColor, towersMult, type GameKind, type StepInput, type TowerLevel, type WheelRisk,
} from "@/lib/games-config";
import { wl } from "@/lib/format";
import type { GamesLabels } from "@/i18n/games";
import { SITE_WL_EVENT } from "@/components/currency-cycle";
import { loadPrefs, savePrefs, sfx } from "./fx";
import { Lobby } from "./lobby";
import { LockIcon, multText, type GameCtx, type HistoryRow, type PlayInput, type PlayOpts } from "./shared";
import { Roulette } from "./game-roulette";
import { Crash } from "./game-crash";
import { Reme } from "./game-reme";
import { Limbo } from "./game-limbo";
import { CoinFlip } from "./game-coinflip";
import { Towers } from "./game-towers";
import { Mines } from "./game-mines";
import { Cases } from "./game-cases";
import { Dice } from "./game-dice";
import { Keno } from "./game-keno";
import { Plinko } from "./game-plinko";
import { Wheel } from "./game-wheel";
import { Slots } from "./game-slots";
import { Baccarat } from "./game-baccarat";
import { HiLo } from "./game-hilo";

/**
 * OldDice (/panel/games): a lobby of twelve games and the chosen one.
 *
 * The server plays every round first (src/lib/games-actions.ts); animations
 * only show the result it returned. The balance on screen moves when the
 * animation ends, so the outcome is not spoiled; the panel's live refresh
 * (src/components/live-refresh.tsx) is paused while anything animates and
 * runs once afterwards.
 */

export type { HistoryRow } from "./shared";

type Props = {
  labels: GamesLabels;
  initialBalance: number;
  /** The World Lock Bank part of initialBalance (the rest is the backpack) */
  initialBank: number;
  initialHistory: HistoryRow[];
  initialStep: StepView | null;
  seed: { serverSeedHash: string; clientSeed: string; nonce: number };
};

type Flash = { key: number; payout: number; mult: number; bet: number };

export function GamesBoard({ labels: L, initialBalance, initialBank, initialHistory, initialStep, seed: initialSeed }: Props) {
  const [game, setGame] = useState<GameKind>(initialStep?.game ?? "CRASH");
  const gameRef = useRef(game);
  gameRef.current = game;
  const [balance, setBalance] = useState(initialBalance); // @note what can be bet: the backpack wallet + the World Lock Bank
  const [bank, setBank] = useState(initialBank);
  const [history, setHistory] = useState(initialHistory);
  const [, setSeed] = useState(initialSeed); // @note kept in step with the rounds (the fair box below the board reads the server's)
  const [bet, setBetState] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState<Flash | null>(null);
  const [prefs, setPrefs] = useState({ sound: true, turbo: false, instant: false });
  const [stepView, setStepView] = useState<StepView | null>(initialStep);
  const [stepBusy, setStepBusy] = useState(false);
  const [crashFlying, setCrashFlying] = useState(false);
  const crashHeld = useRef(false);
  const router = useRouter();
  const inflight = useRef(0);
  const exclusive = useRef(false);
  const confetti = useRef<ConfettiHandle | null>(null);
  const coins = useRef<CoinRainHandle | null>(null);
  const fireworks = useRef<FireworksHandle | null>(null);
  const [lossKey, setLossKey] = useState(0);
  const stageWrap = useRef<HTMLDivElement>(null);

  useEffect(() => setPrefs(loadPrefs()), []);
  const setBet = useCallback((n: number) => setBetState(n), []);

  // Between rounds, follow the balance the server renders (WL that arrived from the game).
  useEffect(() => {
    if (inflight.current === 0) {
      setBalance(initialBalance);
      setBank(initialBank);
    }
  }, [initialBalance, initialBank]);

  // The profile box shows the same balance: the stake leaves it at once, the payout arrives with the result.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(SITE_WL_EVENT, { detail: Math.max(0, balance - bank) })); // @note the profile box shows the backpack only
  }, [balance, bank]);

  // Never leave the live refresh paused when the page is left mid-round.
  useEffect(() => () => document.documentElement.removeAttribute("data-live-hold"), []);

  const hold = () => {
    inflight.current++;
    document.documentElement.setAttribute("data-live-hold", "");
  };
  const release = () => {
    inflight.current = Math.max(0, inflight.current - 1);
    if (inflight.current === 0) {
      document.documentElement.removeAttribute("data-live-hold");
      router.refresh();
    }
  };

  const celebrate = useCallback((payout: number, mult: number, roundBet: number) => {
    if (payout <= 0) return;
    setFlash({ key: Date.now() + Math.random(), payout, mult, bet: roundBet });
    // Every win drops gems like a broken block: they burst out and bounce on the Bedrock floor
    coins.current?.burst(mult);
    if (mult >= 500) confetti.current?.burst(mult >= 2000 ? 220 : 120);
    // Locks rain down on a win: more, and bigger locks, the bigger the multiplier
    if (mult >= 150) coins.current?.rain(mult);
    // 10x and more: the game's fireworks launch from the floor; 50x and more: the stage shakes
    if (mult >= 1000) fireworks.current?.launch(mult >= 10000 ? 9 : mult >= 5000 ? 6 : 3);
    // (Web Animations on the wrapper: a key or class change would remount the game and lose its round)
    if (mult >= 5000 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stageWrap.current?.animate(
        [{ transform: "none" }, { transform: "translate(-6px, 3px)" }, { transform: "translate(5px, -4px)" }, { transform: "translate(-4px, 2px)" }, { transform: "translate(3px, -1px)" }, { transform: "none" }],
        { duration: 450, easing: "ease-out" },
      );
    }
  }, []);

  const pushHistory = (rows: HistoryRow[]) => setHistory((h) => [...rows, ...h].slice(0, 25));

  /* Auto play: the last instant round of this game again, N times (stops on Stop, an error or an empty balance) */
  const lastRun = useRef<{ input: PlayInput; show: (rounds: PlayedRound[]) => Promise<void>; opts: PlayOpts } | null>(null);
  const autoStop = useRef(false);
  const [autoLeft, setAutoLeft] = useState(0);
  async function runAuto(n: number) {
    autoStop.current = false;
    for (let i = n; i > 0; i--) {
      const r = lastRun.current;
      if (autoStop.current || !r || r.input.game !== gameRef.current) break;
      setAutoLeft(i);
      const res = await play(r.input, r.show, r.opts, true);
      if (!res) break;
    }
    setAutoLeft(0);
  }

  async function play(input: PlayInput, show: (rounds: PlayedRound[]) => Promise<void>, opts: PlayOpts = {}, fromAuto = false) {
    if (exclusive.current) return null;
    if (!fromAuto && !opts.parallel) lastRun.current = { input, show, opts };
    if (opts.parallel && inflight.current >= 8) return null;
    if (!opts.parallel) {
      exclusive.current = true;
      setBusy(true);
    }
    hold();
    setError("");
    let released = false;
    const unlock = () => {
      if (released || opts.parallel) return;
      released = true;
      exclusive.current = false;
      setBusy(false);
    };
    try {
      let res: PlayResult;
      try {
        res = await playRoundAction(input);
      } catch {
        res = { ok: false, error: L.errors.busy };
      }
      if (!res.ok) {
        setError(res.error);
        return null;
      }
      const rounds = res.rounds;
      const stake = rounds.reduce((a, r) => a + r.outcome.bet, 0);
      const paid = rounds.reduce((a, r) => a + r.outcome.payout, 0);
      // The stake leaves the balance at once; the payout arrives with the result.
      setBalance((b) => b - stake);
      const last = rounds[rounds.length - 1];
      setSeed((s) => ({ ...s, nonce: last.nonce + 1, serverSeedHash: last.serverSeedHash, clientSeed: last.clientSeed }));
      await show(rounds);
      setBalance((b) => b + paid);
      pushHistory(rounds.map((r) => ({
        id: `${r.nonce}-${r.at}`, game: r.outcome.game, bet: r.outcome.bet, payout: r.outcome.payout,
        choice: r.outcome.choice, result: r.outcome.result, nonce: r.nonce, at: r.at,
      })).reverse());
      if (!opts.quiet) {
        const bestMult = Math.max(...rounds.map((r) => r.outcome.mult));
        if (paid > 0) {
          sfx.win(bestMult >= 1000);
          celebrate(paid, rounds.length === 1 ? rounds[0].outcome.mult : Math.round((paid * 100) / stake), stake);
        } else {
          sfx.lose();
          setLossKey(Date.now());
        }
      }
      return rounds;
    } finally {
      unlock();
      release();
    }
  }

  /* Mines / Towers ------------------------------------------------------ */

  function applyStep(res: StepResult, finished?: (v: StepView) => void): StepView | null {
    if (!res.ok) {
      setError(res.error);
      return null;
    }
    const v = res.view;
    setStepView(v);
    setBalance(res.balance);
    if (res.bank !== undefined) setBank(res.bank);
    if (v.status === "DONE") {
      pushHistory([{ id: v.id, game: v.game, bet: v.bet, payout: v.payout, choice: v.choice, result: v.picks.length - (v.busted ? 1 : 0), nonce: v.nonce, at: v.at }]);
      finished?.(v);
    }
    return v;
  }

  async function stepCall(fn: () => Promise<StepResult>, finished?: (v: StepView) => void) {
    if (stepBusy) return null;
    setStepBusy(true);
    setError("");
    hold();
    try {
      let res: StepResult;
      try {
        res = await fn();
      } catch {
        res = { ok: false, error: L.errors.busy };
      }
      return applyStep(res, finished);
    } finally {
      setStepBusy(false);
      release();
    }
  }

  const step: GameCtx["step"] = {
    active: stepView,
    busy: stepBusy,
    start: (input: StepInput) => stepCall(() => startStepAction(input)).then((v) => {
      if (v) setSeed((s) => ({ ...s, nonce: v.nonce + 1, serverSeedHash: v.serverSeedHash, clientSeed: v.clientSeed }));
      return v;
    }),
    pick: (tile: number) => (stepView ? stepCall(() => pickStepAction(stepView.id, tile), (v) => { if (!v.busted) celebrate(v.payout, v.mult, v.bet); }) : Promise.resolve(null)),
    cashOut: () => (stepView ? stepCall(() => cashOutStepAction(stepView.id), (v) => { sfx.cash(); celebrate(v.payout, v.mult, v.bet); }) : Promise.resolve(null)),
  };

  /* Shared Crash --------------------------------------------------------- */

  const lastShared = useRef<SharedCrashView | null>(null);
  const shared: GameCtx["shared"] = {
    state: async () => {
      let res: SharedStateResult;
      try {
        res = await sharedCrashStateAction();
      } catch {
        return null;
      }
      if (!res.ok) return null;
      lastShared.current = res.state;
      if (inflight.current === 0 || crashHeld.current) {
        setBalance(res.state.balance);
        setBank(res.state.bank);
      }
      return res.state;
    },
    bet: async (roundBet: number, auto: number) => {
      setError("");
      let res: SharedBetResult;
      try {
        res = await placeSharedBetAction(roundBet, auto);
      } catch {
        res = { ok: false, error: L.errors.busy };
      }
      if (!res.ok) {
        setError(res.error);
        return false;
      }
      setBalance(res.balance);
      if (res.bank !== undefined) setBank(res.bank);
      sfx.click();
      return true;
    },
    cashOut: async (claimed: number) => {
      let res: SharedBetResult;
      try {
        res = await cashOutSharedAction(claimed);
      } catch {
        res = { ok: false, error: L.errors.busy };
      }
      if (!res.ok) {
        setError(res.error);
        return null;
      }
      setBalance(res.balance);
      if (res.bank !== undefined) setBank(res.bank);
      return { payout: res.payout ?? 0, cashedAt: res.cashedAt ?? 0, bet: lastShared.current?.mine?.bet ?? 0 };
    },
    lock: (on: boolean) => {
      if (on === crashHeld.current) return;
      crashHeld.current = on;
      setCrashFlying(on);
      if (on) hold();
      else release();
    },
    finished: (r) => {
      pushHistory([{ id: `crash-${r.seq}`, game: "CRASH", bet: r.bet, payout: r.payout, choice: `S${r.cashedAt}`, result: r.point, nonce: r.seq, at: new Date().toISOString() }]);
      if (r.payout <= 0) sfx.lose();
    },
  };

  const stepOpen = stepView?.status === "ACTIVE";
  const ctx: GameCtx = { L, balance, busy: busy || stepBusy || crashFlying, bet, setBet, play, step, shared, history, celebrate };
  const toggle = (k: "sound" | "turbo" | "instant") => {
    const next = { ...prefs, [k]: !prefs[k] };
    setPrefs(next);
    savePrefs(next);
    if (k === "sound" && next.sound) sfx.click();
  };

  return (
    <section className="space-y-4">
      <div className="card px-2.5 py-2">
        <Lobby L={L} value={game} disabled={busy || stepOpen || crashFlying} onPick={(g) => { setGame(g); setError(""); sfx.click(); }} />
        {stepOpen && <p className="mt-3 text-center text-xs text-gold-300">{L.errors.active}</p>}
      </div>

      <div className="card relative space-y-3 p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="gt-h2 flex items-center gap-2">{L.games[game]}</h2>
          {/* "No animations": every round shows its result at once; auto play repeats the last round */}
          <div className="flex items-center gap-1">
            {!["CRASH", "MINES", "TOWERS", "HILO"].includes(game) && (autoLeft > 0 ? (
              <button type="button" className="gx-toggle" aria-pressed onClick={() => { autoStop.current = true; }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/items/mechanical-butler.png" alt="" width={20} height={20} className="gx-pixel gx-toggle-icon" />
                {L.stop} · {autoLeft}
              </button>
            ) : (
              <div className="flex items-center gap-0.5 rounded-[9px] bg-[#2b1d12] p-0.5" title={L.auto}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/items/mechanical-butler.png" alt="" width={20} height={20} className="gx-pixel mx-1" />
                {[10, 25, 100].map((n) => (
                  <button key={n} type="button" className="gx-chip h-7 px-2 text-[11px]" disabled={busy || !lastRun.current || lastRun.current.input.game !== game} onClick={() => void runAuto(n)}>
                    {n}
                  </button>
                ))}
              </div>
            ))}
            <button
              key={prefs.instant ? "on" : "off"}
              type="button"
              className="gx-toggle"
              aria-pressed={prefs.instant}
              title={L.instant}
              onClick={() => toggle("instant")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/items/pegasus-wings.png" alt="" width={20} height={20} className="gx-pixel gx-toggle-icon" />
              {L.instant}
            </button>
          </div>
        </div>
        <div ref={stageWrap} className="relative">
          {game === "ROULETTE" && <Roulette ctx={ctx} />}
          {game === "CRASH" && <Crash ctx={ctx} />}
          {game === "REME" && <Reme ctx={ctx} />}
          {game === "LIMBO" && <Limbo ctx={ctx} />}
          {game === "COINFLIP" && <CoinFlip ctx={ctx} />}
          {game === "TOWERS" && <Towers ctx={ctx} />}
          {game === "MINES" && <Mines ctx={ctx} />}
          {game === "CASE" && <Cases ctx={ctx} />}
          {game === "DICE" && <Dice ctx={ctx} />}
          {game === "KENO" && <Keno ctx={ctx} />}
          {game === "PLINKO" && <Plinko ctx={ctx} />}
          {game === "WHEEL" && <Wheel ctx={ctx} />}
          {game === "SLOTS" && <Slots ctx={ctx} />}
          {game === "BACCARAT" && <Baccarat ctx={ctx} />}
          {game === "HILO" && <HiLo ctx={ctx} />}
          <Confetti handle={confetti} />
          <CoinRain handle={coins} />
          <Fireworks handle={fireworks} />
          {lossKey > 0 && <div key={lossKey} className="gx-loss pointer-events-none absolute inset-0 z-10 rounded-[14px]" aria-hidden />}
          {flash && <WinFlash key={flash.key} flash={flash} L={L} onDone={() => setFlash(null)} />}
        </div>
        {error && <p className="rounded-lg border border-lava-400/30 bg-lava-400/10 px-3.5 py-2.5 text-sm text-[#ffb0a5]" role="alert">{error}</p>}
      </div>

      {/* Small, side by side at the bottom: everyone's live rounds and the player's own */}
      <div className="grid gap-3 xl:grid-cols-2">
        <LiveFeed L={L} />
        <History L={L} rows={history} />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Win banner and confetti                                             */
/* ------------------------------------------------------------------ */

function WinFlash({ flash, L, onDone }: { flash: Flash; L: GamesLabels; onDone: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onDone, 1900);
    return () => window.clearTimeout(t);
  }, [onDone]);
  const big = flash.mult >= 1000;
  // The banner's word grows with the win (multipliers are x100: 200 = 2x)
  const tier = flash.mult >= 50000 ? L.tierLegend : flash.mult >= 5000 ? L.tierMega : flash.mult >= 1000 ? L.tierBig : flash.mult >= 200 ? L.tierNice : "";
  // The payout counts up from 0
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / 650);
      setShown(Math.round(flash.payout * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [flash.payout]);
  return (
    <div
      role="status"
      className={`gx-flash pointer-events-none absolute left-1/2 top-1/2 z-30 lg:left-[calc(50%+132px)] min-w-[210px] rounded-2xl border-2 px-6 py-3 text-center shadow-[0_10px_40px_#000a] backdrop-blur-sm ${big ? "border-gold-400 bg-[#2a1f05]/90" : "border-grass-400 bg-[#0f2a10]/90"}`}
    >
      <div className={`gx-rays ${big ? "gx-rays-gold" : ""}`} aria-hidden />
      {tier && <div className={`gx-tier ${big ? "gx-tier-gold" : ""}`}>{tier}</div>}
      <div className={`gx-pulse-text font-display text-3xl font-bold sm:text-4xl ${big ? "text-gold-300" : "text-grass-300"}`}>{multText(flash.mult)}</div>
      <div className="mt-1 flex items-center justify-center gap-1.5 font-mono text-sm font-bold text-[#fff6e6]">
        <LockIcon amount={flash.payout} size={18} />+{wl(shown)}
      </div>
      <div className="text-[11px] text-[#e2cfae]">{L.won}</div>
    </div>
  );
}

type ConfettiHandle = { burst: (n: number) => void };

function Confetti({ handle }: { handle: React.MutableRefObject<ConfettiHandle | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const c = canvas.getContext("2d");
    if (!c) return;
    type P = { x: number; y: number; vx: number; vy: number; r: number; s: number; color: string; life: number };
    let parts: P[] = [];
    let raf = 0;
    const colors = ["#ffd04a", "#86d94f", "#62d5ff", "#c4a8ff", "#ff8a7a", "#fff6e6"];
    const frame = () => {
      const w = canvas.width;
      const h = canvas.height;
      c.clearRect(0, 0, w, h);
      parts = parts.filter((p) => p.life > 0 && p.y < h + 20);
      for (const p of parts) {
        p.vy += 0.18;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.s;
        p.life -= 1;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.r);
        c.globalAlpha = Math.min(1, p.life / 30);
        c.fillStyle = p.color;
        c.fillRect(-4, -2.5, 8, 5);
        c.restore();
      }
      raf = parts.length ? requestAnimationFrame(frame) : 0;
    };
    handle.current = {
      burst(n) {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width;
        canvas.height = rect.height;
        // The stage sits right of the 300 px controls on wide screens.
        const cx = rect.width / 2 + (window.matchMedia("(min-width: 1024px)").matches ? 156 : 0);
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
          const v = 6 + Math.random() * 8;
          parts.push({
            x: cx + (Math.random() - 0.5) * 60, y: rect.height * 0.55,
            vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6, s: (Math.random() - 0.5) * 0.3,
            color: colors[i % colors.length], life: 110 + Math.random() * 60,
          });
        }
        if (!raf) raf = requestAnimationFrame(frame);
      },
    };
    return () => {
      cancelAnimationFrame(raf);
      handle.current = null;
    };
  }, [handle]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 z-20 h-full w-full" aria-hidden />;
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

function colorName(L: GamesLabels, c: string) {
  return c === "RED" ? L.red : c === "BLACK" ? L.black : L.green;
}

export function resultText(L: GamesLabels, row: Pick<HistoryRow, "game" | "choice" | "result">): string {
  switch (row.game) {
    case "ROULETTE":
      return `${row.result} ${colorName(L, rouletteColor(row.result))} (${colorName(L, row.choice)})`;
    case "WHEEL": {
      const m = WHEEL_SEGMENTS[row.choice as WheelRisk]?.[row.result] ?? 0;
      return `${multText(m)} · ${row.choice === "LOW" ? L.low : row.choice === "MEDIUM" ? L.medium : L.high}`;
    }
    case "CASE": {
      const itemBox = findItemCase(row.choice);
      if (itemBox) {
        const p = itemBox.prizes[row.result];
        return `${L.caseNames[row.choice] ?? row.choice}: ${p ? `${p.name}${p.count > 1 ? ` ×${p.count}` : ""}` : "?"}`;
      }
      const box = findCase(row.choice);
      const p = box ? CASE_TABLES[box.table][row.result] : undefined;
      return `${L.caseNames[row.choice] ?? row.choice}: ${p ? `${L.tiers[p.tier]} ${multText(p.mult)}` : "?"}`;
    }
    case "DICE": {
      const { over, target } = parseDiceChoice(row.choice);
      return `${(row.result / 100).toFixed(2)} (${over ? L.rollOver : L.rollUnder} ${(target / 100).toFixed(2)})`;
    }
    case "CRASH":
      if (row.choice.startsWith("S")) {
        const at = Number(row.choice.slice(1)) || 0;
        return `${multText(row.result)} (${at > 0 ? `${L.cashedOut} ${multText(at)}` : L.manualLost})`;
      }
      if (row.choice.startsWith("M")) {
        const at = Number(row.choice.slice(1)) || 0;
        return `${multText(row.result)} (${at > 0 ? `${L.manualAt} ${multText(at)}` : L.manualLost})`;
      }
      return `${multText(row.result)} (${L.target} ${multText(Number(row.choice))})`;
    case "LIMBO":
      return `${multText(row.result)} (${L.target} ${multText(Number(row.choice))})`;
    case "PLINKO": {
      const { rows, risk } = parsePlinkoChoice(row.choice);
      const m = PLINKO_TABLE[rows]?.[risk]?.[row.result] ?? 0;
      return `${multText(m)} · ${rows} ${L.rows} · ${risk === "LOW" ? L.low : risk === "MEDIUM" ? L.medium : L.high}`;
    }
    case "COINFLIP":
      return `${row.result === 0 ? L.sideWL : L.sideDL} (${row.choice === "WL" ? L.sideWL : L.sideDL})`;
    case "REME": {
      const p = Math.floor(row.result / 37);
      const h = row.result % 37;
      return `${L.you} ${p} (${remeOf(p)}) · ${L.house} ${h} (${remeOf(h)})`;
    }
    case "KENO": {
      const picks = row.choice ? row.choice.split(",").length : 0;
      return `${row.result}/${picks} ${L.hits} · ${multText(KENO_TABLE[picks]?.[row.result] ?? 0)}`;
    }
    case "MINES":
      return `${row.choice} ${L.minesCount} · ${row.result} ✓ · ${multText(minesMult(Number(row.choice), row.result))}`;
    case "SLOTS": {
      const machine = slotMachineOf(row.choice);
      const reels = slotReelsOf(row.result, machine);
      return `${L.slotMachines[machine]}: ${reels.map((i) => SLOT_MACHINES[machine].symbols[i].id.toUpperCase()).join(" · ")} · ${multText(slotMult(reels, machine))}`;
    }
    case "BACCARAT": {
      const d = baccaratDeal(row.result);
      const nm = (s: string) => (s === "PLAYER" ? L.bacPlayer : s === "BANKER" ? L.bacBanker : L.bacTie);
      return `${nm(d.winner)} ${d.pt}-${d.bt} (${nm(row.choice)})`;
    }
    case "HILO":
      return `${row.result}/${HILO_MAX_STEPS} ✓`;
    case "TOWERS":
      return `${L.levels[row.choice] ?? row.choice} · ${row.result}/${8} ${L.floor} · ${multText(TOWER_LEVELS[row.choice as TowerLevel] ? towersMult(row.choice as TowerLevel, row.result) : 0)}`;
  }
}

function History({ L, rows }: { L: GamesLabels; rows: HistoryRow[] }) {
  return (
    <div className="card p-3">
      <h2 className="text-sm font-bold text-ink-100">{L.historyTitle}</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-ink-400">{L.noHistory}</p>
      ) : (
        <div className="mt-2 max-h-72 overflow-auto [scrollbar-width:thin]">
          <table className="w-full min-w-[460px] text-left text-[11px]">
            <thead className="text-ink-500">
              <tr>
                <th className="py-1.5 pr-2">{L.colRound}</th>
                <th className="py-1.5 pr-2">{L.colGame}</th>
                <th className="py-1.5 pr-2">{L.colResult}</th>
                <th className="py-1.5 pr-2 text-right">{L.colBet}</th>
                <th className="py-1.5 text-right">{L.feedProfit}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-night-700">
                  <td className="py-1.5 pr-2 font-mono text-ink-500">#{r.nonce}</td>
                  <td className="py-1.5 pr-2 text-ink-300">{L.games[r.game] ?? r.game}</td>
                  <td className="py-1.5 pr-2 text-ink-300">{resultText(L, r)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono text-ink-400"><span className="inline-flex items-center gap-1"><LockIcon amount={r.bet} size={13} />{wl(r.bet)}</span></td>
                  <td className={`py-1.5 text-right font-mono font-bold ${r.payout - r.bet > 0 ? "text-grass-300" : r.payout - r.bet < 0 ? "text-lava-300" : "text-ink-500"}`}>
                    <span className="inline-flex items-center justify-end gap-1">
                      <LockIcon amount={Math.max(1, Math.abs(r.payout - r.bet))} size={13} />
                      {r.payout - r.bet > 0 ? "+" : r.payout - r.bet < 0 ? "-" : ""}{wl(Math.abs(r.payout - r.bet))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Live feed: everyone's latest rounds                                 */
/* ------------------------------------------------------------------ */

function LiveFeed({ L }: { L: GamesLabels }) {
  const [rows, setRows] = useState<FeedRow[]>([]);
  const seen = useRef(new Set<string>());
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      let next: FeedRow[] = [];
      try {
        next = await liveFeedAction();
      } catch {
        return;
      }
      if (!alive || !next.length) return;
      const first = seen.current.size === 0;
      const added = new Set(next.filter((r) => !seen.current.has(r.id)).map((r) => r.id));
      next.forEach((r) => seen.current.add(r.id));
      setRows(next);
      if (!first) setFresh(added);
    };
    void tick();
    const id = window.setInterval(() => void tick(), 3000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);
  return (
    <div className="card p-3">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink-100"><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-grass-400" aria-hidden />{L.liveFeed}</h2>
      <div className="mt-2 max-h-72 overflow-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[420px] text-left text-[11px]">
          <thead className="text-ink-500">
            <tr>
              <th className="py-1.5 pr-2">{L.feedPlayer}</th>
              <th className="py-1.5 pr-2">{L.colGame}</th>
              <th className="py-1.5 pr-2 text-right">{L.colBet}</th>
              <th className="py-1.5 pr-2 text-right">{L.multiplier}</th>
              <th className="py-1.5 text-right">{L.feedProfit}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const profit = r.payout - r.bet;
              return (
                <tr key={r.id} className={`border-t border-night-700 ${fresh.has(r.id) ? "gx-rise" : ""}`}>
                  <td className="py-1.5 pr-2 text-white"><GameText text={r.name} /></td>
                  <td className="py-1.5 pr-2 text-ink-300">{L.games[r.game] ?? r.game}</td>
                  <td className="py-1.5 pr-2 text-right font-mono text-ink-400"><span className="inline-flex items-center gap-1"><LockIcon amount={r.bet} size={13} />{wl(r.bet)}</span></td>
                  <td className="py-1.5 pr-2 text-right font-mono text-ink-400">{multText(r.mult)}</td>
                  <td className={`py-1.5 text-right font-mono font-bold ${profit > 0 ? "text-grass-300" : profit < 0 ? "text-lava-300" : "text-ink-500"}`}>
                    <span className="inline-flex items-center justify-end gap-1">
                      <LockIcon amount={Math.max(1, Math.abs(profit))} size={13} />
                      {profit > 0 ? "+" : profit < 0 ? "-" : ""}{wl(Math.abs(profit))}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lock rain: World / Diamond / Blue Gem Locks fall over a win          */
/* ------------------------------------------------------------------ */

type CoinRainHandle = { rain: (mult: number) => void; burst: (mult: number) => void };

function CoinRain({ handle }: { handle: React.MutableRefObject<CoinRainHandle | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const c = canvas.getContext("2d");
    if (!c) return;
    const load = (src: string) => { const im = new Image(); im.src = src; return im; };
    const sprites = [load("/currency/world-lock.png"), load("/currency/diamond-lock.png"), load("/currency/blue-gem-lock.png")];
    const gems = [load("/items/id/112.png"), load("/currency/gems-purple.png")];
    // `floor`: a gem bounces on the Bedrock row at the bottom of the stage (32 px) instead of falling through
    type P = { x: number; y: number; vx: number; vy: number; r: number; s: number; size: number; img: HTMLImageElement; life: number; floor?: number };
    let parts: P[] = [];
    let raf = 0;
    const frame = () => {
      const w = canvas.width, h = canvas.height;
      c.clearRect(0, 0, w, h);
      c.imageSmoothingEnabled = false;
      parts = parts.filter((p) => p.y < h + 40 && p.life > 0);
      for (const p of parts) {
        p.vy += 0.22;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.s;
        p.life -= 1;
        if (p.floor !== undefined && p.y > p.floor && p.vy > 0) {
          p.y = p.floor;
          p.vy *= -0.45; // @note bounce, losing speed each time like the game's dropped gems
          p.vx *= 0.7;
          p.s *= 0.6;
          if (Math.abs(p.vy) < 1) p.vy = 0;
        }
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.r);
        c.globalAlpha = Math.min(1, p.life / 25);
        if (p.img.complete) c.drawImage(p.img, -p.size / 2, -p.size / 2, p.size, p.size);
        c.restore();
      }
      raf = parts.length ? requestAnimationFrame(frame) : 0;
    };
    handle.current = {
      rain(mult) {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width;
        canvas.height = rect.height;
        const n = Math.max(10, Math.min(90, Math.round((mult / 100) * 5)));
        const tier = mult >= 5000 ? 3 : mult >= 1000 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          parts.push({
            x: Math.random() * rect.width, y: -20 - Math.random() * rect.height * 0.6,
            vx: (Math.random() - 0.5) * 1.6, vy: 1 + Math.random() * 3, r: Math.random() * 6, s: (Math.random() - 0.5) * 0.25,
            size: 20 + Math.random() * 14, img: sprites[Math.floor(Math.random() * tier)], life: 200,
          });
        }
        if (!raf) raf = requestAnimationFrame(frame);
      },
      burst(mult) {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const rect = canvas.getBoundingClientRect();
        if (!parts.length) {
          canvas.width = rect.width;
          canvas.height = rect.height;
        }
        // From the middle of the stage (right of the 300 px controls on wide screens)
        const cx = rect.width / 2 + (window.matchMedia("(min-width: 1024px)").matches ? 156 : 0);
        const cy = rect.height * 0.5;
        const floor = rect.height - 30;
        const n = Math.max(8, Math.min(40, Math.round(6 + Math.log2(Math.max(1, mult / 100)) * 6)));
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
          const v = 4 + Math.random() * 6;
          parts.push({
            x: cx + (Math.random() - 0.5) * 30, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2,
            r: 0, s: (Math.random() - 0.5) * 0.2, size: 18 + Math.random() * 8,
            img: gems[Math.random() < 0.8 ? 0 : 1], life: 150 + Math.random() * 40, floor: floor - Math.random() * 4,
          });
        }
        if (!raf) raf = requestAnimationFrame(frame);
      },
    };
    return () => {
      cancelAnimationFrame(raf);
      handle.current = null;
    };
  }, [handle]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 z-20 h-full w-full" aria-hidden />;
}

/* ------------------------------------------------------------------ */
/* Fireworks: the game's rockets launch from the floor and burst        */
/* ------------------------------------------------------------------ */

type FireworksHandle = { launch: (rockets: number) => void };

function Fireworks({ handle }: { handle: React.MutableRefObject<FireworksHandle | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const c = canvas.getContext("2d");
    if (!c) return;
    const palette = ["#ff5a4f", "#ffd04a", "#62d5ff", "#86d94f", "#c4a8ff", "#ffffff", "#ff8ad8"];
    type Rocket = { x: number; y: number; vy: number; top: number; color: string; wait: number };
    type Spark = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string };
    let rockets: Rocket[] = [];
    let sparks: Spark[] = [];
    let raf = 0;
    const frame = () => {
      const w = canvas.width, h = canvas.height;
      // Trails: the last frame fades instead of being wiped
      c.globalCompositeOperation = "destination-out";
      c.fillStyle = "rgba(0,0,0,0.28)";
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = "lighter";
      rockets = rockets.filter((r) => {
        if (r.wait > 0) { r.wait--; return true; }
        r.y += r.vy;
        r.vy *= 0.985;
        c.fillStyle = "#fff6c4";
        c.fillRect(r.x - 1.5, r.y, 3, 7);
        if (r.y > r.top) return true;
        // Burst: a ring of sparks in one colour, a few white ones for the glitter
        const n = 46 + Math.floor(Math.random() * 20);
        for (let i = 0; i < n; i++) {
          const a = (Math.PI * 2 * i) / n + Math.random() * 0.1;
          const v = 1.8 + Math.random() * 2.6;
          sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 60 + Math.random() * 25, max: 85, color: i % 7 === 0 ? "#ffffff" : r.color });
        }
        return false;
      });
      sparks = sparks.filter((s) => s.life > 0);
      for (const s of sparks) {
        s.vy += 0.05;
        s.vx *= 0.985;
        s.vy *= 0.985;
        s.x += s.vx;
        s.y += s.vy;
        s.life--;
        c.globalAlpha = Math.max(0, s.life / s.max) * (Math.random() < 0.15 ? 0.4 : 1); // @note a little twinkle
        c.fillStyle = s.color;
        c.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
      if (rockets.length || sparks.length) raf = requestAnimationFrame(frame);
      else {
        c.clearRect(0, 0, w, h);
        raf = 0;
      }
    };
    handle.current = {
      launch(n) {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const rect = canvas.getBoundingClientRect();
        if (!raf) {
          canvas.width = rect.width;
          canvas.height = rect.height;
        }
        const left = window.matchMedia("(min-width: 1024px)").matches ? 312 : 0; // @note over the stage, not the controls
        for (let i = 0; i < n; i++) {
          rockets.push({
            x: left + 30 + Math.random() * (rect.width - left - 60), y: rect.height - 30, vy: -(7 + Math.random() * 3),
            top: rect.height * (0.15 + Math.random() * 0.3), color: palette[Math.floor(Math.random() * palette.length)], wait: i * 14,
          });
        }
        if (!raf) raf = requestAnimationFrame(frame);
      },
    };
    return () => {
      cancelAnimationFrame(raf);
      handle.current = null;
    };
  }, [handle]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 z-20 h-full w-full" aria-hidden />;
}
