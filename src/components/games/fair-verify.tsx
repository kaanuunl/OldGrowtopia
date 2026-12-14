"use client";

import { useState } from "react";
import {
  CASE_TABLES, ITEM_CASES, itemPrizeIndex, FAIR_MESSAGE, PLINKO_ROWS, TOWER_LEVEL_IDS, WHEEL_SEGMENTS, casePrizeIndex, coinSide, crashPoint,
  diceNumber, kenoDraw, minesLayout, plinkoSlot, remeOf, remeSpins, rollFromHex, rouletteColor, rouletteSlot,
  towersLayout, wheelSegment, type CaseTable, type TowerLevel, SLOT_MACHINES, SLOT_MACHINE_IDS, baccaratCode, baccaratDeal, hiloDeck, slotMult, slotReels,
} from "@/lib/games-config";
import type { GamesLabels } from "@/i18n/games";

/** HMAC-SHA256 in the browser: the same bytes as the server's createHmac("sha256", serverSeed). */
async function hmacHex(key: string, message: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Recomputes a round from revealed seeds: every game's result for that roll. */
export function FairVerify({ L, previous }: { L: GamesLabels; previous: { serverSeed: string; clientSeed: string } }) {
  const [serverSeed, setServerSeed] = useState(previous.serverSeed);
  const [clientSeed, setClientSeed] = useState(previous.clientSeed);
  const [nonce, setNonce] = useState(0);
  const [mines, setMines] = useState(3);
  const [level, setLevel] = useState<TowerLevel>("MEDIUM");
  const [out, setOut] = useState<string[] | null>(null);

  async function compute() {
    const hex = await hmacHex(serverSeed.trim(), FAIR_MESSAGE(clientSeed.trim(), nonce));
    const roll = rollFromHex(hex);
    const slot = rouletteSlot(roll);
    const seg = wheelSegment(roll);
    const m = (x: number) => `${(x / 100).toFixed(2)}x`;
    const color = (c: string) => (c === "RED" ? L.red : c === "BLACK" ? L.black : L.green);
    const reme = remeSpins(roll);
    const cases = (Object.keys(CASE_TABLES) as CaseTable[]).map((t) => {
      const p = CASE_TABLES[t][casePrizeIndex(roll, CASE_TABLES[t])];
      return `${L.tables[t]} ${L.tiers[p.tier]} ${m(p.mult)}`;
    });
    // Item cases: the same ticket over their own weights
    const itemCases = ITEM_CASES.map((c) => `${L.caseNames[c.id] ?? c.id} ${c.prizes[itemPrizeIndex(roll, c.prizes)].name}`);
    setOut([
      `SHA-256: ${await sha256Hex(serverSeed.trim())}`,
      `${L.roll}: ${roll.toFixed(12)}`,
      `${L.games.ROULETTE}: ${slot} (${color(rouletteColor(slot))})`,
      `${L.games.WHEEL}: #${seg} · ${L.low} ${m(WHEEL_SEGMENTS.LOW[seg])} · ${L.medium} ${m(WHEEL_SEGMENTS.MEDIUM[seg])} · ${L.high} ${m(WHEEL_SEGMENTS.HIGH[seg])}`,
      `${L.games.CASE}: ${cases.join(" · ")}`,
      `${L.itemCases}: ${itemCases.join(" · ")}`,
      `${L.games.DICE}: ${(diceNumber(roll) / 100).toFixed(2)}`,
      `${L.games.CRASH} / ${L.games.LIMBO}: ${m(crashPoint(roll))}`,
      `${L.games.PLINKO}: ${PLINKO_ROWS.map((r) => `${r} ${L.rows} → #${plinkoSlot(roll, r)}`).join(" · ")}`,
      `${L.games.COINFLIP}: ${coinSide(roll) === 0 ? L.sideWL : L.sideDL}`,
      `${L.games.REME}: ${L.you} ${reme.player} (${remeOf(reme.player)}) · ${L.house} ${reme.house} (${remeOf(reme.house)})`,
      `${L.games.KENO}: ${kenoDraw(roll).map((n) => n + 1).join(", ")}`,
      `${L.games.MINES} (${mines}): ${minesLayout(roll, mines).map((t) => t + 1).join(", ")}`,
      `${L.games.TOWERS} (${L.levels[level]}): ${towersLayout(roll, level).map((f, i) => `${i + 1}:${f.map((t) => t + 1).join("+")}`).join(" ")}`,
      `${L.games.SLOTS}: ${SLOT_MACHINE_IDS.map((mc) => `${L.slotMachines[mc]} ${slotReels(roll, mc).map((i) => SLOT_MACHINES[mc].symbols[i].id.toUpperCase()).join("·")} → ${m(slotMult(slotReels(roll, mc), mc))}`).join(" · ")}`,
      (() => { const d = baccaratDeal(baccaratCode(roll)); return `${L.games.BACCARAT}: ${L.bacPlayer} ${d.pt} · ${L.bacBanker} ${d.bt}`; })(),
      `${L.games.HILO}: ${hiloDeck(roll).map((r) => ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"][r]).join(" ")}`,
    ]);
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-ink-200">{L.verifyTitle}</h3>
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_90px]">
        <input className="field font-mono text-xs" placeholder={L.previousSeed} value={serverSeed} onChange={(e) => setServerSeed(e.target.value)} />
        <input className="field font-mono text-xs" placeholder={L.clientSeed} value={clientSeed} onChange={(e) => setClientSeed(e.target.value)} />
        <input className="field font-mono text-xs" type="number" min={0} value={nonce} onChange={(e) => setNonce(Math.max(0, Math.floor(Number(e.target.value)) || 0))} aria-label={L.colRound} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-400">
        <label className="flex items-center gap-1.5">
          {L.minesCount}
          <input className="field w-16 font-mono text-xs" type="number" min={1} max={24} value={mines} onChange={(e) => setMines(Math.max(1, Math.min(24, Math.floor(Number(e.target.value)) || 1)))} />
        </label>
        <label className="flex items-center gap-1.5">
          {L.games.TOWERS}
          <select className="field font-mono text-xs" value={level} onChange={(e) => setLevel(e.target.value as TowerLevel)}>
            {TOWER_LEVEL_IDS.map((k) => <option key={k} value={k}>{L.levels[k]}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={compute} disabled={!serverSeed.trim() || !clientSeed.trim()}>{L.verify}</button>
      </div>
      {out && (
        <ul className="space-y-0.5 break-all rounded-lg border border-night-700 bg-night-900 p-2 font-mono text-[11px] text-ink-300">
          {out.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
    </div>
  );
}
