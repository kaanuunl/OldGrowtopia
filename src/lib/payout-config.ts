/**
 * OldToken withdrawal rules.
 *
 * A user can withdraw the OldToken in their balance as euros to a crypto
 * wallet. The deduction covers server costs.
 *
 * NOTE: the system is NOT connected to any crypto network. The founder makes
 * the payment by hand and marks it "paid" from the panel; the calculations
 * here only say how much is to be paid.
 */

/** Deduction applied on withdrawal (percent). */
export const PAYOUT_FEE_PERCENT = 20;

/** At least this many OldToken can be withdrawn. */
export const MIN_PAYOUT_TOKENS = 10;

/** Only this many requests can be pending at the same time. */
export const MAX_PENDING_PAYOUTS = 1;

/** Setting key of the address the founder receives payments at. */
export const SETTING_RECEIVE_ADDRESS = "crypto.receiveAddress";

/** Name of the network the founder pays on (like BTC, USDT-TRC20). */
export const SETTING_RECEIVE_NETWORK = "crypto.receiveNetwork";

export type PayoutQuote = {
  tokens: number;
  /** Equivalent before the deduction. */
  grossEur: number;
  /** Amount deducted. */
  feeEur: number;
  /** Amount to be paid to the user. */
  netEur: number;
  feePercent: number;
};

/**
 * Withdrawal calculation.
 *
 * Amounts are rounded to two decimals so that cent differences do not accumulate.
 */
export function quotePayout(tokens: number, eurPerToken: number): PayoutQuote {
  const grossEur = tokens * eurPerToken;
  const feeEur = Math.round(grossEur * (PAYOUT_FEE_PERCENT / 100) * 100) / 100;
  const netEur = Math.round((grossEur - feeEur) * 100) / 100;

  return { tokens, grossEur, feeEur, netEur, feePercent: PAYOUT_FEE_PERCENT };
}

/** Is the wallet address roughly right? No network-specific validation is done. */
export function looksLikeAddress(value: string) {
  const v = value.trim();
  // Most networks use addresses of 20-120 characters, mostly letters and digits
  return v.length >= 20 && v.length <= 120 && /^[A-Za-z0-9:_-]+$/.test(v);
}
