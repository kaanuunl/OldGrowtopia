/**
 * Cart constants and view types.
 *
 * The constants live here because a server actions file ("use server") can
 * only export async functions.
 */

/** A cart can have at most this many lines. */
export const MAX_CART_LINES = 20;

/** At most this quantity on a single line. */
export const MAX_LINE_AMOUNT = 99;

export type CartLine = {
  id: string;
  kind: "TOKENS" | "LISTING";
  label: string;
  amount: number;
  /** EUR for token packs, WL for listings. */
  unitPrice: number;
  currency: "EUR" | "WL";
  /** Tokens to be earned on pack lines (bonus included). */
  tokens: number;
  /** Is the listing still on sale; if not, the line is not paid. */
  available: boolean;
};

export type CartView = {
  lines: CartLine[];
  totalEur: number;
  totalWl: number;
  totalTokens: number;
};
