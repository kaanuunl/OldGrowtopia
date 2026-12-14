/** Money is calculated in integer hundredths; legacy quest quarters keep their value. */
export type TokenWallet = { oldTokens: number; tokenQuarters?: number | null; tokenCents?: number | null };
export const TOKEN_SCALE = 100;
export const MAX_TOKEN_CENTS = 100_000_000_000;

/** Reject sub-cent input instead of silently rounding a payment. */
export function tokenCents(amount: unknown): number | null {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) return null;
  const cents = Math.round(amount * TOKEN_SCALE);
  return Number.isSafeInteger(cents) && cents <= MAX_TOKEN_CENTS && Math.abs(cents - amount * TOKEN_SCALE) < 1e-7 ? cents : null;
}

export function parseTokens(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^\d{1,9}(?:[.,]\d{1,2})?$/.test(raw.trim())) return null;
  const amount = Number(raw.trim().replace(",", "."));
  return tokenCents(amount) === null ? null : amount;
}

export function tokenBalanceCents(user: TokenWallet): number {
  return user.oldTokens * TOKEN_SCALE + (user.tokenQuarters ?? 0) * 25 + (user.tokenCents ?? 0);
}
export function tokenBalance(user: TokenWallet): number {
  return tokenBalanceCents(user) / TOKEN_SCALE;
}
export function missingTokens(need: number, have: number): number {
  return Math.max(0, Math.round(need * TOKEN_SCALE) - Math.round(have * TOKEN_SCALE)) / TOKEN_SCALE;
}
