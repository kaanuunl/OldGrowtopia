import "server-only";
import type { Prisma } from "@prisma/client";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { gamePool } from "@/lib/game-db";
import { getSetting, setSetting } from "@/lib/site-settings";

/**
 * ONE LOCK WALLET - the website's half (the game's half: server/include/tools/site_bridge.cpp sync_locks).
 *
 * The World/Diamond/Blue Gem Locks in a player's backpack and the website's
 * World Lock balance (`User.worldLocks`) are the same money:
 *
 *   website -> game   every change of the balance made here (src/lib/ledger.ts:
 *                     chance games, market, OldToken exchange) writes a `LockDelta`
 *                     outbox row in the same transaction; it goes to MariaDB
 *                     `lock_sync` (ref unique, so exactly once) and the game
 *                     applies it to the backpack within a second of the player
 *                     being in a world.
 *   game -> website   the game reports every backpack lock change as a
 *                     `lock_moves` row; it is added to the balance here exactly
 *                     once (`LockMoveApplied`). These never write a `LockDelta`
 *                     (that would send the change back).
 *
 * THE MERGE: the game reports the whole backpack once (`peer.lock_synced` =
 * -1), and the website balance a player had before their first synced change
 * goes into the backpack once (`merge:<userId>`). Both sides then hold the sum.
 *
 * A bet placed while the player is in a world is taken from the backpack FIRST
 * (`escrowStake`, a strict row the game answers within a second), so the same
 * locks cannot also be traded away in the game meanwhile.
 */

const pool = gamePool;
const now = () => Math.floor(Date.now() / 1000);

/**
 * The merge, once per player: written in the same transaction as the player's
 * first change of the balance (`before` = the balance just before it), so no
 * change is counted twice. A 0 balance still leaves the marker row (not sent).
 */
async function ensureMerged(tx: Prisma.TransactionClient, userId: string, growId: string, before: number) {
  const ref = `merge:${userId}`;
  if (await tx.lockDelta.findUnique({ where: { ref } })) return;
  const delta = Math.max(0, Math.trunc(before));
  await tx.lockDelta.create({ data: { growId, delta, ref, sentAt: delta === 0 ? new Date() : null } });
}

/**
 * Every change of the World Lock balance comes here (inside the caller's
 * transaction, after the balance moved). `send: false` = the backpack already
 * moved (an escrowed stake): only the merge is checked.
 */
export async function queueLockDelta(tx: Prisma.TransactionClient, userId: string, delta: number, opts: { send?: boolean; ref?: string } = {}) {
  if (!Number.isSafeInteger(delta) || delta === 0) return;
  const user = await tx.user.findUnique({ where: { id: userId }, select: { growId: true, worldLocks: true } });
  if (!user) return;
  await ensureMerged(tx, userId, user.growId, user.worldLocks - delta);
  if (opts.send === false) return;
  await tx.lockDelta.create({ data: { growId: user.growId, delta, ref: opts.ref ?? `ld:${randomUUID()}` } });
}

/** Sends the outbox to the game (`lock_sync`); safe to run any time, rows go exactly once. */
export async function flushLockDeltas(): Promise<number> {
  const rows = await db.lockDelta.findMany({ where: { sentAt: null }, orderBy: { createdAt: "asc" }, take: 300 });
  // A player's merge is always their first change (same millisecond as the next one is possible)
  rows.sort((a, b) => Number(b.ref.startsWith("merge:")) - Number(a.ref.startsWith("merge:")) || a.createdAt.getTime() - b.createdAt.getTime());
  let sent = 0;
  for (const r of rows) {
    try {
      await pool().query(
        "INSERT INTO lock_sync (growid, delta, ref, created_at) SELECT ?, ?, ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM lock_sync WHERE ref = ?)",
        [r.growId, r.delta, r.ref, now(), r.ref],
      );
    } catch (err) {
      if ((err as { code?: string }).code !== "ER_DUP_ENTRY") break; // @note the game database is away: the next run sends them
    }
    await db.lockDelta.update({ where: { id: r.id }, data: { sentAt: new Date() } });
    sent++;
  }
  return sent;
}

type MoveRow = RowDataPacket & { id: number; growid: string; delta: number };

/**
 * Adds the game's backpack changes to the balances (one player, or everyone).
 * A GrowID with no website account is parked (done = 2) and taken in by the
 * one-player call once the account exists (every panel page makes it).
 */
export async function applyLockMoves(growId?: string): Promise<number> {
  let rows: MoveRow[];
  try {
    [rows] = growId
      ? await pool().query<MoveRow[]>("SELECT id, growid, delta FROM lock_moves WHERE growid = ? AND done IN (0, 2) ORDER BY id LIMIT 200", [growId])
      : await pool().query<MoveRow[]>("SELECT id, growid, delta FROM lock_moves WHERE done = 0 ORDER BY id LIMIT 500");
  } catch {
    return 0;
  }
  let applied = 0;
  const users = new Map<string, { id: string; growId: string } | null>();
  for (const row of rows) {
    const moveId = Number(row.id), delta = Math.trunc(Number(row.delta)), gid = String(row.growid);
    if (!Number.isSafeInteger(moveId) || !Number.isSafeInteger(delta)) continue;
    const key = gid.toLowerCase();
    if (!users.has(key)) users.set(key, await db.user.findUnique({ where: { growIdKey: key }, select: { id: true, growId: true } }));
    const user = users.get(key);
    let done = 1;
    if (!user) done = 2;
    else {
      try {
        await db.$transaction(async (tx) => {
          if (await tx.lockMoveApplied.findUnique({ where: { moveId } })) return;
          await tx.lockMoveApplied.create({ data: { moveId, growId: gid, delta } });
          // Straight to the balance (never a LockDelta): the backpack already changed. May go below 0 (a debt).
          const after = await tx.user.update({ where: { id: user.id }, data: { worldLocks: { increment: delta } }, select: { worldLocks: true } });
          await ensureMerged(tx, user.id, user.growId, after.worldLocks - delta);
        });
      } catch {
        continue; // @note try again next run
      }
    }
    try {
      await pool().query("UPDATE lock_moves SET done = ? WHERE id = ? AND done <> 1", [done, moveId]);
    } catch {
      break;
    }
    applied++;
  }
  return applied;
}

/** Once: every website balance goes into the backpack (the game reports the backpack itself). */
export async function mergeSiteBalances(): Promise<void> {
  if ((await getSetting("locks.merged")) === "1") return;
  const users = await db.user.findMany({ where: { worldLocks: { gt: 0 } }, select: { id: true } });
  for (const u of users) {
    await db.$transaction(async (tx) => {
      const fresh = await tx.user.findUnique({ where: { id: u.id }, select: { growId: true, worldLocks: true } });
      if (fresh) await ensureMerged(tx, u.id, fresh.growId, fresh.worldLocks);
    });
  }
  await setSetting("locks.merged", "1");
}

/** In the game and in a world: website changes reach the backpack within a second. */
export async function inWorld(growId: string): Promise<boolean> {
  try {
    const [rows] = await pool().query<(RowDataPacket & { online: number; w: string | null })[]>(
      "SELECT online, current_world AS w FROM peer WHERE growid = ? LIMIT 1",
      [growId],
    );
    return !!rows[0] && Number(rows[0].online) === 1 && !!rows[0].w;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Stakes taken from the backpack                                      */
/* ------------------------------------------------------------------ */

export type Escrow = { state: "taken"; ref: string } | { state: "short" | "unanswered" | "error" };

type SyncRow = RowDataPacket & { result: number; applied: number; applied_at: number };

async function syncRow(ref: string): Promise<SyncRow | null | undefined> {
  try {
    const [rows] = await pool().query<SyncRow[]>("SELECT result, applied, applied_at FROM lock_sync WHERE ref = ? LIMIT 1", [ref]);
    return rows[0] ?? null;
  } catch {
    return undefined; // @note unknown (the game database is away)
  }
}

/** Cancels a stake row the game has not taken yet; true = cancelled (nothing was taken). */
async function cancelStake(ref: string): Promise<boolean | undefined> {
  try {
    const [res] = await pool().query<ResultSetHeader>("UPDATE lock_sync SET applied_at = -1, result = 3 WHERE ref = ? AND applied_at = 0", [ref]);
    return res.affectedRows > 0;
  } catch {
    return undefined;
  }
}

/**
 * Takes a stake from the backpack before the round (strict: all or nothing).
 * "taken": the locks left the backpack; the round spends the website balance
 * with `sync: false` and marks the escrow USED in its own transaction
 * (`useEscrow`), or `returnEscrow` gives the locks back. Anything unclear is
 * left OPEN for the job (`settleEscrows`), which looks at the game's answer.
 */
export async function escrowStake(growId: string, amount: number, waitMs = 6000): Promise<Escrow> {
  const ref = `stake:${randomUUID()}`;
  await db.lockEscrow.create({ data: { ref, growId, amount } });
  try {
    await pool().query("INSERT INTO lock_sync (growid, delta, strict, ref, created_at) VALUES (?, ?, 1, ?, ?)", [growId, -amount, ref, now()]);
  } catch {
    await db.lockEscrow.update({ where: { ref }, data: { state: "VOID" } }).catch(() => undefined);
    return { state: "error" };
  }
  const until = Date.now() + waitMs;
  for (;;) {
    await new Promise((r) => setTimeout(r, 150));
    const row = await syncRow(ref);
    if (row && Number(row.result) === 1 && Number(row.applied) === -amount) return { state: "taken", ref };
    if (row && Number(row.result) === 2) {
      await db.lockEscrow.update({ where: { ref }, data: { state: "VOID" } }).catch(() => undefined);
      return { state: "short" };
    }
    if (Date.now() > until) {
      // The game claims and answers a row in one pass: a row not claimed by now is cancelled.
      if (await cancelStake(ref)) {
        await db.lockEscrow.update({ where: { ref }, data: { state: "VOID" } }).catch(() => undefined);
        return { state: "unanswered" };
      }
      if (Date.now() > until + 4000) return { state: "error" }; // @note stays OPEN: settleEscrows decides
    }
  }
}

export class EscrowGone extends Error {
  constructor() {
    super("escrow:gone");
  }
}

/** Inside the round's transaction: the stake is used (throws if the job already gave it back). */
export async function useEscrow(tx: Prisma.TransactionClient, ref: string) {
  const res = await tx.lockEscrow.updateMany({ where: { ref, state: "OPEN" }, data: { state: "USED" } });
  if (res.count !== 1) throw new EscrowGone();
}

/** The stake goes back to the backpack (the website balance never moved). Exactly once. */
export async function returnEscrow(ref: string) {
  await db.$transaction(async (tx) => {
    const esc = await tx.lockEscrow.findUnique({ where: { ref } });
    if (!esc || esc.state !== "OPEN") return;
    await tx.lockEscrow.update({ where: { ref }, data: { state: "RETURNED" } });
    await tx.lockDelta.create({ data: { growId: esc.growId, delta: esc.amount, ref: `return:${ref}` } });
  });
}

/** OPEN stakes older than a minute: taken by the game -> back to the backpack; never taken -> void. */
export async function settleEscrows(): Promise<number> {
  const old = await db.lockEscrow.findMany({ where: { state: "OPEN", createdAt: { lt: new Date(Date.now() - 60_000) } }, take: 100 });
  let settled = 0;
  for (const esc of old) {
    let row = await syncRow(esc.ref);
    if (row === undefined) break;
    if (row && Number(row.applied_at) === 0) {
      const cancelled = await cancelStake(esc.ref);
      if (cancelled === undefined) break;
      row = cancelled ? null : await syncRow(esc.ref);
      if (row === undefined) break;
    }
    if (row && Number(row.result) === 1 && Number(row.applied) === -esc.amount) await returnEscrow(esc.ref);
    else if (!row || [2, 3].includes(Number(row.result))) await db.lockEscrow.updateMany({ where: { ref: esc.ref, state: "OPEN" }, data: { state: "VOID" } });
    else continue; // @note claimed this very moment: the next run
    settled++;
  }
  return settled;
}

/** The website's 5-second job (src/app/api/cron/bank): merge once, receive, settle stakes, send. */
export async function syncLocks() {
  await mergeSiteBalances().catch(() => undefined);
  const received = await applyLockMoves().catch(() => 0);
  const stakes = await settleEscrows().catch(() => 0);
  const sent = await flushLockDeltas().catch(() => 0);
  return { sent, received, stakes };
}
