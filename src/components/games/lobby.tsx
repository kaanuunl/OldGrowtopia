"use client";

import { GAMES, type GameKind } from "@/lib/games-config";
import type { GamesLabels } from "@/i18n/games";
import { Sprite } from "./shared";

/** The game picker: a compact strip of small cards (pixel art over purple hills) above the game, so the game gets the room. */

function Hills() {
  return (
    <svg viewBox="0 0 200 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
      <path d="M0 70 Q20 48 40 62 T80 56 T120 60 T160 50 T200 62 V100 H0Z" fill="#b39be6" />
      <path d="M0 80 Q25 60 50 74 T100 70 T150 76 T200 68 V100 H0Z" fill="#9a7fd8" />
      <path d="M0 90 Q30 78 60 88 T120 86 T170 90 T200 84 V100 H0Z" fill="#8466c7" />
      <circle cx="30" cy="22" r="6" fill="#ffffff" opacity="0.55" />
      <circle cx="38" cy="20" r="8" fill="#ffffff" opacity="0.55" />
      <circle cx="160" cy="16" r="5" fill="#ffffff" opacity="0.45" />
      <circle cx="167" cy="15" r="7" fill="#ffffff" opacity="0.45" />
    </svg>
  );
}

function Mine({ size = 58 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x="29" y="4" width="6" height="12" rx="1" fill="#3a3f52" transform={`rotate(${i * 45} 32 32)`} />
      ))}
      <circle cx="32" cy="32" r="18" fill="#2b2f3f" stroke="#141722" strokeWidth="3" />
      <circle cx="25" cy="25" r="5" fill="#8c93ad" />
      <circle cx="23" cy="23" r="2" fill="#e6e9f5" />
    </svg>
  );
}

function PlinkoArt() {
  const pins: [number, number][] = [];
  for (let r = 0; r < 4; r++) for (let i = 0; i <= r + 1; i++) pins.push([32 + (i - (r + 1) / 2) * 11, 14 + r * 11]);
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden>
      {pins.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.6" fill="#fff" stroke="#5b4b96" strokeWidth="1.2" />)}
      <circle cx="36" cy="30" r="4.5" fill="#ffd04a" stroke="#a8740c" strokeWidth="1.5" />
      {["#e2483d", "#f2b632", "#5cb83a", "#f2b632", "#e2483d"].map((c, i) => <rect key={i} x={6 + i * 10.8} y="54" width="9" height="7" rx="1.5" fill={c} />)}
    </svg>
  );
}

function WheelArt() {
  const colors = ["#5cb83a", "#2a2f3d", "#2f7fb8", "#2a2f3d", "#c9a227", "#2a2f3d", "#b4462e", "#2a2f3d"];
  return (
    <svg width="60" height="60" viewBox="-32 -32 64 64" aria-hidden>
      {colors.map((c, k) => {
        const a0 = ((k * 45 - 90) * Math.PI) / 180;
        const a1 = (((k + 1) * 45 - 90) * Math.PI) / 180;
        return <path key={k} d={`M0 0 L${28 * Math.cos(a0)} ${28 * Math.sin(a0)} A28 28 0 0 1 ${28 * Math.cos(a1)} ${28 * Math.sin(a1)}Z`} fill={c} stroke="#11141c" strokeWidth="1" />;
      })}
      <circle r="29" fill="none" stroke="#ffd04a" strokeWidth="3" />
      <circle r="7" fill="#11141c" stroke="#ffd04a" strokeWidth="2" />
      <path d="M0 -36 L-5 -27 L5 -27Z" fill="#ffd04a" />
    </svg>
  );
}

function KenoArt() {
  return (
    <div className="grid grid-cols-3 gap-1">
      {[2, 3, 4, 10, 11, 12].map((n) => (
        <span key={n} className="flex h-6 w-7 items-center justify-center rounded bg-[#eef4ff] font-display text-sm font-bold text-[#5b4b96] shadow-[0_2px_0_#5b4b96]">{n}</span>
      ))}
    </div>
  );
}

function CardsArt({ ranks, hilo = false }: { ranks: string[]; hilo?: boolean }) {
  return (
    <div className="flex items-end">
      {ranks.map((r, i) => (
        <span
          key={i}
          className="flex h-[52px] w-[38px] items-center justify-center rounded-md border border-[#d9c9a8] bg-gradient-to-b from-[#fffaf0] to-[#f2e3c8] font-display text-xl font-bold shadow-[0_3px_0_#5b4b96]"
          style={{ transform: `rotate(${i ? 10 : -10}deg)`, marginLeft: i ? -8 : 0, color: i === 0 ? "#c9372d" : "#1d140c" }}
        >
          {r}
        </span>
      ))}
      {hilo && <span className="ml-1 flex flex-col font-bold leading-none text-[#5cb83a]"><span>▲</span><span className="text-[#e2483d]">▼</span></span>}
    </div>
  );
}

function Art({ game }: { game: GameKind }) {
  switch (game) {
    case "CRASH": return <Sprite src="/items/jetpack.png" size={56} className="-rotate-12" />;
    case "ROULETTE": return <Sprite src="/items/roulette-wheel.png" size={60} />;
    case "REME": return <span className="gx-bigtext text-[2rem] leading-none">REME</span>;
    case "LIMBO": return <span className="gx-bigtext text-[2rem] leading-none">999×</span>;
    case "COINFLIP": return <Sprite src="/items/coin-7th-anniversary-block.png" size={58} />;
    case "TOWERS": return <Sprite src="/items/dwarven-column.png" size={58} />;
    case "MINES": return <Mine />;
    case "CASE": return <Sprite src="/items/treasure-chest.png" size={58} />;
    case "DICE": return <Sprite src="/items/dice-block.png" size={52} />;
    case "KENO": return <KenoArt />;
    case "PLINKO": return <PlinkoArt />;
    case "WHEEL": return <WheelArt />;
    case "SLOTS": return <Sprite src="/items/slot-machine.png" size={58} />;
    case "BACCARAT": return <CardsArt ranks={["9", "K"]} />;
    case "HILO": return <CardsArt ranks={["A", "?"]} hilo />;
  }
}

export function Lobby({ L, value, onPick, disabled }: { L: GamesLabels; value: GameKind; onPick: (g: GameKind) => void; disabled: boolean }) {
  return (
    <nav aria-label={L.title} className="flex gap-2 overflow-x-auto px-0.5 pb-1 pt-0.5 [scrollbar-width:thin]">
      {GAMES.map((g) => (
        <div key={g} className="w-[84px] shrink-0">
          <button type="button" className="gx-card gx-card-sm w-full" aria-pressed={value === g} disabled={disabled && value !== g} onClick={() => onPick(g)}>
            <Hills />
            <span className="gx-card-art"><span className="inline-flex origin-center scale-[0.5]">{<Art game={g} />}</span></span>
          </button>
          <div className="gx-card-name gx-card-name-sm" lang="en">{L.games[g]}</div>
        </div>
      ))}
    </nav>
  );
}

export { Mine };
