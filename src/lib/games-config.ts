/**
 * CHANCE GAMES - the tables, shared by the server and the page.
 *
 * Played with the website World Lock balance only (WL/DL/BGL are multiples of
 * WL). OldToken can be bought with euros and paid out in euros, so it is never
 * a stake and never a prize here; winnings stay World Locks.
 *
 * Every round turns ONE provably fair roll (a number in [0, 1), src/lib/games-fair.ts)
 * into a result with the pure functions below, so anyone can recompute a round
 * from the revealed seeds. Mines and Towers also take their whole board from
 * that one roll when the round starts. Payouts are integers: floor(bet * multiplier),
 * never more than MAX_WIN.
 *
 * Return to player (RTP), recomputed by scripts/test-games.ts:
 *   roulette 93.33 % (red/black 2x, green 14x on 15 slots)
 *   wheel    95 %    (every risk level)
 *   cases    ~95.5 % (per case; three prize tables)
 *   dice, crash, limbo, coinflip, mines, towers 96 %
 *   reme     97.3 % (Growtopia rules: higher reme 2x, reme 3x, ties go to the house)
 *   plinko   95.6-96.4 %, keno 95.7-96.5 % (per setting)
 */

export const GAMES = [
  "CRASH", "ROULETTE", "REME", "LIMBO", "COINFLIP", "TOWERS", "MINES", "CASE", "DICE", "KENO", "PLINKO", "WHEEL",
  "SLOTS", "BACCARAT", "HILO",
] as const;
export type GameKind = (typeof GAMES)[number];

/** Games played in steps (start, pick, pick..., cash out). */
export const STEP_GAMES = ["MINES", "TOWERS", "HILO"] as const;
export type StepGame = (typeof STEP_GAMES)[number];
export const isStepGame = (g: string): g is StepGame => (STEP_GAMES as readonly string[]).includes(g);

/** Stakes, in World Locks. */
export const MIN_BET = 1;
export const MAX_BET = 1_000_000; // 100 BGL (owner, 2026-11-22: was 1 BGL); a round still never pays more than MAX_WIN
/** No round ever pays more than this (100 BGL). Games with big multipliers lower the max bet instead. */
export const MAX_WIN = 1_000_000;

/** The return to player of the games added in the second round (dice, crash, coinflip, mines, towers), x100. */
export const RTP100 = 96;

/* ------------------------------------------------------------------ */
/* Roulette: 15 slots, 0 is green, 1-7 red, 8-14 black.                */
/* ------------------------------------------------------------------ */

export const ROULETTE_COLORS = ["RED", "BLACK", "GREEN"] as const;
export type RouletteColor = (typeof ROULETTE_COLORS)[number];

/** The order of the slots on the strip (green in the middle of alternating colours). */
export const ROULETTE_STRIP = [1, 14, 2, 13, 3, 12, 4, 0, 11, 5, 10, 6, 9, 7, 8] as const;

export function rouletteColor(slot: number): RouletteColor {
  return slot === 0 ? "GREEN" : slot <= 7 ? "RED" : "BLACK";
}

/** Payout multiplier x100 for a colour. */
export const ROULETTE_MULT: Record<RouletteColor, number> = { RED: 200, BLACK: 200, GREEN: 1400 };

export function rouletteSlot(roll: number): number {
  return Math.min(14, Math.floor(roll * 15));
}

/* ------------------------------------------------------------------ */
/* Wheel: 20 segments, three risk levels.                              */
/* ------------------------------------------------------------------ */

export const WHEEL_RISKS = ["LOW", "MEDIUM", "HIGH"] as const;
export type WheelRisk = (typeof WHEEL_RISKS)[number];

/** Segment multipliers x100, in the order they sit on the wheel (clockwise from the top). */
export const WHEEL_SEGMENTS: Record<WheelRisk, number[]> = {
  // 6 x 0, 10 x 1.2, 3 x 1.5, 1 x 2.5 -> 95 %
  LOW: [120, 0, 150, 120, 0, 120, 250, 120, 0, 120, 150, 120, 0, 120, 0, 120, 150, 120, 0, 120],
  // 12 x 0, 3 x 1.5, 3 x 2, 1 x 3, 1 x 5.5 -> 95 %
  MEDIUM: [150, 0, 200, 0, 0, 550, 0, 150, 0, 200, 0, 0, 300, 0, 150, 0, 200, 0, 0, 0],
  // 19 x 0, 1 x 19 -> 95 %
  HIGH: [1900, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

export function wheelSegment(roll: number): number {
  return Math.min(19, Math.floor(roll * 20));
}

/* ------------------------------------------------------------------ */
/* Cases: a fixed price, a prize table (multipliers of the price).     */
/* ------------------------------------------------------------------ */

export type CaseTier = "COMMON" | "UNCOMMON" | "RARE" | "EPIC" | "LEGENDARY" | "MYTHIC";

export type CasePrize = {
  /** Multiplier of the case price x100 */
  mult: number;
  /** Out of 10,000 */
  weight: number;
  tier: CaseTier;
};

/** The first table (every case of the first release). Weights add up to 10,000; expected value 0.9535 x the price. */
export const CASE_PRIZES: CasePrize[] = [
  { mult: 10, weight: 4000, tier: "COMMON" },
  { mult: 30, weight: 2600, tier: "COMMON" },
  { mult: 70, weight: 1700, tier: "UNCOMMON" },
  { mult: 150, weight: 1000, tier: "UNCOMMON" },
  { mult: 300, weight: 450, tier: "RARE" },
  { mult: 800, weight: 180, tier: "EPIC" },
  { mult: 2500, weight: 55, tier: "LEGENDARY" },
  { mult: 10000, weight: 15, tier: "MYTHIC" },
];

/** Low swing: something back almost every time, small top prize. Expected value 0.956 x the price. */
export const CASE_PRIZES_SAFE: CasePrize[] = [
  { mult: 30, weight: 2600, tier: "COMMON" },
  { mult: 50, weight: 2400, tier: "COMMON" },
  { mult: 70, weight: 1900, tier: "UNCOMMON" },
  { mult: 90, weight: 1500, tier: "UNCOMMON" },
  { mult: 160, weight: 900, tier: "RARE" },
  { mult: 300, weight: 500, tier: "EPIC" },
  { mult: 800, weight: 170, tier: "LEGENDARY" },
  { mult: 2000, weight: 30, tier: "MYTHIC" },
];

/** High swing: often nothing, a 200x top prize. Expected value 0.956 x the price. */
export const CASE_PRIZES_RISKY: CasePrize[] = [
  { mult: 0, weight: 5500, tier: "COMMON" },
  { mult: 30, weight: 1700, tier: "COMMON" },
  { mult: 100, weight: 1300, tier: "UNCOMMON" },
  { mult: 200, weight: 900, tier: "RARE" },
  { mult: 300, weight: 400, tier: "RARE" },
  { mult: 1000, weight: 150, tier: "EPIC" },
  { mult: 5000, weight: 45, tier: "LEGENDARY" },
  { mult: 20000, weight: 5, tier: "MYTHIC" },
];

export type CaseTable = "CLASSIC" | "SAFE" | "RISKY";
export const CASE_TABLES: Record<CaseTable, CasePrize[]> = { CLASSIC: CASE_PRIZES, SAFE: CASE_PRIZES_SAFE, RISKY: CASE_PRIZES_RISKY };

/** Prices are chosen so every prize is a whole number of World Locks. `art` is a sprite under public/. */
export const CASES = [
  { id: "seed", price: 10, table: "SAFE", art: "/items/sugar-cane.png" },
  { id: "dirt", price: 20, table: "CLASSIC", art: "/items/dirt.png" },
  { id: "farmer", price: 100, table: "CLASSIC", art: "/items/treasure-chest.png" },
  { id: "golden", price: 500, table: "RISKY", art: "/items/giant-pot-o-gold.png" },
  { id: "diamond", price: 1_000, table: "CLASSIC", art: "/items/crystal-block.png" },
  { id: "emerald", price: 2_500, table: "SAFE", art: "/items/emerald-lock.png" },
  { id: "phoenix", price: 5_000, table: "RISKY", art: "/items/phoenix-wings.png" },
  { id: "legend", price: 10_000, table: "CLASSIC", art: "/currency/blue-gem-lock.png" },
  // Added 2026-11-22 (owner: more cases); prices stay multiples of 10 so every prize is whole World Locks
  { id: "pineapple", price: 50, table: "SAFE", art: "/items/pineapple.png" },
  { id: "summer", price: 150, table: "SAFE", art: "/items/floatie-crown.png" },
  { id: "lava", price: 250, table: "RISKY", art: "/items/lava.png" },
  { id: "spooky", price: 300, table: "CLASSIC", art: "/items/jack-o-lantern.png" },
  { id: "winter", price: 750, table: "SAFE", art: "/items/ice-sculptures.png" },
  { id: "dragon", price: 2_000, table: "RISKY", art: "/items/chaos-dragon.png" },
  { id: "royal", price: 25_000, table: "CLASSIC", art: "/items/crown-of-the-cosmos.png" },
  { id: "cosmic", price: 50_000, table: "RISKY", art: "/items/zodiac-wings.png" },
] as const satisfies readonly { id: string; price: number; table: CaseTable; art: string }[];
export type WlCaseId = (typeof CASES)[number]["id"];

/**
 * ITEM CASES (owner, 2026-11-22: "99% Dirt, 1% Rayman's Fist, and the item goes straight to the
 * backpack"). Paid in World Locks like the others; the prize is a game item, written to the
 * delivery outbox in the same transaction as the round (src/lib/games-play.ts) and put into the
 * backpack by the game within a second while the player is in a world (a full backpack waits).
 * The same roll and weights out of 10,000 as the World Lock cases, so the fairness check is the same.
 *
 * RULE (owner, 2026-11-22): no legendary item (Legendary Quest gear, "... of Legend") and no
 * untradeable item (items.dat category 0x80) may ever be a prize - check the flags before adding
 * one. A case whose prizes change gets a NEW id: old rounds must still verify against their table.
 */
export type ItemPrize = { itemId: number; name: string; count: number; weight: number; tier: CaseTier };
export const ITEM_CASES = [
  { id: "rayman", price: 5, art: "/items/id/5480.png", prizes: [
    { itemId: 2, name: "Dirt", count: 1, weight: 9_900, tier: "COMMON" },
    { itemId: 5480, name: "Rayman's Fist", count: 1, weight: 100, tier: "MYTHIC" },
  ] },
  { id: "raymanset", price: 25, art: "/items/id/5484.png", prizes: [
    { itemId: 2, name: "Dirt", count: 5, weight: 9_000, tier: "COMMON" },
    { itemId: 5486, name: "Rayman's Shoes", count: 1, weight: 400, tier: "RARE" },
    { itemId: 5488, name: "Rayman's Nose", count: 1, weight: 300, tier: "RARE" },
    { itemId: 5484, name: "Rayman's Hoodie", count: 1, weight: 150, tier: "EPIC" },
    { itemId: 5482, name: "Rayman's Hair", count: 1, weight: 100, tier: "LEGENDARY" },
    { itemId: 5480, name: "Rayman's Fist", count: 1, weight: 50, tier: "MYTHIC" },
  ] },
  { id: "dragons", price: 30, art: "/items/id/900.png", prizes: [
    { itemId: 10, name: "Rock", count: 1, weight: 9_600, tier: "COMMON" },
    { itemId: 1378, name: "Ice Dragon Hand", count: 1, weight: 250, tier: "EPIC" },
    { itemId: 900, name: "Dragon Hand", count: 1, weight: 120, tier: "LEGENDARY" },
    { itemId: 7762, name: "Chaos Dragon", count: 1, weight: 30, tier: "MYTHIC" },
  ] },
  { id: "wings", price: 50, art: "/items/id/1460.png", prizes: [
    { itemId: 14, name: "Cave Background", count: 10, weight: 9_200, tier: "COMMON" },
    { itemId: 1672, name: "Rainbow Wings", count: 1, weight: 500, tier: "RARE" },
    { itemId: 1674, name: "Phoenix Wings", count: 1, weight: 150, tier: "EPIC" },
    { itemId: 1938, name: "Diamond Wings", count: 1, weight: 100, tier: "LEGENDARY" },
    { itemId: 1460, name: "Golden Angel Wings", count: 1, weight: 50, tier: "MYTHIC" },
  ] },
  { id: "pickaxes", price: 75, art: "/items/id/4956.png", prizes: [
    { itemId: 16, name: "Grass", count: 10, weight: 9_400, tier: "COMMON" },
    { itemId: 528, name: "Lucky Clover", count: 1, weight: 400, tier: "UNCOMMON" },
    { itemId: 4956, name: "Emerald Pickaxe", count: 1, weight: 120, tier: "LEGENDARY" },
    { itemId: 1836, name: "Diamond Flashaxe", count: 1, weight: 80, tier: "MYTHIC" },
  ] },
  { id: "pets", price: 100, art: "/items/id/7762.png", prizes: [
    { itemId: 2734, name: "Pineapple", count: 1, weight: 9_000, tier: "COMMON" },
    { itemId: 528, name: "Lucky Clover", count: 2, weight: 700, tier: "UNCOMMON" },
    { itemId: 1512, name: "Pet Leprechaun", count: 1, weight: 250, tier: "LEGENDARY" },
    { itemId: 7762, name: "Chaos Dragon", count: 1, weight: 50, tier: "MYTHIC" },
  ] },
] as const satisfies readonly { id: string; price: number; art: string; prizes: readonly ItemPrize[] }[];
export type ItemCaseId = (typeof ITEM_CASES)[number]["id"];
export type CaseId = WlCaseId | ItemCaseId;

export function findItemCase(id: string) {
  return ITEM_CASES.find((c) => c.id === id) ?? null;
}
export const isCaseId = (id: unknown): id is CaseId => CASES.some((c) => c.id === id) || ITEM_CASES.some((c) => c.id === id);
/** Either kind of case: its price. */
export const casePriceOf = (id: string) => (findCase(id) ?? findItemCase(id))?.price ?? 0;

/** The item prize index for a roll (the same ticket as casePrizeIndex). */
export function itemPrizeIndex(roll: number, prizes: readonly ItemPrize[]): number {
  const ticket = Math.min(9_999, Math.floor(roll * 10_000));
  let acc = 0;
  for (let i = 0; i < prizes.length; i++) {
    acc += prizes[i].weight;
    if (ticket < acc) return i;
  }
  return prizes.length - 1;
}

/** Up to this many cases open at once (one round each). */
export const MAX_CASES_AT_ONCE = 4;

export function findCase(id: string) {
  return CASES.find((c) => c.id === id) ?? null;
}

export function casePrizesOf(id: string): CasePrize[] {
  const box = findCase(id);
  return CASE_TABLES[box?.table ?? "CLASSIC"];
}

/** The prize index for a roll (cumulative weights). */
export function casePrizeIndex(roll: number, prizes: CasePrize[] = CASE_PRIZES): number {
  const ticket = Math.min(9_999, Math.floor(roll * 10_000));
  let acc = 0;
  for (let i = 0; i < prizes.length; i++) {
    acc += prizes[i].weight;
    if (ticket < acc) return i;
  }
  return prizes.length - 1;
}

/* ------------------------------------------------------------------ */
/* Dice: a number 0.00-99.99, roll under or over a target.             */
/* ------------------------------------------------------------------ */

/** Win chance limits, in 1/10,000 (1 % - 95 %). */
export const DICE_MIN_WINS = 100;
export const DICE_MAX_WINS = 9_500;

export function diceNumber(roll: number): number {
  return Math.min(9_999, Math.floor(roll * 10_000));
}

/** Winning numbers out of 10,000: under -> n < target, over -> n > target. */
export function diceWins(target: number, over: boolean): number {
  return over ? 9_999 - target : target;
}

export function diceMult(target: number, over: boolean): number {
  return Math.floor((RTP100 * 10_000) / diceWins(target, over));
}

export function diceValid(target: number, over: boolean): boolean {
  if (!Number.isInteger(target) || target < 0 || target > 9_999) return false;
  const w = diceWins(target, over);
  return w >= DICE_MIN_WINS && w <= DICE_MAX_WINS;
}

/* ------------------------------------------------------------------ */
/* Crash / Limbo: a multiplier with P(>= m) = 0.96 / m; win at a target. */
/* ------------------------------------------------------------------ */

export const CRASH_MIN_TARGET = 101; // 1.01x
export const CRASH_MAX_TARGET = 100_000; // 1,000x
/** The stored crash point is capped (a database integer). */
const CRASH_CAP = 100_000_000;

/** The crash point x100: P(point >= m) = 0.96 / m. Below 1x it busts at 1.00x (4 %). */
export function crashPoint(roll: number): number {
  const p = Math.floor(RTP100 / (1 - roll));
  return Math.max(100, Math.min(CRASH_CAP, p));
}

/*
  LIVE CRASH (auto cash out switched off): the rocket flies in real time and the player cashes out
  by hand. The multiplier follows one fixed curve, m(t) = e^(rate * t), x100 and floored: 2x at
  ~4.6 s, 10x at ~15 s, 100x at ~31 s, 1,000x (the cap, cashed out by itself) at ~46 s. The server's
  clock decides (src/lib/games-play.ts startCrash / cashOutCrash); the page draws the same curve.
*/
export const CRASH_RATE = 0.15;
/** How far behind the server's clock a cash-out click may be counted (network delay). */
export const CRASH_GRACE_MS = 2500;
export function crashMultAt(ms: number): number {
  return Math.max(100, Math.floor(100 * Math.exp((CRASH_RATE * Math.max(0, ms)) / 1000)));
}
/** A live round cashes out by itself here: 1,000x, or lower where the win would pass MAX_WIN (a 1 BGL bet: 100x). */
export function crashCapOf(bet: number): number {
  return Math.max(CRASH_MIN_TARGET, Math.min(CRASH_MAX_TARGET, Math.floor((MAX_WIN * 100) / Math.max(1, bet))));
}
export function crashTimeOf(mult100: number): number {
  return (Math.log(Math.max(100, mult100) / 100) / CRASH_RATE) * 1000;
}

/* ------------------------------------------------------------------ */
/* Plinko: a ball through 8/12/16 rows of pins.                        */
/* ------------------------------------------------------------------ */

export const PLINKO_ROWS = [8, 12, 16] as const;
export type PlinkoRows = (typeof PLINKO_ROWS)[number];
export const PLINKO_RISKS = ["LOW", "MEDIUM", "HIGH"] as const;
export type PlinkoRisk = (typeof PLINKO_RISKS)[number];

const mirror = (half: number[]) => [...half, ...half.slice(0, -1).reverse()];

/** Multipliers x100 of the slots, left to right (symmetric). */
export const PLINKO_TABLE: Record<PlinkoRows, Record<PlinkoRisk, number[]>> = {
  8: {
    LOW: mirror([530, 200, 100, 100, 50]),
    MEDIUM: mirror([1200, 300, 120, 70, 40]),
    HIGH: mirror([2800, 400, 140, 30, 20]),
  },
  12: {
    LOW: mirror([900, 300, 160, 130, 110, 100, 40]),
    MEDIUM: mirror([3000, 1000, 400, 200, 100, 60, 30]),
    HIGH: mirror([17000, 2400, 800, 200, 60, 20, 20]),
  },
  16: {
    LOW: mirror([1600, 800, 200, 140, 130, 120, 100, 100, 50]),
    MEDIUM: mirror([10000, 3800, 1000, 500, 300, 150, 90, 50, 30]),
    HIGH: mirror([100000, 12000, 2500, 800, 400, 200, 20, 20, 20]),
  },
};

const BINOM: number[][] = (() => {
  const rows: number[][] = [[1]];
  for (let n = 1; n <= 40; n++) {
    const prev = rows[n - 1];
    rows.push(Array.from({ length: n + 1 }, (_, k) => (k === 0 || k === n ? 1 : prev[k - 1] + prev[k])));
  }
  return rows;
})();
/** n choose k (exact up to n = 40). */
export const choose = (n: number, k: number) => (k < 0 || k > n ? 0 : BINOM[n][k]);

/** The slot for a roll: slot k has the chance C(rows, k) / 2^rows, like a real ball. */
export function plinkoSlot(roll: number, rows: PlinkoRows): number {
  const ticket = Math.floor(roll * 2 ** rows);
  let acc = 0;
  for (let k = 0; k <= rows; k++) {
    acc += choose(rows, k);
    if (ticket < acc) return k;
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Coinflip: World Lock or Diamond Lock side.                          */
/* ------------------------------------------------------------------ */

export const COIN_SIDES = ["WL", "DL"] as const;
export type CoinSide = (typeof COIN_SIDES)[number];
export const COINFLIP_MULT = 192;

export function coinSide(roll: number): 0 | 1 {
  return roll < 0.5 ? 0 : 1;
}

/* ------------------------------------------------------------------ */
/* Reme: the Growtopia game. The player and the house each spin 0-36;  */
/* a number's reme is the last digit of its digit sum (28 -> 10 -> 0). */
/* ------------------------------------------------------------------ */

export const REME_WIN = 200;
export const REME_REME = 300;

/** 0, 19 and 28 are "reme" (0). */
export function remeOf(n: number): number {
  return (Math.floor(n / 10) + (n % 10)) % 10;
}

/** Both spins from one roll: index = player * 37 + house. */
export function remeSpins(roll: number) {
  const index = Math.min(37 * 37 - 1, Math.floor(roll * 37 * 37));
  return { index, player: Math.floor(index / 37), house: index % 37 };
}

/** Player reme (and the house not) 3x; house reme loses; higher reme 2x; a tie goes to the house. */
export function remeMult(player: number, house: number): number {
  const p = remeOf(player);
  const h = remeOf(house);
  if (p === 0) return h === 0 ? 0 : REME_REME;
  if (h === 0) return 0;
  return p > h ? REME_WIN : 0;
}

/* ------------------------------------------------------------------ */
/* Keno: pick 1-10 of 40 numbers, the house draws 10.                  */
/* ------------------------------------------------------------------ */

export const KENO_NUMBERS = 40;
export const KENO_DRAWN = 10;
export const KENO_MAX_PICKS = 10;

/** Multiplier x100 by [picks][hits]. */
export const KENO_TABLE: Record<number, number[]> = {
  1: [40, 264],
  2: [0, 170, 530],
  3: [0, 50, 320, 2500],
  4: [0, 0, 230, 830, 6000],
  5: [0, 0, 170, 370, 1200, 20000],
  6: [0, 0, 50, 390, 700, 6000, 40000],
  7: [0, 0, 30, 260, 500, 2000, 15000, 60000],
  8: [0, 0, 0, 240, 300, 1000, 5000, 25000, 80000],
  9: [0, 0, 0, 178, 280, 500, 1500, 8000, 40000, 90000],
  10: [0, 0, 0, 140, 220, 400, 700, 2500, 10000, 40000, 100000],
};

/** The 10 drawn numbers (0-39, sorted) for a roll: one of the C(40, 10) draws. */
export function kenoDraw(roll: number): number[] {
  const total = choose(KENO_NUMBERS, KENO_DRAWN);
  return unrankCombination(KENO_NUMBERS, KENO_DRAWN, Math.min(total - 1, Math.floor(roll * total)));
}

export function kenoValid(picks: unknown): picks is number[] {
  return Array.isArray(picks) && picks.length >= 1 && picks.length <= KENO_MAX_PICKS
    && picks.every((n) => Number.isInteger(n) && n >= 0 && n < KENO_NUMBERS)
    && new Set(picks).size === picks.length;
}

/* ------------------------------------------------------------------ */
/* Mines: 5x5 tiles, 1-24 mines; each safe tile raises the multiplier.  */
/* ------------------------------------------------------------------ */

export const MINES_TILES = 25;
export const MINES_MIN = 1;
export const MINES_MAX = 24;

/** The k-th (0-based) m-subset of 0..n-1 in lexicographic order. */
export function unrankCombination(n: number, m: number, index: number): number[] {
  const out: number[] = [];
  let x = 0;
  let idx = index;
  for (let i = 0; i < m; i++) {
    for (;;) {
      const c = choose(n - x - 1, m - i - 1);
      if (idx < c) {
        out.push(x);
        x++;
        break;
      }
      idx -= c;
      x++;
    }
  }
  return out;
}

/** The mine tiles (sorted 0..24) for a roll: one of the C(25, mines) boards. */
export function minesLayout(roll: number, mines: number): number[] {
  const total = choose(MINES_TILES, mines);
  return unrankCombination(MINES_TILES, mines, Math.min(total - 1, Math.floor(roll * total)));
}

/** The multiplier x100 after `safe` safe tiles: 0.96 x C(25, safe) / C(25 - mines, safe). */
export function minesMult(mines: number, safe: number): number {
  if (safe <= 0) return 0;
  return Math.floor((RTP100 * choose(MINES_TILES, safe)) / choose(MINES_TILES - mines, safe) + 1e-9);
}

/* ------------------------------------------------------------------ */
/* Towers: 8 floors, a safe tile on each floor climbs one higher.      */
/* ------------------------------------------------------------------ */

export const TOWER_FLOORS = 8;
export const TOWER_LEVELS = {
  EASY: { tiles: 4, bombs: 1 },
  MEDIUM: { tiles: 3, bombs: 1 },
  HARD: { tiles: 2, bombs: 1 },
  EXPERT: { tiles: 3, bombs: 2 },
} as const;
export type TowerLevel = keyof typeof TOWER_LEVELS;
export const TOWER_LEVEL_IDS = Object.keys(TOWER_LEVELS) as TowerLevel[];

/** The bomb tiles of every floor (bottom floor first) for a roll. */
export function towersLayout(roll: number, level: TowerLevel): number[][] {
  const { tiles, bombs } = TOWER_LEVELS[level];
  const perFloor = choose(tiles, bombs);
  const total = perFloor ** TOWER_FLOORS;
  let idx = Math.min(total - 1, Math.floor(roll * total));
  const floors: number[][] = [];
  for (let f = 0; f < TOWER_FLOORS; f++) {
    floors.push(unrankCombination(tiles, bombs, idx % perFloor));
    idx = Math.floor(idx / perFloor);
  }
  return floors;
}

/** The multiplier x100 after climbing `floors` floors: 0.96 x (tiles / safe)^floors. */
export function towersMult(level: TowerLevel, floors: number): number {
  if (floors <= 0) return 0;
  const { tiles, bombs } = TOWER_LEVELS[level];
  return Math.floor((RTP100 * tiles ** floors) / (tiles - bombs) ** floors + 1e-9);
}

/* ------------------------------------------------------------------ */

export function payoutOf(bet: number, mult100: number): number {
  return Math.min(MAX_WIN, Math.floor((bet * mult100) / 100));
}

export type RoundInput =
  | { game: "ROULETTE"; bet: number; color: RouletteColor }
  | { game: "WHEEL"; bet: number; risk: WheelRisk }
  | { game: "CASE"; caseId: CaseId }
  | { game: "DICE"; bet: number; target: number; over: boolean }
  | { game: "CRASH"; bet: number; target: number }
  | { game: "PLINKO"; bet: number; rows: PlinkoRows; risk: PlinkoRisk }
  | { game: "COINFLIP"; bet: number; side: CoinSide }
  | { game: "LIMBO"; bet: number; target: number }
  | { game: "REME"; bet: number }
  | { game: "KENO"; bet: number; picks: number[] }
  | { game: "SLOTS"; bet: number; machine: SlotMachine }
  | { game: "BACCARAT"; bet: number; side: BaccaratSide };

/** Starting a Mines or Towers round. */
export type StepInput =
  | { game: "MINES"; bet: number; mines: number }
  | { game: "TOWERS"; bet: number; level: TowerLevel }
  | { game: "HILO"; bet: number };

export type RoundOutcome = {
  game: GameKind;
  bet: number;
  choice: string;
  /** roulette slot / wheel segment / case prize index / dice number / crash point x100 / plinko slot / coin side / safe picks */
  result: number;
  mult: number;
  payout: number;
  /** Shown, not stored: the keno draw (recomputable from the roll) */
  detail?: number[];
  /** An item case's prize: delivered to the backpack */
  item?: { itemId: number; count: number; name: string };
};

/** The highest multiplier x100 a round can pay with these settings (0 = no fixed top). */
export function topMultOf(input: RoundInput): number {
  switch (input.game) {
    case "ROULETTE": return ROULETTE_MULT[input.color];
    case "WHEEL": return Math.max(...WHEEL_SEGMENTS[input.risk]);
    case "CASE": return findItemCase(input.caseId) ? 0 : Math.max(...casePrizesOf(input.caseId).map((p) => p.mult));
    case "DICE": return diceMult(input.target, input.over);
    case "CRASH": return input.target;
    case "PLINKO": return Math.max(...PLINKO_TABLE[input.rows][input.risk]);
    case "COINFLIP": return COINFLIP_MULT;
    case "LIMBO": return input.target;
    case "REME": return REME_REME;
    case "KENO": return Math.max(...KENO_TABLE[input.picks.length]);
    case "SLOTS": return Math.max(...SLOT_MACHINES[input.machine].three);
    case "BACCARAT": return BACCARAT_MULT[input.side];
  }
}

/** The largest stake allowed: MAX_BET, lower where the top multiplier would pay more than MAX_WIN. */
export function maxBetFor(topMult100: number): number {
  if (topMult100 <= 0) return MAX_BET;
  return Math.max(MIN_BET, Math.min(MAX_BET, Math.floor((MAX_WIN * 100) / topMult100)));
}

/** The whole round from one roll: the server plays it, the fairness box recomputes it. */
export function resolveRound(input: RoundInput, roll: number): RoundOutcome {
  switch (input.game) {
    case "ROULETTE": {
      const slot = rouletteSlot(roll);
      const mult = rouletteColor(slot) === input.color ? ROULETTE_MULT[input.color] : 0;
      return { game: "ROULETTE", bet: input.bet, choice: input.color, result: slot, mult, payout: payoutOf(input.bet, mult) };
    }
    case "WHEEL": {
      const seg = wheelSegment(roll);
      const mult = WHEEL_SEGMENTS[input.risk][seg];
      return { game: "WHEEL", bet: input.bet, choice: input.risk, result: seg, mult, payout: payoutOf(input.bet, mult) };
    }
    case "CASE": {
      const itemBox = findItemCase(input.caseId);
      if (itemBox) {
        const index = itemPrizeIndex(roll, itemBox.prizes);
        const p = itemBox.prizes[index];
        return { game: "CASE", bet: itemBox.price, choice: itemBox.id, result: index, mult: 0, payout: 0, item: { itemId: p.itemId, count: p.count, name: p.name } };
      }
      const box = findCase(input.caseId)!;
      const prizes = CASE_TABLES[box.table];
      const index = casePrizeIndex(roll, prizes);
      const mult = prizes[index].mult;
      return { game: "CASE", bet: box.price, choice: box.id, result: index, mult, payout: payoutOf(box.price, mult) };
    }
    case "DICE": {
      const n = diceNumber(roll);
      const win = input.over ? n > input.target : n < input.target;
      const mult = win ? diceMult(input.target, input.over) : 0;
      return { game: "DICE", bet: input.bet, choice: `${input.over ? "OVER" : "UNDER"}:${input.target}`, result: n, mult, payout: payoutOf(input.bet, mult) };
    }
    case "CRASH": {
      const point = crashPoint(roll);
      const mult = point >= input.target ? input.target : 0;
      return { game: "CRASH", bet: input.bet, choice: String(input.target), result: point, mult, payout: payoutOf(input.bet, mult) };
    }
    case "PLINKO": {
      const slot = plinkoSlot(roll, input.rows);
      const mult = PLINKO_TABLE[input.rows][input.risk][slot];
      return { game: "PLINKO", bet: input.bet, choice: `${input.rows}:${input.risk}`, result: slot, mult, payout: payoutOf(input.bet, mult) };
    }
    case "COINFLIP": {
      const side = coinSide(roll);
      const mult = COIN_SIDES[side] === input.side ? COINFLIP_MULT : 0;
      return { game: "COINFLIP", bet: input.bet, choice: input.side, result: side, mult, payout: payoutOf(input.bet, mult) };
    }
    case "LIMBO": {
      const point = crashPoint(roll);
      const mult = point >= input.target ? input.target : 0;
      return { game: "LIMBO", bet: input.bet, choice: String(input.target), result: point, mult, payout: payoutOf(input.bet, mult) };
    }
    case "REME": {
      const { index, player, house } = remeSpins(roll);
      const mult = remeMult(player, house);
      return { game: "REME", bet: input.bet, choice: "REME", result: index, mult, payout: payoutOf(input.bet, mult) };
    }
    case "KENO": {
      const draw = kenoDraw(roll);
      const drawn = new Set(draw);
      const picks = [...input.picks].sort((a, b) => a - b);
      const hits = picks.filter((n) => drawn.has(n)).length;
      const mult = KENO_TABLE[picks.length][hits];
      return { game: "KENO", bet: input.bet, choice: picks.join(","), result: hits, mult, payout: payoutOf(input.bet, mult), detail: draw };
    }
    case "SLOTS": {
      const reels = slotReels(roll, input.machine);
      const mult = slotMult(reels, input.machine);
      const n = SLOT_MACHINES[input.machine].symbols.length;
      return { game: "SLOTS", bet: input.bet, choice: input.machine, result: reels[0] * n * n + reels[1] * n + reels[2], mult, payout: payoutOf(input.bet, mult) };
    }
    case "BACCARAT": {
      const code = baccaratCode(roll);
      const { winner } = baccaratDeal(code);
      const mult = winner === input.side ? BACCARAT_MULT[input.side] : winner === "TIE" ? 100 : 0;
      return { game: "BACCARAT", bet: input.bet, choice: input.side, result: code, mult, payout: payoutOf(input.bet, mult) };
    }
  }
}

/** Parses a stored choice back ("OVER:5000", "16:HIGH", "3", "EASY"...). */
export function parseDiceChoice(choice: string) {
  const [dir, t] = choice.split(":");
  return { over: dir === "OVER", target: Number(t) };
}
export function parsePlinkoChoice(choice: string) {
  const [rows, risk] = choice.split(":");
  return { rows: Number(rows) as PlinkoRows, risk: risk as PlinkoRisk };
}

/** HMAC message and roll derivation, written out so the page can verify with WebCrypto. */
export const FAIR_MESSAGE = (clientSeed: string, nonce: number) => `${clientSeed}:${nonce}`;

/** The first 13 hex digits (52 bits) of the HMAC as a number in [0, 1). */
export function rollFromHex(hex: string): number {
  return parseInt(hex.slice(0, 13), 16) / 2 ** 52;
}

/* ------------------------------------------------------------------ */
/* Slots: three reels of Growtopia items. RTP 96.07 %.                 */
/* ------------------------------------------------------------------ */

/**
 * The machines: reel symbols (weights out of 100, the same on each reel, cheapest first), three of a kind
 * and exactly two of a kind (x100). CLASSIC 96.07 %, FRUIT 96.08 % (often, small), DRAGON 96.17 % (rare, up to 2,000x).
 */
export const SLOT_MACHINES = {
  CLASSIC: {
    symbols: [
      { id: "dirt", sprite: "/items/dirt.png", weight: 28 },
      { id: "grass", sprite: "/items/grass.png", weight: 22 },
      { id: "lava", sprite: "/items/lava.png", weight: 16 },
      { id: "pineapple", sprite: "/items/pineapple.png", weight: 13 },
      { id: "wl", sprite: "/currency/world-lock.png", weight: 10 },
      { id: "dl", sprite: "/currency/diamond-lock.png", weight: 7 },
      { id: "bgl", sprite: "/currency/blue-gem-lock.png", weight: 4 },
    ],
    three: [500, 1000, 2000, 4000, 10_000, 30_000, 100_000],
    two: [20, 30, 50, 120, 200, 400, 1000],
  },
  FRUIT: {
    symbols: [
      { id: "wheat", sprite: "/items/wheat.png", weight: 30 },
      { id: "cane", sprite: "/items/sugar-cane.png", weight: 25 },
      { id: "corn", sprite: "/items/colored-corn.png", weight: 18 },
      { id: "mushroom", sprite: "/items/mushroom.png", weight: 13 },
      { id: "pineapple", sprite: "/items/pineapple.png", weight: 9 },
      { id: "leprechaun", sprite: "/items/golden-leprechaun-hat.png", weight: 5 },
    ],
    three: [400, 800, 1500, 3000, 8000, 20_000],
    two: [50, 80, 120, 180, 300, 600],
  },
  DRAGON: {
    symbols: [
      { id: "bricks", sprite: "/items/bricks.png", weight: 34 },
      { id: "lavarock", sprite: "/items/lava-rock.png", weight: 26 },
      { id: "spikes", sprite: "/items/death-spikes.png", weight: 18 },
      { id: "scales", sprite: "/items/dragon-scales.png", weight: 12 },
      { id: "blooddragon", sprite: "/items/pet-blood-dragon.png", weight: 7 },
      { id: "chaosdragon", sprite: "/items/chaos-dragon.png", weight: 3 },
    ],
    three: [300, 1000, 3000, 10_000, 30_000, 200_000],
    two: [0, 30, 0, 100, 300, 1500],
  },
} as const satisfies Record<string, { symbols: readonly { id: string; sprite: string; weight: number }[]; three: readonly number[]; two: readonly number[] }>;
export type SlotMachine = keyof typeof SLOT_MACHINES;
export const SLOT_MACHINE_IDS = ["CLASSIC", "FRUIT", "DRAGON"] as const satisfies readonly SlotMachine[];
export const slotMachineOf = (choice: string): SlotMachine => ((SLOT_MACHINE_IDS as readonly string[]).includes(choice) ? (choice as SlotMachine) : "CLASSIC");
/** The classic machine (older rounds were all classic). */
export const SLOT_SYMBOLS = SLOT_MACHINES.CLASSIC.symbols;
export const SLOT_THREE = SLOT_MACHINES.CLASSIC.three;
export const SLOT_TWO = SLOT_MACHINES.CLASSIC.two;

/** Three independent reels from one roll: three base-100 digits, each placed by the machine's weights. */
export function slotReels(roll: number, machine: SlotMachine = "CLASSIC"): [number, number, number] {
  const syms = SLOT_MACHINES[machine].symbols;
  const x = Math.floor(roll * 1_000_000);
  const pick = (d: number) => {
    let acc = 0;
    for (let i = 0; i < syms.length; i++) {
      acc += syms[i].weight;
      if (d < acc) return i;
    }
    return 0;
  };
  return [pick(x % 100), pick(Math.floor(x / 100) % 100), pick(Math.floor(x / 10_000) % 100)];
}
export function slotMult([a, b, c]: number[], machine: SlotMachine = "CLASSIC"): number {
  const m = SLOT_MACHINES[machine];
  if (a === b && b === c) return m.three[a];
  const pair = a === b || a === c ? a : b === c ? b : -1;
  return pair >= 0 ? m.two[pair] : 0;
}
export function slotReelsOf(result: number, machine: SlotMachine = "CLASSIC"): [number, number, number] {
  const n = SLOT_MACHINES[machine].symbols.length;
  return [Math.floor(result / (n * n)), Math.floor(result / n) % n, result % n];
}

/* ------------------------------------------------------------------ */
/* Baccarat (punto banco, an endless shoe). Player 1.96x 97.0 %,       */
/* Banker 1.91x 97.1 %, Tie 10x 95.4 %; a tie gives Player/Banker back. */
/* ------------------------------------------------------------------ */

export const BACCARAT_SIDES = ["PLAYER", "BANKER", "TIE"] as const;
export type BaccaratSide = (typeof BACCARAT_SIDES)[number];
export const BACCARAT_MULT: Record<BaccaratSide, number> = { PLAYER: 196, BANKER: 191, TIE: 1000 };

/** Six cards (ranks 1-13) from one roll: six base-13 digits. */
export const baccaratCode = (roll: number) => Math.floor(roll * 13 ** 6);
const bacValue = (rank: number) => (rank >= 10 ? 0 : rank);

/** The deal: player P1 P2 (P3), banker B1 B2 (B3) by the third-card rules. Cards in the code's order P1 B1 P2 B2 P3 B3. */
export function baccaratDeal(code: number) {
  const c: number[] = [];
  let x = code;
  for (let i = 0; i < 6; i++) { c.push((x % 13) + 1); x = Math.floor(x / 13); }
  const player = [c[0], c[2]];
  const banker = [c[1], c[3]];
  const total = (h: number[]) => h.reduce((a, r) => a + bacValue(r), 0) % 10;
  let pt = total(player), bt = total(banker);
  if (pt < 8 && bt < 8) {
    let p3: number | null = null;
    if (pt <= 5) { p3 = c[4]; player.push(p3); pt = total(player); }
    const v3 = p3 === null ? null : bacValue(p3);
    const bDraws = v3 === null ? bt <= 5
      : bt <= 2 ? true
      : bt === 3 ? v3 !== 8
      : bt === 4 ? v3 >= 2 && v3 <= 7
      : bt === 5 ? v3 >= 4 && v3 <= 7
      : bt === 6 ? v3 === 6 || v3 === 7
      : false;
    if (bDraws) { banker.push(c[5]); bt = total(banker); }
  }
  const winner: BaccaratSide = pt > bt ? "PLAYER" : bt > pt ? "BANKER" : "TIE";
  return { player, banker, pt, bt, winner };
}

/* ------------------------------------------------------------------ */
/* Hi-Lo: guess whether the next card is higher-or-same or lower-or-   */
/* same; cash out any time after a right guess. 96 % (edge once).      */
/* ------------------------------------------------------------------ */

export const HILO_MAX_STEPS = 12;
/** The deck of the round: 13 ranks (1 = A ... 13 = K) from one roll, as base-13 digits. */
export function hiloDeck(roll: number): number[] {
  let x = Math.floor(roll * 13 ** 13);
  const deck: number[] = [];
  for (let i = 0; i < 13; i++) { deck.push((x % 13) + 1); x = Math.floor(x / 13); }
  return deck;
}
/** How many of the 13 ranks win this guess (0 = lower or same, 1 = higher or same). */
export const hiloWins = (card: number, pick: number) => (pick === 1 ? 14 - card : card);
/** The multiplier (x100) after these right guesses: 0.96 x the product of 13 / winning ranks; 0 before the first. */
export function hiloMult(deck: number[], picks: number[]): number {
  if (!picks.length) return 0;
  let m = 96;
  for (let i = 0; i < picks.length; i++) m *= 13 / hiloWins(deck[i], picks[i]);
  return Math.floor(m);
}
/** The multiplier a guess would give next. */
export const hiloNextMult = (deck: number[], picks: number[], pick: number) => hiloMult(deck, [...picks, pick]);
