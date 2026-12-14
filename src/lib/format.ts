const nf = new Intl.NumberFormat("en-GB");

export const num = (n: number) => nf.format(n);

/** OldToken -> EUR display */
export const eur = (n: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);

/* ------------------------------------------------------------------ */
/* Growtopia currencies: 100 WL = 1 DL, 100 DL = 1 BGL                 */
/* ------------------------------------------------------------------ */

export const WL_PER_DL = 100;
export const WL_PER_BGL = 10_000;

export type CurrencyUnit = "WL" | "DL" | "BGL";
export const UNITS: CurrencyUnit[] = ["WL", "DL", "BGL"];

export function isUnit(value: string | undefined): value is CurrencyUnit {
  return value === "WL" || value === "DL" || value === "BGL";
}

/** Converts a price in WL to the requested unit (numeric value). */
export function convert(priceWl: number, unit: CurrencyUnit) {
  if (unit === "DL") return priceWl / WL_PER_DL;
  if (unit === "BGL") return priceWl / WL_PER_BGL;
  return priceWl;
}

/** Writes in a single unit: "1,500 WL" / "15 DL" / "0.15 BGL" */
export function inUnit(priceWl: number, unit: CurrencyUnit) {
  const value = convert(priceWl, unit);
  // Exact: a DL is 100 WL (2 decimals), a BGL 10,000 WL (4 decimals) - never rounded away
  const decimals = unit === "WL" ? 0 : unit === "DL" ? 2 : 4;
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: decimals }).format(value)} ${unit}`;
}

/** Writes it broken down as in the game: 15,230 WL -> "1 BGL 52 DL 30 WL" */
export function wl(priceWl: number) {
  if (priceWl <= 0) return "0 WL";

  const bgl = Math.floor(priceWl / WL_PER_BGL);
  const dl = Math.floor((priceWl % WL_PER_BGL) / WL_PER_DL);
  const rest = priceWl % WL_PER_DL;

  const parts: string[] = [];
  if (bgl) parts.push(`${num(bgl)} BGL`);
  if (dl) parts.push(`${dl} DL`);
  if (rest || parts.length === 0) parts.push(`${rest} WL`);

  return parts.join(" ");
}

/** Chooses the most suitable single unit for a price (gtpricetracker logic). */
export function bestUnit(priceWl: number): CurrencyUnit {
  if (priceWl >= WL_PER_BGL) return "BGL";
  if (priceWl >= WL_PER_DL) return "DL";
  return "WL";
}

/* ------------------------------------------------------------------ */

/**
 * Derives a readable tier from the Growtopia rarity value.
 * In the game rarity is a number between 1 and 999; the larger, the rarer.
 */
export function rarityMeta(rarity: number) {
  // The label is in the dictionary: `t.items.rarityTier{tier}` (by language)
  if (rarity === 0) return { color: "#5b6e81", tier: 0 as const };
  if (rarity <= 20) return { color: "#8b9bb4", tier: 1 as const };
  if (rarity <= 60) return { color: "#5ee08a", tier: 2 as const };
  if (rarity <= 120) return { color: "#5cc8ff", tier: 3 as const };
  if (rarity <= 250) return { color: "#c084fc", tier: 4 as const };
  return { color: "#f5c451", tier: 5 as const };
}
