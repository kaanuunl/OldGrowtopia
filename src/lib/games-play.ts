import "server-only";
import { flushDeliveries } from "@/lib/market";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { LedgerAbort, bankSpend, creditWinnings, runLedger, spend } from "@/lib/ledger";
import {
  casePriceOf, HILO_MAX_STEPS, hiloDeck, hiloMult, hiloNextMult, CRASH_GRACE_MS, CRASH_MIN_TARGET, MAX_WIN, MINES_TILES, crashCapOf, crashMultAt, crashPoint, crashTimeOf, TOWER_FLOORS, TOWER_LEVELS, minesLayout, minesMult, payoutOf, resolveRound,
  towersLayout, towersMult, type RoundInput, type RoundOutcome, type StepGame, type StepInput, type TowerLevel,
} from "@/lib/games-config";
import { claimNonce, rollOf } from "@/lib/games-fair";
import { createHash, randomBytes } from "node:crypto";
import { maskGrowId } from "@/lib/mask";
import { netLoss24h } from "@/lib/games";
import { EscrowGone, applyLockMoves, escrowStake, flushLockDeltas, inWorld, returnEscrow, useEscrow } from "@/lib/lock-sync";

/**
 * CHANCE GAMES - playing rounds against the database (the page calls these
 * through src/lib/games-actions.ts, the test through scripts/test-games.ts).
 *
 * Every write is one transaction: stake, nonce, payout and the round row move
 * together or not at all. Mines and Towers rounds stay ACTIVE between picks;
 * their board comes from the round's roll when it starts, is kept server side
 * in `state` and is only sent to the page once the round is over. Each pick or
 * cash out is a compare-and-set on (status ACTIVE, safe picks so far), so two
 * clicks at once cannot both count.
 */

export class LimitAbort extends Error {
  constructor(public readonly left: number) {
    super("games:limit");
  }
}
export class StepAbort extends Error {
  constructor(public readonly why: "active" | "none" | "picked" | "early" | "busy" | "world") {
    super(`games:${why}`);
  }
}

export type PlayedRound = { outcome: RoundOutcome; nonce: number; serverSeedHash: string; clientSeed: string; at: string };

export const stakeOf = (input: RoundInput) =>
  input.game === "CASE" ? casePriceOf(input.caseId) : input.bet;

async function checkLimit(tx: Prisma.TransactionClient, userId: string, stake: number, limit: number) {
  const net = await netLoss24h(tx, userId);
  if (net + stake > limit) throw new LimitAbort(Math.max(0, limit - net));
  return net;
}

/**
 * ONE LOCK WALLET (src/lib/lock-sync.ts): the game's latest backpack changes come in first; a player
 * who is in a world pays the stake from the backpack before the round (so the same locks cannot be
 * traded away in the game meanwhile). The round then spends the website balance without a second
 * LockDelta and marks the escrow used in its own transaction; a round that does not happen gives
 * the locks back (an unclear end is settled by the 5-second job).
 */
/** The part of a stake taken from the backpack before the round (the rest comes from the World Lock Bank). */
type Escrowed = { ref: string; amount: number };

async function withStake<T>(
  userId: string, growId: string, stake: number, dailyLimit: number,
  run: (escrow: Escrowed | null) => Promise<T>,
): Promise<T> {
  await applyLockMoves(growId).catch(() => 0);
  // The backpack pays first; when it runs out the World Lock Bank pays the rest (src/lib/lock-bank.ts)
  const purse = await db.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
  const wallet = purse?.worldLocks ?? 0;
  if (stake > 0 && wallet + (purse?.lockBank ?? 0) < stake) throw new LedgerAbort("insufficient");
  const fromWallet = Math.min(wallet, stake);
  let escrow: Escrowed | null = null;
  if (growId && fromWallet > 0 && (await inWorld(growId))) {
    const net = await netLoss24h(db, userId);
    if (net + stake > dailyLimit) throw new LimitAbort(Math.max(0, dailyLimit - net));
    const esc = await escrowStake(growId, fromWallet);
    if (esc.state === "short") throw new LedgerAbort("insufficient");
    if (esc.state !== "taken") throw new StepAbort("world");
    escrow = { ref: esc.ref, amount: fromWallet };
  }
  try {
    const out = await run(escrow);
    if (escrow && out && typeof out === "object" && "ok" in out && (out as { ok: boolean }).ok === false) await returnEscrow(escrow.ref);
    return out;
  } catch (err) {
    if (escrow && !(err instanceof EscrowGone)) await returnEscrow(escrow.ref).catch(() => undefined);
    throw err instanceof EscrowGone ? new StepAbort("world") : err;
  } finally {
    void flushLockDeltas().catch(() => 0);
  }
}

/**
 * The stake leaves the website balance: synced to the backpack, or already taken from it (escrow);
 * what the backpack does not cover comes from the World Lock Bank.
 */
async function payStake(tx: Prisma.TransactionClient, userId: string, stake: number, escrow: Escrowed | null) {
  if (escrow) {
    await spend(tx, userId, "worldLocks", escrow.amount, { sync: false });
    await useEscrow(tx, escrow.ref);
    await bankSpend(tx, userId, stake - escrow.amount);
    return;
  }
  const user = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
  const fromWallet = Math.min(user?.worldLocks ?? 0, stake);
  await spend(tx, userId, "worldLocks", fromWallet);
  await bankSpend(tx, userId, stake - fromWallet);
}

/** Instant rounds (several only for cases opened together): one transaction for all of them. */
export function playInstant(userId: string, growId: string, inputs: RoundInput[], dailyLimit: number) {
  const total = inputs.reduce((a, i) => a + stakeOf(i), 0);
  return withStake(userId, growId, total, dailyLimit, (escrow) => runLedger(() =>
    db.$transaction(async (tx) => {
      const stake = total;
      const net = await checkLimit(tx, userId, stake, dailyLimit);
      await payStake(tx, userId, stake, escrow);
      // (No "full backpack" refusal any more: what does not fit the backpack goes into the World Lock Bank)
      const rounds: PlayedRound[] = [];
      let paid = 0;
      for (const input of inputs) {
        const seed = await claimNonce(tx, userId);
        if (!seed) throw new LedgerAbort("unavailable");
        const outcome = resolveRound(input, seed.roll);
        await creditWinnings(tx, userId, outcome.payout);
        paid += outcome.payout;
        const row = await tx.gameRound.create({
          data: {
            userId, game: outcome.game, bet: outcome.bet, payout: outcome.payout, choice: outcome.choice, result: outcome.result,
            serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce,
          },
        });
        // An item case's prize: into the delivery outbox with the round, so a won item can't be lost
        if (outcome.item) {
          await tx.delivery.create({ data: {
            growId, itemId: outcome.item.itemId, itemCount: outcome.item.count,
            reason: `OldDice case: ${outcome.item.name}`, ref: `case:${row.id}`,
          } });
        }
        rounds.push({ outcome, nonce: row.nonce, serverSeedHash: row.serverSeedHash, clientSeed: row.clientSeed, at: row.createdAt.toISOString() });
      }
      const fresh = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
      return { rounds, balance: (fresh?.worldLocks ?? 0) + (fresh?.lockBank ?? 0), bank: fresh?.lockBank ?? 0, net24h: net + stake - paid };
    }),
  ).then((res) => {
    // The won items go to the game right away (it puts them into the backpack within a second)
    if (res.ok && res.value.rounds.some((r) => r.outcome.item)) void flushDeliveries().catch(() => undefined);
    return res;
  }));
}

/* ------------------------------------------------------------------ */
/* Mines and Towers                                                    */
/* ------------------------------------------------------------------ */

/** `room`: what was left in the backpack when the round started (wins stop there; older rounds have none). */
type StepState = { picks: number[]; board: number[] | number[][]; room?: number };

/** The most a step round can pay: MAX_WIN, or less where the backpack (200 of each lock) runs out. */
const stepCap = (st: StepState) => Math.min(MAX_WIN, st.room ?? MAX_WIN);

/** What the page sees of a step round. `board` only once it is DONE. */
export type StepView = {
  id: string;
  game: StepGame;
  bet: number;
  choice: string;
  picks: number[];
  /** Multiplier x100 now (0 before the first safe pick) and after the next safe pick */
  mult: number;
  next: number;
  /** Hi-Lo: the cards shown so far, and what a "higher or same" / "lower or same" guess would make the multiplier */
  cards?: number[];
  hi?: number;
  lo?: number;
  status: "ACTIVE" | "DONE";
  payout: number;
  busted: boolean;
  board: number[] | number[][] | null;
  nonce: number;
  serverSeedHash: string;
  clientSeed: string;
  at: string;
};

function multOf(game: StepGame, choice: string, safe: number, st?: StepState) {
  if (game === "HILO") return st ? hiloMult(st.board as number[], st.picks.slice(0, safe)) : 0;
  return game === "MINES" ? minesMult(Number(choice), safe) : towersMult(choice as TowerLevel, safe);
}

/** Every safe pick taken: the round cashes out by itself. */
function maxSafe(game: StepGame, choice: string) {
  return game === "HILO" ? HILO_MAX_STEPS : game === "MINES" ? MINES_TILES - Number(choice) : TOWER_FLOORS;
}

function viewOf(row: {
  id: string; game: string; bet: number; choice: string; result: number; status: string; payout: number; state: string;
  nonce: number; serverSeedHash: string; clientSeed: string; createdAt: Date;
}): StepView {
  const game = row.game as StepGame;
  const st = JSON.parse(row.state || "{}") as StepState;
  const done = row.status !== "ACTIVE";
  const safe = row.result;
  // A mine/bomb is the one pick that does not count as safe.
  const busted = done && (st.picks?.length ?? 0) > safe;
  const hilo = game === "HILO" ? (() => {
    const deck = st.board as number[];
    const made = (st.picks ?? []).slice(0, safe);
    return {
      // The cards dealt so far (and the one that ended it); the whole deck only once it is over
      cards: deck.slice(0, done ? Math.min(13, (st.picks?.length ?? 0) + 1) : safe + 1),
      hi: done ? 0 : hiloNextMult(deck, made, 1),
      lo: done ? 0 : hiloNextMult(deck, made, 0),
    };
  })() : {};
  return {
    id: row.id,
    game,
    bet: row.bet,
    choice: row.choice,
    picks: st.picks ?? [],
    mult: multOf(game, row.choice, safe, st),
    next: game === "HILO" ? 0 : safe < maxSafe(game, row.choice) ? multOf(game, row.choice, safe + 1) : 0,
    ...hilo,
    status: done ? "DONE" : "ACTIVE",
    payout: row.payout,
    busted,
    board: done ? st.board : null,
    nonce: row.nonce,
    serverSeedHash: row.serverSeedHash,
    clientSeed: row.clientSeed,
    at: row.createdAt.toISOString(),
  };
}

export async function activeStep(userId: string): Promise<StepView | null> {
  const row = await db.gameRound.findFirst({ where: { userId, status: "ACTIVE", game: { in: ["MINES", "TOWERS", "HILO"] } }, orderBy: { createdAt: "desc" } });
  return row ? viewOf(row) : null;
}

/** An open round on the player's own seed (Mines/Towers); shared Crash bets use the round's seed and don't count. */
export async function hasActiveStep(userId: string) {
  return (await db.gameRound.count({ where: { userId, status: "ACTIVE", crashRound: null } })) > 0;
}

/** Stakes the bet and fixes the board from the round's roll. One active round at a time. */
export async function startStep(userId: string, growId: string, input: StepInput, dailyLimit: number) {
  if (await db.gameRound.count({ where: { userId, status: "ACTIVE", crashRound: null } })) throw new StepAbort("active");
  return withStake(userId, growId, input.bet, dailyLimit, (escrow) => runLedger(() =>
    db.$transaction(async (tx) => {
      if (await tx.gameRound.count({ where: { userId, status: "ACTIVE", crashRound: null } })) throw new StepAbort("active");
      await checkLimit(tx, userId, input.bet, dailyLimit);
      await payStake(tx, userId, input.bet, escrow);
      const seed = await claimNonce(tx, userId);
      if (!seed) throw new LedgerAbort("unavailable");
      const choice = input.game === "MINES" ? String(input.mines) : input.game === "HILO" ? "HILO" : input.level;
      const board = input.game === "MINES" ? minesLayout(seed.roll, input.mines) : input.game === "HILO" ? hiloDeck(seed.roll) : towersLayout(seed.roll, input.level);
      const row = await tx.gameRound.create({
        data: {
          userId, game: input.game, bet: input.bet, payout: 0, choice, result: 0, status: "ACTIVE",
          state: JSON.stringify({ picks: [], board } satisfies StepState), // @note no `room`: winnings above the backpack go to the bank
          serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce,
        },
      });
      const fresh = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
      return { view: viewOf(row), balance: (fresh?.worldLocks ?? 0) + (fresh?.lockBank ?? 0), bank: fresh?.lockBank ?? 0 };
    }),
  ));
}

/** Ends the round paying `safe` picks' multiplier (inside the caller's transaction). */
async function finish(tx: Prisma.TransactionClient, row: { id: string; userId: string; bet: number; game: string; choice: string; result: number }, safe: number, state: StepState) {
  const payout = Math.min(stepCap(state), payoutOf(row.bet, multOf(row.game as StepGame, row.choice, safe, state)));
  const took = await tx.gameRound.updateMany({
    where: { id: row.id, status: "ACTIVE", result: row.result },
    data: { status: "DONE", result: safe, payout, state: JSON.stringify(state) },
  });
  if (took.count !== 1) throw new StepAbort("busy");
  await creditWinnings(tx, row.userId, payout);
  return payout;
}

/** One pick: a mine/bomb ends the round with nothing, a safe tile raises the multiplier. */
export function pickStep(userId: string, roundId: string, tile: number) {
  return pickStepTx(userId, roundId, tile).finally(() => void flushLockDeltas().catch(() => 0));
}

function pickStepTx(userId: string, roundId: string, tile: number) {
  return runLedger(() =>
    db.$transaction(async (tx) => {
      const row = await tx.gameRound.findFirst({ where: { id: roundId, userId, status: "ACTIVE" } });
      if (!row) throw new StepAbort("none");
      const game = row.game as StepGame;
      const st = JSON.parse(row.state) as StepState;
      const safe = row.result;
      let hit: boolean;
      if (game === "HILO") {
        // tile: 1 = higher or same, 0 = lower or same than the card showing
        if (tile !== 0 && tile !== 1) throw new StepAbort("picked");
        const deck = st.board as number[];
        hit = tile === 1 ? deck[safe + 1] < deck[safe] : deck[safe + 1] > deck[safe];
      } else if (game === "MINES") {
        if (!Number.isInteger(tile) || tile < 0 || tile >= MINES_TILES || st.picks.includes(tile)) throw new StepAbort("picked");
        hit = (st.board as number[]).includes(tile);
      } else {
        const tiles = TOWER_LEVELS[row.choice as TowerLevel].tiles;
        if (!Number.isInteger(tile) || tile < 0 || tile >= tiles) throw new StepAbort("picked");
        hit = (st.board as number[][])[safe].includes(tile);
      }
      const next: StepState = { ...st, picks: [...st.picks, tile] };
      if (hit) {
        const took = await tx.gameRound.updateMany({
          where: { id: row.id, status: "ACTIVE", result: safe },
          data: { status: "DONE", payout: 0, state: JSON.stringify(next) },
        });
        if (took.count !== 1) throw new StepAbort("busy");
      } else {
        const nowSafe = safe + 1;
        const full = nowSafe >= maxSafe(game, row.choice) || payoutOf(row.bet, multOf(game, row.choice, nowSafe, next)) >= stepCap(next);
        if (full) {
          await finish(tx, row, nowSafe, next);
        } else {
          const took = await tx.gameRound.updateMany({
            where: { id: row.id, status: "ACTIVE", result: safe },
            data: { result: nowSafe, state: JSON.stringify(next) },
          });
          if (took.count !== 1) throw new StepAbort("busy");
        }
      }
      const fresh = await tx.gameRound.findUnique({ where: { id: row.id } });
      const user = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
      return { view: viewOf(fresh!), balance: (user?.worldLocks ?? 0) + (user?.lockBank ?? 0), bank: user?.lockBank ?? 0, hit };
    }),
  );
}

/** Takes the current multiplier (at least one safe pick). */
export function cashOutStep(userId: string, roundId: string) {
  return cashOutStepTx(userId, roundId).finally(() => void flushLockDeltas().catch(() => 0));
}

function cashOutStepTx(userId: string, roundId: string) {
  return runLedger(() =>
    db.$transaction(async (tx) => {
      const row = await tx.gameRound.findFirst({ where: { id: roundId, userId, status: "ACTIVE" } });
      if (!row) throw new StepAbort("none");
      if (row.result < 1) throw new StepAbort("early");
      await finish(tx, row, row.result, JSON.parse(row.state) as StepState);
      const fresh = await tx.gameRound.findUnique({ where: { id: row.id } });
      const user = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
      return { view: viewOf(fresh!), balance: (user?.worldLocks ?? 0) + (user?.lockBank ?? 0), bank: user?.lockBank ?? 0 };
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Live Crash (auto cash out off)                                      */
/* ------------------------------------------------------------------ */

/*
  The crash point comes from the round's roll when it starts (the same formula as the instant
  round, so the check box verifies it) and stays server side until the round is over. The round
  row keeps it in `result`, the start time in `state`; `choice` is "M" while flying and "M<x100>"
  once over (the multiplier cashed out at, 0 = crashed). The server's clock decides: a click counts
  at the multiplier the page showed, but never above the server's own and at most CRASH_GRACE_MS
  behind it. Polls end a round whose time ran out: crashed, or cashed out by itself at the cap
  (crashCapOf: 1,000x, lower where the win would pass MAX_WIN, so any bet up to MAX_BET can fly).
*/

type CrashState = { startedAt: number };

/** What the page sees of a live Crash round: the crash point only once it is over. */
export type CrashView = {
  id: string;
  bet: number;
  status: "ACTIVE" | "DONE";
  startedAt: number;
  /** The server's clock when this view was made (the page lines its clock up with it) */
  now: number;
  /** Cashed out at (x100), 0 = not (yet) */
  cashedAt: number;
  point: number | null;
  payout: number;
  nonce: number;
  serverSeedHash: string;
  clientSeed: string;
  at: string;
};

type RoundRow = {
  id: string; userId: string; game: string; bet: number; choice: string; result: number; status: string; payout: number; state: string;
  nonce: number; serverSeedHash: string; clientSeed: string; createdAt: Date;
};

function crashViewOf(row: RoundRow): CrashView {
  const st = JSON.parse(row.state || "{}") as CrashState;
  const done = row.status !== "ACTIVE";
  return {
    id: row.id,
    bet: row.bet,
    status: done ? "DONE" : "ACTIVE",
    startedAt: st.startedAt ?? row.createdAt.getTime(),
    now: Date.now(),
    cashedAt: done ? Number(row.choice.slice(1)) || 0 : 0,
    point: done ? row.result : null,
    payout: row.payout,
    nonce: row.nonce,
    serverSeedHash: row.serverSeedHash,
    clientSeed: row.clientSeed,
    at: row.createdAt.toISOString(),
  };
}

/** Where a flying round stands on the server's clock: still flying, crashed, or at the cap. */
function crashNow(row: RoundRow, at = Date.now()): { m: number; over: "no" | "crashed" | "capped" } {
  const st = JSON.parse(row.state || "{}") as CrashState;
  const m = crashMultAt(at - (st.startedAt ?? row.createdAt.getTime()));
  const cap = crashCapOf(row.bet);
  if (row.result < cap && m > row.result) return { m, over: "crashed" };
  if (row.result >= cap && m >= cap) return { m, over: "capped" };
  return { m, over: "no" };
}

/** Ends a flying round at `cashedAt` (0 = crashed); a compare-and-set, so it ends once. */
async function endCrash(tx: Prisma.TransactionClient, row: RoundRow, cashedAt: number) {
  const payout = cashedAt > 0 ? Math.min(MAX_WIN, payoutOf(row.bet, cashedAt)) : 0;
  const took = await tx.gameRound.updateMany({
    where: { id: row.id, status: "ACTIVE" },
    data: { status: "DONE", choice: `M${cashedAt}`, payout },
  });
  if (took.count !== 1) throw new StepAbort("busy");
  if (payout > 0) await creditWinnings(tx, row.userId, payout);
}

/** Stakes the bet and fixes the crash point. One open round at a time (Mines/Towers included). */
export async function startCrash(userId: string, growId: string, bet: number, dailyLimit: number) {
  if (await db.gameRound.count({ where: { userId, status: "ACTIVE", crashRound: null } })) throw new StepAbort("active");
  return withStake(userId, growId, bet, dailyLimit, (escrow) => runLedger(() =>
    db.$transaction(async (tx) => {
      if (await tx.gameRound.count({ where: { userId, status: "ACTIVE", crashRound: null } })) throw new StepAbort("active");
      await checkLimit(tx, userId, bet, dailyLimit);
      await payStake(tx, userId, bet, escrow);
      const seed = await claimNonce(tx, userId);
      if (!seed) throw new LedgerAbort("unavailable");
      const row = await tx.gameRound.create({
        data: {
          userId, game: "CRASH", bet, payout: 0, choice: "M", result: crashPoint(seed.roll), status: "ACTIVE",
          state: JSON.stringify({ startedAt: Date.now() } satisfies CrashState),
          serverSeedHash: seed.serverSeedHash, clientSeed: seed.clientSeed, nonce: seed.nonce,
        },
      });
      const fresh = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
      return { view: crashViewOf(row), balance: (fresh?.worldLocks ?? 0) + (fresh?.lockBank ?? 0), bank: fresh?.lockBank ?? 0 };
    }),
  ));
}

/** The cash-out click at `claimed` (x100, the multiplier the page showed). */
export function cashOutCrash(userId: string, roundId: string, claimed: number) {
  return runLedger(() =>
    db.$transaction(async (tx) => {
      const row = await tx.gameRound.findFirst({ where: { id: roundId, userId, game: "CRASH" } });
      if (!row) throw new StepAbort("none");
      if (row.status === "ACTIVE") {
        const at = Date.now();
        const st = JSON.parse(row.state || "{}") as CrashState;
        const elapsed = at - (st.startedAt ?? row.createdAt.getTime());
        const serverM = crashMultAt(elapsed);
        const floor = crashMultAt(elapsed - CRASH_GRACE_MS);
        const asked = Number.isFinite(claimed) ? Math.floor(claimed) : serverM;
        const cap = crashCapOf(row.bet);
        const m = Math.min(cap, serverM, Math.max(floor, asked));
        if (m < CRASH_MIN_TARGET) throw new StepAbort("early");
        // Past the crash point: crashed. (At the cap the round cashes out by itself.)
        await endCrash(tx, row, m > row.result ? 0 : m);
      }
      const fresh = await tx.gameRound.findUnique({ where: { id: row.id } });
      const user = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
      return { view: crashViewOf(fresh!), balance: (user?.worldLocks ?? 0) + (user?.lockBank ?? 0), bank: user?.lockBank ?? 0 };
    }),
  ).finally(() => void flushLockDeltas().catch(() => 0));
}

/** A poll while flying: ends the round once its time ran out; the crash point shows only then. */
export async function crashStatus(userId: string, roundId: string) {
  const row = await db.gameRound.findFirst({ where: { id: roundId, userId, game: "CRASH" } });
  if (!row) throw new StepAbort("none");
  if (row.status === "ACTIVE") await settleCrash(row);
  const fresh = await db.gameRound.findUnique({ where: { id: row.id } });
  const user = await db.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
  return { view: crashViewOf(fresh!), balance: (user?.worldLocks ?? 0) + (user?.lockBank ?? 0), bank: user?.lockBank ?? 0 };
}

async function settleCrash(row: RoundRow) {
  const now = crashNow(row);
  if (now.over === "no") return;
  await runLedger(() => db.$transaction((tx) => endCrash(tx, row, now.over === "capped" ? crashCapOf(row.bet) : 0)))
    .catch((err) => { if (!(err instanceof StepAbort)) throw err; }) // @note a cash-out ended it a moment earlier
    .finally(() => void flushLockDeltas().catch(() => 0));
}

/** The open live Crash round (to fly on after a reload), ended first if its time ran out. */
export async function activeCrash(userId: string): Promise<CrashView | null> {
  const row = await db.gameRound.findFirst({ where: { userId, status: "ACTIVE", game: "CRASH" }, orderBy: { createdAt: "desc" } });
  if (!row) return null;
  await settleCrash(row);
  const fresh = await db.gameRound.findUnique({ where: { id: row.id } });
  return fresh && fresh.status === "ACTIVE" ? crashViewOf(fresh) : null;
}

/* ------------------------------------------------------------------ */
/* Shared Crash: one round for everyone                                */
/* ------------------------------------------------------------------ */

/*
  Every player bets in the same round. A round is a row (CrashRound) whose phases follow from its
  times, so no background job is needed: whoever asks first after a round ended settles it and
  opens the next one (the round number is the key, so two at once open it once).

    betting  until bettingEndsAt (CRASH_BETTING_MS after the round opened)
    flying   the multiplier follows crashMultAt(now - bettingEndsAt) until crashAt
    crashed  CRASH_COOLDOWN_MS to show the point, then the next round

  A bet is a GameRound row (game CRASH, crashRound = the round) so the history, the daily loss limit
  and the live feed count it like any round. Auto cash outs are paid the moment the multiplier
  passes them; a hand cash out counts at the multiplier the page showed (at most CRASH_GRACE_MS
  behind the server's clock, never above it). Bets still in when it blows up are lost.
*/

export const CRASH_BETTING_MS = 8000;
export const CRASH_COOLDOWN_MS = 3500;

type SharedRound = { seq: number; seedHash: string; seed: string; point: number; bettingEndsAt: Date; crashAt: Date; settled: boolean; createdAt: Date };

/** The point of a round's seed (capped at 1,000x: the rocket stops there and everyone still in cashes out). */
export function sharedCrashPoint(seed: string) {
  return Math.min(CRASH_MAX_TARGET_SHARED, crashPoint(rollOf(seed, "oldgrowtopia-crash", 0)));
}
const CRASH_MAX_TARGET_SHARED = 100_000;

async function openRound(seq: number): Promise<void> {
  const seed = randomBytes(32).toString("hex");
  const point = sharedCrashPoint(seed);
  const bettingEndsAt = new Date(Date.now() + CRASH_BETTING_MS);
  const flight = Math.round(crashTimeOf(point));
  await db.crashRound.create({
    data: { seq, seed, seedHash: createHash("sha256").update(seed).digest("hex"), point, bettingEndsAt, crashAt: new Date(bettingEndsAt.getTime() + flight) },
  }).catch(() => undefined); // @note someone else opened it a moment earlier
}

/** The current round (opening the next one when the last has cooled down). */
async function currentRound(): Promise<SharedRound> {
  for (let i = 0; i < 3; i++) {
    const last = await db.crashRound.findFirst({ orderBy: { seq: "desc" } });
    if (!last) { await openRound(1); continue; }
    if (Date.now() >= last.crashAt.getTime() + CRASH_COOLDOWN_MS) {
      await settleShared(last);
      await openRound(last.seq + 1);
      continue;
    }
    return last;
  }
  const last = await db.crashRound.findFirst({ orderBy: { seq: "desc" } });
  if (!last) throw new StepAbort("busy");
  return last;
}

type BetRow = RoundRow & { crashRound: number | null };

/** Ends one bet: cashed out at `at` (x100) or lost (0). A compare-and-set: it ends once. */
async function endSharedBet(tx: Prisma.TransactionClient, row: BetRow, round: SharedRound, at: number) {
  const payout = at > 0 ? Math.min(MAX_WIN, payoutOf(row.bet, at)) : 0;
  const took = await tx.gameRound.updateMany({
    where: { id: row.id, status: "ACTIVE" },
    data: { status: "DONE", choice: `S${at}`, result: round.point, payout },
  });
  if (took.count !== 1) return 0;
  if (payout > 0) await creditWinnings(tx, row.userId, payout);
  return payout;
}

const autoOf = (row: { state: string }) => Number((JSON.parse(row.state || "{}") as { auto?: number }).auto) || 0;
/** Where a shared bet cashes out by itself: 1,000x / MAX_WIN (crashCapOf), or lower where the backpack (200 of each lock) runs out. */
function sharedCapOf(row: { bet: number; state: string }) {
  const room = Number((JSON.parse(row.state || "{}") as { room?: number }).room);
  const byRoom = Number.isFinite(room) && room > 0 ? Math.floor((room * 100) / row.bet) : Infinity;
  return Math.max(CRASH_MIN_TARGET, Math.min(crashCapOf(row.bet), byRoom));
}

/** Pays the auto cash outs the multiplier has passed; at the end, everything still in is lost (or cashed at the cap). */
async function settleShared(round: SharedRound) {
  const now = Date.now();
  const flying = now >= round.bettingEndsAt.getTime();
  if (!flying || round.settled) return;
  const over = now >= round.crashAt.getTime();
  const m = over ? round.point : Math.min(round.point, crashMultAt(now - round.bettingEndsAt.getTime()));
  const open = await db.gameRound.findMany({ where: { crashRound: round.seq, status: "ACTIVE" } });
  const due = open.filter((b) => {
    const auto = autoOf(b);
    const cap = sharedCapOf(b);
    return (auto > 0 && auto <= m) || cap <= m || over;
  });
  if (!due.length && !over) return;
  await runLedger(() => db.$transaction(async (tx) => {
    for (const b of due) {
      const auto = autoOf(b);
      const cap = sharedCapOf(b);
      const target = auto > 0 ? Math.min(auto, cap) : cap;
      // Reached its auto target or the cap before the point: cashed there; otherwise lost at the end.
      await endSharedBet(tx, b, round, target <= round.point ? target : 0);
    }
    if (over) await tx.crashRound.updateMany({ where: { seq: round.seq, settled: false }, data: { settled: true } });
  })).finally(() => void flushLockDeltas().catch(() => 0));
}

export type SharedBetView = { name: string; bet: number; auto: number; cashedAt: number; payout: number; status: "IN" | "CASHED" | "LOST"; me: boolean };
export type SharedCrashView = {
  seq: number;
  phase: "BETTING" | "FLYING" | "CRASHED";
  seedHash: string;
  /** Revealed once the round is over */
  seed: string | null;
  point: number | null;
  bettingEndsAt: number;
  now: number;
  bets: SharedBetView[];
  mine: SharedBetView | null;
  balance: number;
  /** The World Lock Bank part of `balance` (the rest is the backpack) */
  bank: number;
  recent: { seq: number; point: number; seed: string; seedHash: string }[];
};

/** Everything the page shows; settles what is due first. */
export async function sharedCrashState(userId: string): Promise<SharedCrashView> {
  let round = await currentRound();
  await settleShared(round);
  round = (await db.crashRound.findUnique({ where: { seq: round.seq } })) ?? round;
  const now = Date.now();
  const phase = now < round.bettingEndsAt.getTime() ? "BETTING" : now < round.crashAt.getTime() ? "FLYING" : "CRASHED";
  const rows = await db.gameRound.findMany({ where: { crashRound: round.seq }, orderBy: { bet: "desc" }, take: 60, include: { user: { select: { growId: true } } } });
  const bets: SharedBetView[] = rows.map((r) => ({
    name: maskGrowId(r.user.growId),
    bet: r.bet,
    auto: autoOf(r),
    cashedAt: r.status === "DONE" ? Number(r.choice.slice(1)) || 0 : 0,
    payout: r.payout,
    status: r.status === "ACTIVE" ? "IN" : r.payout > 0 ? "CASHED" : "LOST",
    me: r.userId === userId,
  }));
  const past = await db.crashRound.findMany({ where: { settled: true }, orderBy: { seq: "desc" }, take: 14 });
  const user = await db.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
  return {
    seq: round.seq,
    phase,
    seedHash: round.seedHash,
    seed: phase === "CRASHED" ? round.seed : null,
    point: phase === "CRASHED" ? round.point : null,
    bettingEndsAt: round.bettingEndsAt.getTime(),
    now,
    bets,
    mine: bets.find((b) => b.me) ?? null,
    balance: (user?.worldLocks ?? 0) + (user?.lockBank ?? 0), bank: user?.lockBank ?? 0,
    recent: past.map((p) => ({ seq: p.seq, point: p.point, seed: p.seed, seedHash: p.seedHash })),
  };
}

/** A bet in the round that is taking bets now; `auto` = auto cash out x100 (0 = by hand). */
export async function placeSharedBet(userId: string, growId: string, bet: number, auto: number, dailyLimit: number) {
  const round = await currentRound();
  if (Date.now() >= round.bettingEndsAt.getTime() - 250) throw new StepAbort("early");
  if (await db.gameRound.count({ where: { crashRound: round.seq, userId } })) throw new StepAbort("active");
  return withStake(userId, growId, bet, dailyLimit, (escrow) => runLedger(() =>
    db.$transaction(async (tx) => {
      if (Date.now() >= round.bettingEndsAt.getTime()) throw new StepAbort("early");
      if (await tx.gameRound.count({ where: { crashRound: round.seq, userId } })) throw new StepAbort("active");
      await checkLimit(tx, userId, bet, dailyLimit);
      await payStake(tx, userId, bet, escrow);
      await tx.gameRound.create({
        data: {
          userId, game: "CRASH", bet, payout: 0, choice: "S", result: 0, status: "ACTIVE", crashRound: round.seq,
          state: JSON.stringify({ auto: auto >= CRASH_MIN_TARGET ? Math.floor(auto) : 0 }),
          serverSeedHash: round.seedHash, clientSeed: "oldgrowtopia-crash", nonce: round.seq,
        },
      });
      const fresh = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
      return { balance: (fresh?.worldLocks ?? 0) + (fresh?.lockBank ?? 0), bank: fresh?.lockBank ?? 0 };
    }),
  ));
}

/** The hand cash out of the player's bet in the flying round. */
export async function cashOutShared(userId: string, claimed: number) {
  const round = await currentRound();
  const res = await runLedger(() => db.$transaction(async (tx) => {
    const row = await tx.gameRound.findFirst({ where: { crashRound: round.seq, userId, status: "ACTIVE" } });
    if (!row) throw new StepAbort("none");
    const at = Date.now();
    const start = round.bettingEndsAt.getTime();
    if (at < start) throw new StepAbort("early");
    const serverM = crashMultAt(at - start);
    const floor = crashMultAt(at - start - CRASH_GRACE_MS);
    const asked = Number.isFinite(claimed) ? Math.floor(claimed) : serverM;
    let m = Math.min(sharedCapOf(row), serverM, Math.max(floor, asked));
    if (m < CRASH_MIN_TARGET) throw new StepAbort("early");
    // An auto target already passed (not paid yet: nobody asked since) counts first.
    const auto = autoOf(row);
    if (auto > 0 && auto <= m) m = auto;
    const cashedAt = m > round.point ? 0 : m;
    const payout = await endSharedBet(tx, row, round, cashedAt);
    const fresh = await tx.user.findUnique({ where: { id: userId }, select: { worldLocks: true, lockBank: true } });
    return { payout, cashedAt, bet: row.bet, balance: (fresh?.worldLocks ?? 0) + (fresh?.lockBank ?? 0), bank: fresh?.lockBank ?? 0 };
  }));
  void flushLockDeltas().catch(() => 0);
  return res;
}

export type FeedRow = { id: string; name: string; game: string; bet: number; payout: number; mult: number; at: string };

/** OldDice's live feed: the latest finished rounds of every player (names partly hidden). */
export async function liveFeed(): Promise<FeedRow[]> {
  const rows = await db.gameRound.findMany({
    where: { status: "DONE" },
    orderBy: { createdAt: "desc" },
    take: 30,
    include: { user: { select: { growId: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    name: maskGrowId(r.user.growId),
    game: r.game,
    bet: r.bet,
    payout: r.payout,
    mult: r.bet > 0 ? Math.round((r.payout * 100) / r.bet) : 0,
    at: r.createdAt.toISOString(),
  }));
}
