import "server-only";
import type { RowDataPacket } from "mysql2/promise";
import { db } from "@/lib/db";
import { bankCredit, bankSpend, credit, LedgerAbort } from "@/lib/ledger";
import { gamePool, setGameGazette } from "@/lib/game-db";
import { flushDeliveries } from "@/lib/market";
import { flushLockDeltas } from "@/lib/lock-sync";
import { mirrorSupporters } from "@/lib/supporter";
import { gazetteText } from "@/lib/updates";

let gazetteWritten = "";
/** The update notes into the in-game gazette (server_control.gazette), whenever they change (and after a game database outage). */
async function mirrorGazette() {
  const text = gazetteText(), staffText = gazetteText(true);
  if (text + staffText === gazetteWritten) return;
  if (await setGameGazette(text, staffText)) gazetteWritten = text + staffText;
}

/**
 * THE WORLD LOCK BANK (User.lockBank, src/lib/lock-bank.ts): the locks that don't fit the backpack's
 * 200 of each. The website manages it, and so does the game (wrench yourself > World Lock Bank),
 * which only writes the request into `wl_bank_moves` (MariaDB); this job settles each move once:
 *
 *   deposit    -> the locks already left the backpack (the lock wallet reports that as a
 *                 `lock_moves` row, src/lib/lock-sync.ts); the bank is credited
 *   withdrawal -> the bank is spent and the wallet credited, which puts the locks into the
 *                 backpack through the lock wallet (refused when the wallet is full)
 *   refused    -> a withdrawal larger than the bank or with a full backpack; a deposit by a
 *                 GrowID with no account gets its locks back
 *
 * Every bank balance is then mirrored into `peer.site_wl` (plus the moves still
 * waiting), which the game's window shows, and the recovery e-mail's state
 * into `peer.email_state` (Secure My Account). `WlBankMove.moveId` is unique: a
 * move settled before a crash is never settled twice.
 */

const WL = 242, DL = 1796, BGL = 7188;

/** `wls` as stacks of Blue Gem Locks, Diamond Locks and World Locks (at most 200 a stack). */
export function lockParts(wls: number): { itemId: number; count: number }[] {
  const out: { itemId: number; count: number }[] = [];
  let left = Math.max(0, Math.trunc(wls));
  for (const [itemId, worth] of [[BGL, 10_000], [DL, 100], [WL, 1]] as const) {
    let n = Math.floor(left / worth);
    left -= n * worth;
    while (n > 0) {
      const count = Math.min(200, n);
      out.push({ itemId, count });
      n -= count;
    }
  }
  return out;
}

type MoveRow = RowDataPacket & { id: number; growid: string; amount: number };

async function deliverLocks(growId: string, wls: number, refPrefix: string, reason: string) {
  const parts = lockParts(wls);
  for (let i = 0; i < parts.length; i++) {
    const ref = `${refPrefix}:${i}`;
    if (await db.delivery.findUnique({ where: { ref } })) continue;
    /* `ref` is unique: a second settler running at the same moment can't deliver twice */
    await db.delivery.create({ data: { growId, itemId: parts[i].itemId, itemCount: parts[i].count, reason, ref } }).catch(() => undefined);
  }
}

export async function settleWlBank(): Promise<{ settled: number; mirrored: number } | null> {
  const pool = gamePool();
  let rows: MoveRow[];
  try {
    [rows] = await pool.query<MoveRow[]>("SELECT id, growid, amount FROM wl_bank_moves WHERE result = 0 ORDER BY id LIMIT 100");
  } catch {
    return null;
  }

  let settled = 0;
  for (const row of rows) {
    const moveId = Number(row.id), amount = Math.trunc(Number(row.amount)), growId = String(row.growid);
    if (!Number.isSafeInteger(moveId) || !Number.isSafeInteger(amount) || amount === 0) continue;
    let result: "DONE" | "REFUSED";
    const earlier = await db.wlBankMove.findUnique({ where: { moveId } });
    if (earlier) result = earlier.result === "DONE" ? "DONE" : "REFUSED";
    else {
      const user = await db.user.findUnique({ where: { growIdKey: growId.toLowerCase() }, select: { id: true, growId: true } });
      result = "DONE";
      if (!user) {
        result = "REFUSED";
        await db.wlBankMove.create({ data: { moveId, growId, amount, result } });
      } else {
        try {
          await db.$transaction(async (tx) => {
            await tx.wlBankMove.create({ data: { moveId, growId, amount, result: "DONE" } });
            if (amount > 0) await bankCredit(tx, user.id, amount);
            else {
              await bankSpend(tx, user.id, -amount);
              await credit(tx, user.id, "worldLocks", -amount); // @note into the backpack through the lock wallet; "full" refuses
            }
            await tx.activityLog.create({
              data: {
                userId: user.id, kind: "WL",
                message: amount > 0 ? `${amount} World Locks deposited into the World Lock Bank in the game` : `${-amount} World Locks withdrawn from the World Lock Bank in the game`,
              },
            });
          });
        } catch (error) {
          if (!(error instanceof LedgerAbort)) continue; // @note the website database hiccuped: try again next round
          result = "REFUSED";
          await db.wlBankMove.create({ data: { moveId, growId, amount, result } }).catch(() => undefined);
        }
      }
    }
    // (A withdrawal reaches the backpack through the lock wallet's LockDelta, not a delivery)
    if (result === "REFUSED" && amount > 0) await deliverLocks(growId, amount, `wlbank:${moveId}:return`, "World Lock Bank deposit returned");
    try {
      await pool.query("UPDATE wl_bank_moves SET result = ? WHERE id = ? AND result = 0", [result === "DONE" ? 1 : 2, moveId]);
      settled++;
    } catch {
      break;
    }
  }
  if (settled) await flushDeliveries().catch(() => undefined);

  if (settled) await flushLockDeltas().catch(() => 0);

  /* The mirror the game's World Lock Bank window shows: the bank plus the moves still waiting */
  let mirrored = 0;
  try {
    const [pending] = await pool.query<(RowDataPacket & { g: string; s: number })[]>(
      "SELECT LOWER(growid) AS g, SUM(amount) AS s FROM wl_bank_moves WHERE result = 0 GROUP BY LOWER(growid)",
    );
    const waiting = new Map(pending.map((p) => [String(p.g), Number(p.s) || 0]));
    const users = await db.user.findMany({ select: { growIdKey: true, lockBank: true } });
    for (let i = 0; i < users.length; i += 200) {
      const chunk = users.slice(i, i + 200);
      const cases = chunk.map(() => "WHEN ? THEN ?").join(" ");
      const params: (string | number)[] = [];
      for (const u of chunk) params.push(u.growIdKey, Math.max(0, u.lockBank + (waiting.get(u.growIdKey) ?? 0)));
      params.push(...chunk.map((u) => u.growIdKey));
      const [res] = await pool.query(
        `UPDATE peer SET site_wl = CASE LOWER(growid) ${cases} ELSE site_wl END WHERE LOWER(growid) IN (${chunk.map(() => "?").join(",")})`,
        params,
      );
      mirrored += Number((res as { affectedRows?: number }).affectedRows ?? 0);
    }
  } catch {
    /* the game database is down: the mirror catches up next round */
  }

  /*
    Secure My Account (the game's pause menu) shows the recovery e-mail's state:
    0 none, 1 not verified, 2 verified, 3 verified with two-step login. Its own
    statement: a game database without the column yet must not stop the bank.
  */
  try {
    const users = await db.user.findMany({ select: { growIdKey: true, email: true, emailVerified: true, otpEnabled: true } });
    for (let i = 0; i < users.length; i += 200) {
      const chunk = users.slice(i, i + 200);
      const params: (string | number)[] = [];
      for (const u of chunk) params.push(u.growIdKey, !u.email ? 0 : !u.emailVerified ? 1 : u.otpEnabled ? 3 : 2);
      params.push(...chunk.map((u) => u.growIdKey));
      await pool.query(
        `UPDATE peer SET email_state = CASE LOWER(growid) ${chunk.map(() => "WHEN ? THEN ?").join(" ")} ELSE email_state END WHERE LOWER(growid) IN (${chunk.map(() => "?").join(",")})`,
        params,
      );
    }
  } catch {
    /* no email_state column yet, or the game database is down */
  }
  await mirrorSupporters(); // @note Supporter / Super Supporter into peer.supporter, once a minute
  await mirrorGazette().catch(() => undefined); // @note the update notes into the in-game gazette
  return { settled, mirrored };
}
