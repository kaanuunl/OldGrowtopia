/**
 * Price governance.
 *
 * The community updates an item's price by "proposal + unanimity":
 *   - Any member proposes a new price (only one open proposal per item at a time).
 *   - Other members approve or reject.
 *   - A single REJECT vote is enough to drop the proposal (unanimity requirement).
 *   - When REQUIRED_APPROVALS approvals are collected the price is applied automatically.
 *
 * Staff (role = ADMIN) are not bound by this process: they can change the price
 * directly, and can approve or reject an open proposal instantly.
 */

/** With how many approvals a proposal is applied automatically. */
export const REQUIRED_APPROVALS = 5;

/** The proposed price can be at most this multiple of the current price (anti-vandalism). */
export const MAX_JUMP = 10;

export type ProposalStatus = "OPEN" | "APPLIED" | "REJECTED";

/*
  Badges carry a DICTIONARY KEY, not TEXT.

  As long as the labels were hard-coded here they stayed outside the language
  choice: the page turns German while the badge next to the price is Turkish.
  The colour class is about form and stays here; the component that draws the
  text gets it from the dictionary.
*/
export const STATUS_META: Record<ProposalStatus, { key: string; className: string }> = {
  OPEN: { key: "statusOpen", className: "border-gem-400/30 bg-gem-400/10 text-gem-400" },
  APPLIED: { key: "statusApplied", className: "border-grass-400/30 bg-grass-400/10 text-grass-400" },
  REJECTED: { key: "statusRejected", className: "border-lava-400/30 bg-lava-400/10 text-lava-400" },
};

export const SOURCE_META: Record<string, { key: string; className: string }> = {
  SEED: { key: "sourceSeed", className: "border-white/12 text-ink-400" },
  VOTE: { key: "sourceVote", className: "border-grass-400/30 bg-grass-400/10 text-grass-400" },
  ADMIN: { key: "sourceAdmin", className: "border-gold-400/30 bg-gold-400/10 text-gold-400" },
};

/** Is the proposed price acceptable? */
export function validateProposedPrice(
  next: number,
  current: number,
  isAdmin: boolean,
):
  | { ok: true }
  | { ok: false; error: string; vars?: Record<string, string | number> } {
  /*
    Returns the KEY of the error, not its TEXT.

    This file is called from both server actions and interface components;
    if we produced the text here it would stay outside the language choice.
    The caller turns the key into text in the request's language with `msg()`.
  */
  if (!Number.isInteger(next) || next < 1) {
    return { ok: false, error: "priceMin" };
  }
  if (next === current) {
    return { ok: false, error: "priceSame" };
  }
  if (next > 5_000_000) {
    return { ok: false, error: "priceTooHigh" };
  }
  // The jump ratio cannot be computed for an item not yet priced (0)
  if (current <= 0) return { ok: true };
  if (!isAdmin) {
    const ratio = next > current ? next / current : current / next;
    if (ratio > MAX_JUMP) {
      return { ok: false, error: "priceJump", vars: { n: MAX_JUMP } };
    }
  }
  return { ok: true };
}

/** Summarises the state of the votes. */
export function tallyVotes(votes: { approve: boolean }[]) {
  const approvals = votes.filter((v) => v.approve).length;
  const rejections = votes.length - approvals;
  return {
    approvals,
    rejections,
    unanimous: rejections === 0,
    passed: rejections === 0 && approvals >= REQUIRED_APPROVALS,
    remaining: Math.max(0, REQUIRED_APPROVALS - approvals),
    progress: Math.min(100, Math.round((approvals / REQUIRED_APPROVALS) * 100)),
  };
}
