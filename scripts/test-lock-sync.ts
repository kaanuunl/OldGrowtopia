/**
 * Verifies the ONE LOCK WALLET, the website's half (src/lib/lock-sync.ts).
 *
 *   npm run test:locks
 *
 * The game is played by this script through its MariaDB tables (the real game
 * half is tested by stage 92 of scripts/test-server-login.mjs): a backpack
 * report is added to the balance exactly once and merges the old balance once,
 * ledger changes go to `lock_sync` in order and exactly once, a report from a
 * GrowID with no account is parked until the account exists, and a bet placed
 * while in a world is taken from the backpack first - taken, refused, not
 * answered, or answered after the page gave up (settled by the job). The test
 * removes its rows.
 */
import { loadEnv } from "./load-env";
loadEnv();

import Module from "node:module";
const originalRequire = Module.prototype.require;
// @ts-ignore - test patch (see scripts/test-game-db.ts)
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate
  return originalRequire.call(this, id, ...rest);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
const { credit, spend } = require("../src/lib/ledger") as typeof import("../src/lib/ledger");
const LS = require("../src/lib/lock-sync") as typeof import("../src/lib/lock-sync");
const P = require("../src/lib/games-play") as typeof import("../src/lib/games-play");
const { gamePool } = require("../src/lib/game-db") as typeof import("../src/lib/game-db");
const { getSetting, setSetting } = require("../src/lib/site-settings") as typeof import("../src/lib/site-settings");

type Row = { [k: string]: unknown };
let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);

async function main() {
  const pool = gamePool();
  const q = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args))[0] as Row[];
  // The game creates these at start; the same definitions here so the test also runs on its own
  await pool.query("CREATE TABLE IF NOT EXISTS lock_sync (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, growid VARCHAR(32) NOT NULL, delta BIGINT NOT NULL, strict TINYINT NOT NULL DEFAULT 0, ref VARCHAR(96) DEFAULT NULL, created_at BIGINT NOT NULL, applied_at BIGINT NOT NULL DEFAULT 0, result TINYINT NOT NULL DEFAULT 0, applied BIGINT NOT NULL DEFAULT 0, UNIQUE KEY lock_sync_ref (ref), INDEX lock_sync_pending (applied_at, growid))");
  await pool.query("CREATE TABLE IF NOT EXISTS lock_moves (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, growid VARCHAR(32) NOT NULL, delta BIGINT NOT NULL, created_at BIGINT NOT NULL, done TINYINT NOT NULL DEFAULT 0, INDEX lock_moves_open (done, growid), INDEX lock_moves_peer (growid, done))");

  const tag = Date.now().toString(36).slice(-6);
  const A = `LsA${tag}`, G = `LsG${tag}`, C = `LsC${tag}`;
  const names = [A, G, C];
  const mkUser = (growId: string, worldLocks: number) =>
    db.user.create({ data: { growId, growIdKey: growId.toLowerCase(), password: "x", worldLocks } });
  const wl = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id }, select: { worldLocks: true } })).worldLocks;
  const report = async (growId: string, delta: number) =>
    Number(((await pool.query("INSERT INTO lock_moves (growid, delta, created_at) VALUES (?, ?, ?)", [growId, delta, now()]))[0] as { insertId: number }).insertId);

  const a = await mkUser(A, 500);
  try {
    console.log("Backpack reports and the merge");
    const m1 = await report(A, 230);
    await Promise.all([LS.applyLockMoves(A), LS.applyLockMoves(A), LS.applyLockMoves()]); // @note three at once (and the site's own job)
    check("the first backpack report is added to the balance once (500 + 230)", (await wl(a.id)) === 730, String(await wl(a.id)));
    const merge = await db.lockDelta.findUnique({ where: { ref: `merge:${a.id}` } });
    check("the old balance goes into the backpack once (merge 500)", merge?.delta === 500, JSON.stringify(merge));
    await pool.query("UPDATE lock_moves SET done = 0 WHERE id = ?", [m1]);
    await LS.applyLockMoves(A);
    check("a report seen again is never counted twice", (await wl(a.id)) === 730 && (await db.lockMoveApplied.count({ where: { moveId: m1 } })) === 1);
    const [moved] = await q("SELECT done FROM lock_moves WHERE id = ?", [m1]);
    check("the report is marked done in the game database", Number(moved?.done) === 1, JSON.stringify(moved));

    console.log("Website changes go to the game");
    await db.$transaction((tx) => credit(tx, a.id, "worldLocks", 100));
    await db.$transaction((tx) => spend(tx, a.id, "worldLocks", 30));
    check("ledger credit and spend move the balance", (await wl(a.id)) === 800);
    await Promise.all([LS.flushLockDeltas(), LS.flushLockDeltas()]);
    await LS.flushLockDeltas();
    const sent = await q("SELECT delta, ref FROM lock_sync WHERE growid = ? ORDER BY id", [A]);
    check("the merge goes first, then every change in order, each exactly once", JSON.stringify(sent.map((r) => Number(r.delta))) === "[500,100,-30]" && String(sent[0]?.ref).startsWith("merge:"), JSON.stringify(sent));
    check("nothing is left unsent", (await db.lockDelta.count({ where: { growId: A, sentAt: null } })) === 0);
    check("one wallet: balance = backpack after the game applies them (730 + 100 - 30 = 230 + 500 + 70)", 230 + 500 + 100 - 30 === (await wl(a.id)));

    console.log("A GrowID with no website account");
    const gm = await report(G, 70);
    await LS.applyLockMoves();
    let parked: Row | undefined;
    for (let i = 0; i < 30; i++) { [parked] = await q("SELECT done FROM lock_moves WHERE id = ?", [gm]); if (Number(parked?.done) === 2) break; await sleep(200); }
    check("its backpack report is parked", Number(parked?.done) === 2, JSON.stringify(parked));
    const g = await mkUser(G, 0);
    await LS.applyLockMoves(G);
    const [taken] = await q("SELECT done FROM lock_moves WHERE id = ?", [gm]);
    check("once the account exists the parked backpack becomes its balance", (await wl(g.id)) === 70 && Number(taken?.done) === 1, `${await wl(g.id)} ${JSON.stringify(taken)}`);
    const gMerge = await db.lockDelta.findUnique({ where: { ref: `merge:${g.id}` } });
    check("an empty old balance leaves only the merge marker (not sent)", gMerge?.delta === 0 && gMerge.sentAt !== null, JSON.stringify(gMerge));

    console.log("The one-time merge of untouched balances");
    const c = await mkUser(C, 300);
    const merged = await getSetting("locks.merged");
    await setSetting("locks.merged", "0");
    await LS.mergeSiteBalances();
    await setSetting("locks.merged", merged ?? "1");
    const cMerge = await db.lockDelta.findUnique({ where: { ref: `merge:${c.id}` } });
    check("a balance with no change yet is sent into the backpack once", cMerge?.delta === 300 && (await wl(c.id)) === 300, JSON.stringify(cMerge));
    await LS.mergeSiteBalances();
    check("the merge is not repeated", (await db.lockDelta.count({ where: { ref: `merge:${c.id}` } })) === 1);

    console.log("Bets while in a world");
    await pool.query("INSERT INTO peer (growid) VALUES (?) ON DUPLICATE KEY UPDATE growid = growid", [A]);
    await pool.query("UPDATE peer SET online = 1, current_world = 'LSWORLD' WHERE growid = ?", [A]);
    check("the player counts as in a world", await LS.inWorld(A));
    /* The game's answer to strict rows, played here */
    const fakeGame = (answer: (delta: number) => { result: number; applied: number }) => {
      let on = true;
      const loop = (async () => {
        while (on) {
          for (const r of await q("SELECT id, delta FROM lock_sync WHERE growid = ? AND strict = 1 AND applied_at = 0", [A])) {
            const ans = answer(Number(r.delta));
            await pool.query("UPDATE lock_sync SET applied_at = ?, result = ?, applied = ? WHERE id = ? AND applied_at = 0", [now(), ans.result, ans.applied, r.id]);
          }
          await sleep(100);
        }
      })();
      return async () => { on = false; await loop; };
    };
    const stakeDeltas = async (since: Date) => (await db.lockDelta.findMany({ where: { growId: A, createdAt: { gte: since } }, orderBy: { createdAt: "asc" } })).map((d) => d.delta);

    let stop = fakeGame((d) => ({ result: 1, applied: d }));
    const t0 = new Date();
    const before = await wl(a.id);
    const flip = await P.playInstant(a.id, A, [{ game: "COINFLIP", bet: 100, side: "WL" }], 1_000_000_000);
    await stop();
    const payout = flip.ok ? flip.value.rounds[0].outcome.payout : -1;
    check("a bet in a world is taken from the backpack first, then played", flip.ok && (await wl(a.id)) === before - 100 + payout, `${before} -> ${await wl(a.id)} payout ${payout}`);
    const flipDeltas = await stakeDeltas(t0);
    check("the stake is not sent to the game a second time; a win is", JSON.stringify(flipDeltas) === JSON.stringify(payout > 0 ? [payout] : []), JSON.stringify(flipDeltas));
    const used = await db.lockEscrow.findMany({ where: { growId: A, createdAt: { gte: t0 } } });
    check("the escrow is marked used with the round", used.length === 1 && used[0].state === "USED", JSON.stringify(used));

    stop = fakeGame(() => ({ result: 2, applied: 0 }));
    const t1 = new Date(), b1 = await wl(a.id);
    const short = await P.playInstant(a.id, A, [{ game: "COINFLIP", bet: 100, side: "WL" }], 1_000_000_000).catch((e) => e);
    await stop();
    check("a bet the backpack can't cover is refused and nothing moves", short?.name === "LedgerAbort" && short.reason === "insufficient" && (await wl(a.id)) === b1 && (await stakeDeltas(t1)).length === 0, String(short));
    check("its escrow is void", (await db.lockEscrow.findMany({ where: { growId: A, createdAt: { gte: t1 } } })).every((e) => e.state === "VOID"));

    const t2 = new Date(), b2 = await wl(a.id);
    const silent = await P.playInstant(a.id, A, [{ game: "COINFLIP", bet: 100, side: "WL" }], 1_000_000_000).catch((e) => e);
    const [cancelled] = await q("SELECT result, applied_at FROM lock_sync WHERE growid = ? AND strict = 1 ORDER BY id DESC LIMIT 1", [A]);
    check("no answer from the game: the bet is cancelled, nothing moves", silent instanceof P.StepAbort && silent.why === "world" && (await wl(a.id)) === b2 &&
      Number(cancelled?.result) === 3 && Number(cancelled?.applied_at) === -1, `${String(silent)} ${JSON.stringify(cancelled)}`);
    check("its escrow is void", (await db.lockEscrow.findMany({ where: { growId: A, createdAt: { gte: t2 } } })).every((e) => e.state === "VOID"));

    stop = fakeGame((d) => ({ result: 1, applied: d }));
    const b3 = await wl(a.id);
    const mines = await P.startStep(a.id, A, { game: "MINES", bet: 50, mines: 3 }, 1_000_000_000);
    await stop();
    check("a Mines round in a world takes its stake from the backpack", mines.ok && (await wl(a.id)) === b3 - 50, `${b3} -> ${await wl(a.id)}`);

    console.log("Stakes left open (a crash, a lost answer)");
    const old = new Date(Date.now() - 120_000);
    const lost = `stake:test-lost-${tag}`, idle = `stake:test-idle-${tag}`;
    await db.lockEscrow.createMany({ data: [{ ref: lost, growId: A, amount: 40, createdAt: old }, { ref: idle, growId: A, amount: 60, createdAt: old }] });
    await pool.query("INSERT INTO lock_sync (growid, delta, strict, ref, created_at, applied_at, result, applied) VALUES (?, -40, 1, ?, ?, ?, 1, -40)", [A, lost, now(), now()]);
    await pool.query("INSERT INTO lock_sync (growid, delta, strict, ref, created_at) VALUES (?, -60, 1, ?, ?)", [A, idle, now()]);
    await Promise.all([LS.settleEscrows(), LS.settleEscrows()]);
    const lostRow = await db.lockEscrow.findUnique({ where: { ref: lost } });
    const back = await db.lockDelta.findMany({ where: { ref: `return:${lost}` } });
    check("a stake the game took but no round used goes back to the backpack, once", lostRow?.state === "RETURNED" && back.length === 1 && back[0].delta === 40, JSON.stringify({ lostRow, back }));
    const idleRow = await db.lockEscrow.findUnique({ where: { ref: idle } });
    const [idleSync] = await q("SELECT result, applied_at FROM lock_sync WHERE ref = ?", [idle]);
    check("a stake the game never took is cancelled and void", idleRow?.state === "VOID" && Number(idleSync?.applied_at) === -1, JSON.stringify({ idleRow, idleSync }));
    const gone = await db.$transaction((tx) => LS.useEscrow(tx, lost)).then(() => null, (e) => e);
    check("a round can't use a stake that was already given back", gone instanceof LS.EscrowGone, String(gone));
    await LS.returnEscrow(lost);
    check("giving a stake back twice returns it once", (await db.lockDelta.count({ where: { ref: `return:${lost}` } })) === 1);
  } finally {
    const users = await db.user.findMany({ where: { growId: { in: names } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await db.gameRound.deleteMany({ where: { userId: { in: ids } } }).catch(() => undefined);
    await db.gameSeed.deleteMany({ where: { userId: { in: ids } } }).catch(() => undefined);
    await db.activityLog.deleteMany({ where: { userId: { in: ids } } }).catch(() => undefined);
    await db.lockEscrow.deleteMany({ where: { growId: { in: names } } });
    await db.lockMoveApplied.deleteMany({ where: { growId: { in: names } } });
    await db.lockDelta.deleteMany({ where: { growId: { in: names } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    for (const n of names) {
      await pool.query("DELETE FROM lock_sync WHERE growid = ?", [n]);
      await pool.query("DELETE FROM lock_moves WHERE growid = ?", [n]);
      await pool.query("DELETE FROM peer WHERE growid = ?", [n]);
    }
    await pool.end();
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
