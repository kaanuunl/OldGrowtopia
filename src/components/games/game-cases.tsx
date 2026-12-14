"use client";

import { useEffect, useRef, useState } from "react";
import {
  CASES, CASE_TABLES, ITEM_CASES, MAX_CASES_AT_ONCE, payoutOf, type CaseId, type CaseTier,
} from "@/lib/games-config";
import { wl } from "@/lib/format";
import { dur, ease, sfx, tween } from "./fx";
import { GameLayout, LockIcon, Segmented, Sprite, multText, type GameCtx } from "./shared";

/**
 * Unboxing: World Lock cases (the prize is locks) and item cases (the prize is a game item that
 * goes straight into the backpack). Pick a case, open 1-4 at once; each reel stops on its prize.
 */

const REEL = 60;
const WIN_AT = 50;

const TIER_BG: Record<CaseTier, string> = {
  COMMON: "from-[#5a4a3a] to-[#33281d] border-[#8a7258]",
  UNCOMMON: "from-[#3f8c2a] to-[#24561a] border-[#86d94f]",
  RARE: "from-[#2a78b8] to-[#174a78] border-[#62d5ff]",
  EPIC: "from-[#7a4fc9] to-[#47297d] border-[#c4a8ff]",
  LEGENDARY: "from-[#d99a1c] to-[#8a5a08] border-[#ffd04a]",
  MYTHIC: "from-[#d8392f] to-[#7a1610] border-[#ff8a7a]",
};
const TIER_GLOW: Record<CaseTier, string> = {
  COMMON: "#c9ad86", UNCOMMON: "#86d94f", RARE: "#62d5ff", EPIC: "#c4a8ff", LEGENDARY: "#ffd04a", MYTHIC: "#ff6a5a",
};
const TIER_TEXT: Record<CaseTier, string> = {
  COMMON: "text-[#e2cfae]", UNCOMMON: "text-grass-300", RARE: "text-gem-400", EPIC: "text-mythic-400", LEGENDARY: "text-gold-300", MYTHIC: "text-lava-300",
};

/** One prize as the reels and lists show it, for either kind of case. */
type Card = { tier: CaseTier; weight: number; sprite: string | null; amount: number; label: string; count: number };

type Box = { id: CaseId; price: number; art: string; kind: "wl" | "item"; cards: Card[]; glow: string; tag: string; tagTone: string };

function boxesOf(L: GameCtx["L"]): Box[] {
  const lockCases: Box[] = CASES.map((c) => ({
    id: c.id, price: c.price, art: c.art, kind: "wl",
    cards: CASE_TABLES[c.table].map((p) => {
      const amount = payoutOf(c.price, p.mult);
      return { tier: p.tier, weight: p.weight, sprite: null, amount, label: amount > 0 ? wl(amount) : "0", count: 0 };
    }),
    glow: c.table === "RISKY" ? "#ff6a5a" : c.table === "SAFE" ? "#86d94f" : "#ffd04a",
    tag: L.tables[c.table], tagTone: c.table === "RISKY" ? "text-lava-300" : c.table === "SAFE" ? "text-grass-300" : "text-[#c9ad86]",
  }));
  const itemCases: Box[] = ITEM_CASES.map((c) => {
    const top = c.prizes[c.prizes.length - 1];
    return {
      id: c.id, price: c.price, art: c.art, kind: "item",
      cards: c.prizes.map((p) => ({ tier: p.tier, weight: p.weight, sprite: `/items/id/${p.itemId}.png`, amount: 0, label: p.name, count: p.count })),
      glow: TIER_GLOW[top.tier],
      tag: `${(top.weight / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}% ${top.name}`, tagTone: TIER_TEXT[top.tier],
    };
  });
  return [...lockCases, ...itemCases];
}

function fillerIndex(cards: Card[]) {
  let t = Math.random() * 10_000;
  for (let i = 0; i < cards.length; i++) {
    t -= cards[i].weight;
    if (t < 0) return i;
  }
  return 0;
}

const pct = (w: number) => `${(w / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}%`;
const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

/** The case's own picture in a glowing crate. */
function CaseArt({ box, size, shake = false }: { box: Box; size: number; shake?: boolean }) {
  return (
    <span
      className={`gx-case-art relative grid shrink-0 place-items-center rounded-xl ${shake ? "gx-shake" : ""}`}
      style={{ width: size * 1.45, height: size * 1.45, ["--case-glow" as string]: box.glow }}
    >
      <Sprite src={box.art} size={size} className="relative z-[1] drop-shadow-[0_3px_0_#0008]" />
    </span>
  );
}

export function Cases({ ctx }: { ctx: GameCtx }) {
  const { L } = ctx;
  const boxes = boxesOf(L);
  const [kind, setKind] = useState<"wl" | "item">("wl");
  const [caseId, setCaseId] = useState<CaseId>("farmer");
  const [count, setCount] = useState(1);
  const box = boxes.find((b) => b.id === caseId) ?? boxes[0];
  const cards = box.cards;
  const [reels, setReels] = useState<number[][]>(() => [Array.from({ length: REEL }, (_, i) => (i * 3) % cards.length)]);
  const [won, setWon] = useState<number[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const strips = useRef<(HTMLDivElement | null)[]>([]);
  /** True until a round has played on these reels (then they stay on the prize). */
  const idle = useRef(true);
  const card = count > 2 ? 96 : 120;

  const offsetFor = (i: number) => -(i * card + card / 2 - (viewport.current?.clientWidth ?? 600) / 2);
  const placeAll = (i: number) => strips.current.forEach((el) => { if (el) el.style.transform = `translate3d(${offsetFor(i)}px,0,0)`; });

  useEffect(() => {
    setReels(Array.from({ length: count }, (_, r) => Array.from({ length: REEL }, (_, i) => (i * 3 + r) % cards.length)));
    setWon(null);
    setTotal(null);
    idle.current = true;
  }, [count, caseId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (idle.current) placeAll(4);
  }); // idle reels sit at the start

  async function show(results: { index: number; payout: number }[]) {
    idle.current = false;
    setWon(null);
    setTotal(null);
    const next = results.map((r) => {
      const reel = Array.from({ length: REEL }, () => fillerIndex(cards));
      // A near miss now and then: a rare card right next to the stop.
      if (Math.random() < 0.35) reel[WIN_AT + (Math.random() < 0.5 ? 1 : -1)] = cards.length - 1 - Math.floor(Math.random() * Math.min(2, cards.length - 1));
      reel[WIN_AT] = r.index;
      return reel;
    });
    setReels(next);
    await frames();
    sfx.whoosh();
    const x0 = offsetFor(4);
    await Promise.all(next.map((_, r) => {
      const jitter = (Math.random() - 0.5) * 0.7;
      const x1 = offsetFor(WIN_AT + jitter);
      let lastIdx = 4;
      const el = strips.current[r];
      return tween(dur(5600 + r * 450), (p) => {
        const x = x0 + (x1 - x0) * p;
        if (el) el.style.transform = `translate3d(${x}px,0,0)`;
        if (r === 0) {
          const idx = Math.floor(-(x - (viewport.current?.clientWidth ?? 600) / 2) / card);
          if (idx !== lastIdx) {
            lastIdx = idx;
            sfx.tick(1 - p * 0.3);
          }
        }
      }, ease.reel).then(() => tween(dur(220), (p) => {
        const x2 = offsetFor(WIN_AT);
        if (el) el.style.transform = `translate3d(${x1 + (x2 - x1) * p}px,0,0)`;
      }, ease.inOutCubic));
    }));
    setWon(results.map((r) => r.index));
    setTotal(results.reduce((a, r) => a + r.payout, 0));
  }

  const price = box.price;
  const rtp = box.kind === "wl" ? cards.reduce((a, c) => a + c.weight * c.amount, 0) / 10_000 / price : 0;
  const shown = boxes.filter((b) => b.kind === kind).sort((a, b) => a.price - b.price);
  /** The rarest card won (its colour colours the result line) */
  const bestWon = won ? won.map((i) => cards[i]).sort((a, b) => a.weight - b.weight)[0] : null;

  return (
    <GameLayout
      action={
        <>
          <button
            type="button"
            className="gx-go"
            data-tone="gold"
            disabled={ctx.busy || ctx.balance < price * count}
            onClick={() => ctx.play({ game: "CASE", caseId, count }, (rounds) => show(rounds.map((r) => ({ index: r.outcome.result, payout: r.outcome.payout }))))}
          >
            {ctx.busy ? L.opening : <><Sprite src={box.art} size={20} className="inline-block align-[-4px]" /> {L.open} · {wl(price * count)}</>}
          </button>
        </>
      }
      controls={
        <>
          <Segmented
            value={kind}
            disabled={ctx.busy}
            onChange={(k) => { setKind(k); const first = boxes.filter((b) => b.kind === k).sort((a, b) => a.price - b.price)[0]; if (first) setCaseId(first.id); sfx.click(); }}
            options={[["wl", L.lockCases], ["item", L.itemCases]]}
          />
          {/* The cases of this kind, cheapest first; the list scrolls in the narrow column */}
          <div className="grid max-h-[360px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 [scrollbar-width:thin]">
            {shown.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={ctx.busy}
                aria-pressed={caseId === c.id}
                onClick={() => { setCaseId(c.id); sfx.click(); }}
                className={`gx-case-tile flex flex-col items-center gap-1 rounded-xl border-2 p-1.5 pb-2 text-center transition ${caseId === c.id ? "border-gold-400 bg-gold-400/10" : "border-[#6b4a2d] bg-[#1d140c] hover:border-[#8a6a48]"}`}
              >
                <CaseArt box={c} size={34} />
                <span className="line-clamp-2 min-h-[28px] text-[11px] font-bold leading-[14px] text-[#fff6e6]">{L.caseNames[c.id] ?? c.id}</span>
                <span className="flex items-center gap-1 font-mono text-[11px] text-gold-300"><LockIcon amount={c.price} size={12} />{wl(c.price)}</span>
                <span className={`line-clamp-1 text-[9px] font-bold ${c.tagTone}`}>{c.tag}</span>
              </button>
            ))}
          </div>
          <div>
            <span className="gx-label">{L.count}</span>
            <Segmented value={count} disabled={ctx.busy} onChange={setCount} options={Array.from({ length: MAX_CASES_AT_ONCE }, (_, i) => [i + 1, `${i + 1}×`] as [number, string])} />
          </div>
          <details className="rounded-lg bg-[#1d140c] p-2.5 text-xs" open={box.kind === "item"}>
            <summary className="cursor-pointer font-semibold text-[#e2cfae]">{L.prizes}{box.kind === "wl" ? ` · RTP ${(rtp * 100).toFixed(2)}%` : ""}</summary>
            <ul className="mt-2 space-y-1">
              {cards.map((c, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  {c.sprite ? (
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Sprite src={c.sprite} size={20} />
                      <span className={`truncate font-bold ${TIER_TEXT[c.tier]}`}>{c.label}{c.count > 1 ? ` ×${c.count}` : ""}</span>
                    </span>
                  ) : (
                    <>
                      <span className={`font-bold ${TIER_TEXT[c.tier]}`}>{L.tiers[c.tier]}</span>
                      <span className="font-mono text-[#e2cfae]">{c.label}</span>
                    </>
                  )}
                  <span className="shrink-0 font-mono text-[#c9ad86]">{pct(c.weight)}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      }
      stage={
        <div className="gx-stage space-y-2 p-2.5 sm:p-3">
          <div className="flex items-center justify-center gap-3 pt-1">
            <CaseArt box={box} size={44} shake={ctx.busy} />
            <div>
              <div className="font-display text-lg font-bold text-[#fff6e6]">{L.caseNames[box.id] ?? box.id}</div>
              <div className="flex items-center gap-1 font-mono text-xs text-gold-300"><LockIcon amount={price} size={13} />{wl(price)} · <span className={box.tagTone}>{box.kind === "item" ? L.itemCaseHint : box.tag}</span></div>
            </div>
          </div>
          <div ref={viewport} className="relative space-y-2">
            <div className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-[3px] -translate-x-1/2 rounded bg-gold-400 shadow-[0_0_14px_#ffd04acc]" />
            <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-[#1f150d] to-transparent" />
            <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-[#1f150d] to-transparent" />
            {reels.map((reel, r) => (
              <div key={r} className="overflow-hidden rounded-xl bg-[#1d140c] py-2">
                <div ref={(el) => { strips.current[r] = el; }} className="flex will-change-transform">
                  {reel.map((ci, i) => {
                    const c = cards[ci] ?? cards[0];
                    const isWin = won && won[r] === ci && i === WIN_AT;
                    const small = count > 2;
                    return (
                      <div key={i} className="shrink-0 px-1" style={{ width: card }}>
                        <div
                          className={`relative flex flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg border-b-4 bg-gradient-to-b px-1 ${TIER_BG[c.tier]} ${small ? "h-[76px]" : "h-[96px]"} ${isWin ? "z-10 scale-110 gx-glow" : won ? "opacity-35" : ""} transition duration-300`}
                        >
                          <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,#ffffff2e,transparent_62%)]" />
                          {c.sprite ? (
                            <>
                              <Sprite src={c.sprite} size={small ? 30 : 40} className="relative drop-shadow-[0_2px_0_#0009]" />
                              <span className="relative w-full truncate text-center text-[10px] font-bold text-white drop-shadow">{c.label}{c.count > 1 ? ` ×${c.count}` : ""}</span>
                            </>
                          ) : (
                            <>
                              <LockIcon amount={Math.max(1, c.amount)} size={small ? 22 : 30} className={`relative ${c.amount === 0 ? "opacity-30 grayscale" : ""}`} />
                              <span className="relative font-mono text-[11px] font-bold text-white drop-shadow">{c.label}</span>
                            </>
                          )}
                          <span className="relative text-[9px] font-bold uppercase tracking-wide text-white/75">{L.tiers[c.tier]}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {box.kind === "item" && (
            /* What is inside, with the odds */
            <div className="flex flex-wrap justify-center gap-1.5">
              {cards.map((c, i) => (
                <span key={i} className={`flex items-center gap-1 rounded-lg border bg-gradient-to-b px-1.5 py-1 ${TIER_BG[c.tier]}`} title={c.label}>
                  <Sprite src={c.sprite!} size={22} />
                  <span className="font-mono text-[10px] font-bold text-white">{pct(c.weight)}</span>
                </span>
              ))}
            </div>
          )}
          <div className="flex min-h-8 items-center justify-center">
            {won && box.kind === "item" && bestWon ? (
              <span className="gx-pop flex items-center gap-2 rounded-lg bg-[#4a3320] px-3 py-1 font-display text-sm font-bold text-[#fff6e6]">
                {won.map((i, k) => <Sprite key={k} src={cards[i].sprite!} size={24} />)}
                <span className={TIER_TEXT[bestWon.tier]}>{won.map((i) => `${cards[i].label}${cards[i].count > 1 ? ` ×${cards[i].count}` : ""}`).join(", ")}</span>
                <span className="text-[#e2cfae]">· {L.itemSent}</span>
              </span>
            ) : total !== null ? (
              <span className={`gx-pop rounded-lg px-3 py-1 font-display text-base font-bold ${total >= price * count ? "bg-grass-500/20 text-grass-300" : "bg-[#4a3320] text-[#e2cfae]"}`}>
                {total > 0 ? `+${wl(total)} (${multText(Math.round((total * 100) / (price * count)))})` : L.lost}
              </span>
            ) : null}
          </div>
        </div>
      }
    />
  );
}
