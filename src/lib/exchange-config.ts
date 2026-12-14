/**
 * Buying in-game currency with OldToken.
 *
 * The user converts the site currency (OldToken) into an in-game balance.
 * Prices are not edited from the site; the packs below apply unless a set
 * was saved in the database earlier.
 *
 * DL and BGL are NOT separate balances: they are multiples of World Lock
 * (100 WL = 1 DL, 100 DL = 1 BGL). So the packs give different amounts of
 * WL; they do not create a separate "DL balance".
 */
import { WL_PER_BGL, WL_PER_DL } from "@/lib/format";
import { tokenCents } from "@/lib/tokens";

/** Growtopia's own value ladder: 2,000 Gems = 1 World Lock. */
export const GEMS_PER_WL = 2_000;

/** Fixed purchase rate: 1 OT = 1 BGL = 100 DL = 10,000 WL = 20,000,000 gems. */
export const WL_PER_TOKEN = WL_PER_BGL;

export const EXCHANGE_KINDS = ["WL", "DL", "BGL", "GEMS"] as const;
export type ExchangeKind = (typeof EXCHANGE_KINDS)[number];

/**
 * What the exchange sells now: locks only. Gems come with the Growtopia Store packs
 * (lib/premium), so gem packs and custom gem amounts are no longer sold (owner, 2026-11-22);
 * "GEMS" stays a known kind for the saved price list and past orders.
 */
export const isSoldKind = (kind: ExchangeKind) => kind !== "GEMS";

export type ExchangePack = {
  id: string;
  kind: ExchangeKind;
  /** The amount to give the user. */
  amount: number;
  /** OldToken to be paid. */
  tokens: number;
  /** Shown and sold only while enabled. */
  enabled: boolean;
};

/** Largest amount one pack may give (gems are an int32 in the game). */
export const MAX_PACK_AMOUNT: Record<ExchangeKind, number> = {
  WL: 1_000_000,
  DL: 10_000,
  BGL: 100,
  GEMS: 100_000_000,
};

/** The pack's value in World Lock, by the fixed ratios. */
export function packValueWl(kind: ExchangeKind, amount: number): number {
  switch (kind) {
    case "WL":
      return amount;
    case "DL":
      return amount * WL_PER_DL;
    case "BGL":
      return amount * WL_PER_BGL;
    case "GEMS":
      return amount / GEMS_PER_WL;
  }
}

/** OldToken a pack is worth at the default anchor (a hint on the price editor). */
export const suggestedTokens = (kind: ExchangeKind, amount: number) =>
  Math.max(0.01, Math.round(packValueWl(kind, amount) * 100 / WL_PER_TOKEN) / 100);

export const DEFAULT_EXCHANGE_PACKS: ExchangePack[] = [
  { id: "wl-100", kind: "WL", amount: 100, tokens: 0.01, enabled: true },
  { id: "wl-1000", kind: "WL", amount: 1_000, tokens: 0.10, enabled: true },
  { id: "dl-20", kind: "DL", amount: 20, tokens: 0.20, enabled: true },
  { id: "dl-50", kind: "DL", amount: 50, tokens: 0.50, enabled: true },
  { id: "bgl-1", kind: "BGL", amount: 1, tokens: 1, enabled: true },
  { id: "bgl-5", kind: "BGL", amount: 5, tokens: 5, enabled: true },
  { id: "gems-200k", kind: "GEMS", amount: 200_000, tokens: 0.01, enabled: true },
  { id: "gems-1m", kind: "GEMS", amount: 1_000_000, tokens: 0.05, enabled: true },
  { id: "gems-4m", kind: "GEMS", amount: 4_000_000, tokens: 0.20, enabled: true },
  { id: "gems-20m", kind: "GEMS", amount: 20_000_000, tokens: 1, enabled: true },
  { id: "gems-100m", kind: "GEMS", amount: 100_000_000, tokens: 5, enabled: true },
];

/** Custom purchases use the same fixed rate and the same delivery limits as packs. */
export function customExchangePack(kind: string, tokens: number | null): ExchangePack | undefined {
  if (kind !== "WL") return undefined; // @note gems are not sold here any more (isSoldKind)
  const cents = tokenCents(tokens);
  if (cents === null || cents < 1) return undefined;
  const amount = cents * (WL_PER_TOKEN / 100);
  if (!Number.isSafeInteger(amount) || amount > MAX_PACK_AMOUNT[kind]) return undefined;
  return { id: "custom", kind, amount, tokens: cents / 100, enabled: true };
}

/** Icon of a pack kind. */
export function packIcon(kind: ExchangeKind): "worldLock" | "diamondLock" | "blueGemLock" | "gems" {
  return kind === "WL" ? "worldLock" : kind === "DL" ? "diamondLock" : kind === "BGL" ? "blueGemLock" : "gems";
}

/** How much the pack adds to the game balance. */
export function packEffect(pack: Pick<ExchangePack, "kind" | "amount">) {
  switch (pack.kind) {
    case "WL":
      return { worldLocks: pack.amount, gems: 0 };
    case "DL":
      return { worldLocks: pack.amount * WL_PER_DL, gems: 0 };
    case "BGL":
      return { worldLocks: pack.amount * WL_PER_BGL, gems: 0 };
    case "GEMS":
      return { worldLocks: 0, gems: pack.amount };
  }
}
