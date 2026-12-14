import "server-only";
import type { Prisma } from "@prisma/client";
import { MAX_TOKEN_CENTS, tokenCents } from "@/lib/tokens";
import { queueLockDelta } from "@/lib/lock-sync";

/**
 * BALANCE LEDGER - indivisible money movements.
 *
 * The old flows were all "read first, then write":
 *
 *     const fresh = await db.user.findUnique(...)   // balance 10
 *     if (fresh.oldTokens < 10) return error
 *     await db.user.update({ decrement: 10 })        // the second request got here too
 *
 * Two requests arriving at the same time both passed the check and the balance
 * dropped to -10 (withdrawal request, cart payment, exchange, plan). On
 * records awaiting a decision (top-up approval, payout rejection) a double
 * click loaded the token TWICE.
 *
 * Now the check and the write are a SINGLE SQL statement: `UPDATE ... WHERE balance >= X`.
 * If the number of affected rows is 0 nothing was done and the transaction is rolled back.
 * These functions are called only inside `db.$transaction(async (tx) => ...)`;
 * throwing an error rolls back the whole transaction.
 */

export type LedgerReason = "insufficient" | "decided" | "unavailable" | "full";

/**
 * The World Lock wallet IS the backpack's locks (src/lib/lock-sync.ts), and a backpack holds at most
 * 200 of an item: 200 Blue Gem Locks + 200 Diamond Locks + 200 World Locks. No credit may take a
 * balance above that ("full").
 */
export const WALLET_CAP = 200 * 10_000 + 200 * 100 + 200;

export class LedgerAbort extends Error {
  constructor(public readonly reason: LedgerReason) {
    super(`ledger:${reason}`);
    this.name = "LedgerAbort";
  }
}

type Balance = "oldTokens" | "worldLocks";

/**
 * World Locks are ONE wallet with the game backpack (src/lib/lock-sync.ts): every change here also
 * goes to the game as a LockDelta, unless `sync: false` (the backpack already moved: an escrowed bet).
 * Either way the change is recorded for the one-time merge (queueLockDelta).
 */
type MoveOptions = { sync?: boolean; /** false: the caller already made sure it fits (chance games check before the roll) */ cap?: boolean };

/** Deducts if the balance is enough; otherwise `insufficient`. */
export async function spend(tx: Prisma.TransactionClient, userId: string, field: Balance, amount: number, opts: MoveOptions = {}) {
  if (field === "oldTokens") return moveTokens(tx, userId, amount, false);
  if (!Number.isInteger(amount) || amount < 0) throw new LedgerAbort("unavailable");
  if (amount === 0) return;
  const result = await tx.user.updateMany({
    where: { id: userId, [field]: { gte: amount } },
    data: { [field]: { decrement: amount } },
  });
  if (result.count !== 1) throw new LedgerAbort("insufficient");
  await queueLockDelta(tx, userId, -amount, { send: opts.sync !== false });
}

/** Adds to the balance. */
export async function credit(tx: Prisma.TransactionClient, userId: string, field: Balance, amount: number, opts: MoveOptions = {}) {
  if (field === "oldTokens") return moveTokens(tx, userId, amount, true);
  if (!Number.isInteger(amount) || amount < 0) throw new LedgerAbort("unavailable");
  if (amount === 0) return;
  if (opts.cap === false) {
    await tx.user.update({ where: { id: userId }, data: { [field]: { increment: amount } } });
  } else {
    // One conditional UPDATE: a credit that would pass the backpack's 200-of-each limit does nothing
    const res = await tx.user.updateMany({ where: { id: userId, [field]: { lte: WALLET_CAP - amount } }, data: { [field]: { increment: amount } } });
    if (res.count !== 1) throw new LedgerAbort("full");
  }
  await queueLockDelta(tx, userId, amount, { send: opts.sync !== false });
}

/* ------------------------------------------------------------------ */
/* World Lock Bank (User.lockBank, src/lib/lock-bank.ts)                */
/* ------------------------------------------------------------------ */

/** The bank's own limit (an Int column); far above anything a player can hold. */
export const BANK_MAX = 2_000_000_000;

export async function bankCredit(tx: Prisma.TransactionClient, userId: string, amount: number) {
  if (!Number.isInteger(amount) || amount < 0) throw new LedgerAbort("unavailable");
  if (amount === 0) return;
  const res = await tx.user.updateMany({ where: { id: userId, lockBank: { lte: BANK_MAX - amount } }, data: { lockBank: { increment: amount } } });
  if (res.count !== 1) throw new LedgerAbort("full");
}

export async function bankSpend(tx: Prisma.TransactionClient, userId: string, amount: number) {
  if (!Number.isInteger(amount) || amount < 0) throw new LedgerAbort("unavailable");
  if (amount === 0) return;
  const res = await tx.user.updateMany({ where: { id: userId, lockBank: { gte: amount } }, data: { lockBank: { decrement: amount } } });
  if (res.count !== 1) throw new LedgerAbort("insufficient");
}

/**
 * Chance-game winnings: into the wallet (= the backpack) up to its 200-of-each limit, the rest into
 * the World Lock Bank - a win is never refused or lost for a full backpack.
 */
export async function creditWinnings(tx: Prisma.TransactionClient, userId: string, amount: number): Promise<{ wallet: number; bank: number }> {
  if (!Number.isInteger(amount) || amount <= 0) return { wallet: 0, bank: 0 };
  const user = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true } });
  const toWallet = Math.min(Math.max(0, WALLET_CAP - (user?.worldLocks ?? 0)), amount);
  if (toWallet > 0) await credit(tx, userId, "worldLocks", toWallet, { cap: false });
  if (amount > toWallet) await bankCredit(tx, userId, amount - toWallet);
  return { wallet: toWallet, bank: amount - toWallet };
}

/** One conditional integer UPDATE: concurrent buyers cannot spend the same cent. */
async function moveTokens(tx: Prisma.TransactionClient, userId: string, amount: number, adding: boolean) {
  const cents = tokenCents(amount);
  if (cents === null) throw new LedgerAbort("unavailable");
  if (cents === 0) return;
  const delta = adding ? cents : -cents;
  const changed = await tx.$executeRaw`
    UPDATE "User" SET
      "oldTokens" = CAST(("oldTokens" * 100 + "tokenQuarters" * 25 + "tokenCents" + ${delta}) / 100 AS INTEGER),
      "tokenCents" = ("oldTokens" * 100 + "tokenQuarters" * 25 + "tokenCents" + ${delta}) % 100,
      "tokenQuarters" = 0
    WHERE "id" = ${userId}
      AND "oldTokens" * 100 + "tokenQuarters" * 25 + "tokenCents" + ${delta} BETWEEN 0 AND ${MAX_TOKEN_CENTS}
  `;
  if (changed !== 1) throw new LedgerAbort(adding ? "unavailable" : "insufficient");
}

/**
 * Decides a pending record (top-up request, withdrawal) EXACTLY ONCE.
 *
 * The `status = PENDING` condition is inside the write: the second click
 * affects 0 rows and stops with `decided` - the money does not move a second time.
 */
export async function decide(
  claim: () => Promise<{ count: number }>,
): Promise<void> {
  const result = await claim();
  if (result.count !== 1) throw new LedgerAbort("decided");
}

/** Runs the transaction; turns a ledger abort into a result. */
export async function runLedger<T>(
  work: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; reason: LedgerReason }> {
  try {
    return { ok: true, value: await work() };
  } catch (err) {
    if (err instanceof LedgerAbort) return { ok: false, reason: err.reason };
    throw err;
  }
}
