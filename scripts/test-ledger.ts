/**
 * Verifies the balance ledger holds up against concurrent requests.
 *
 *   npm run test:ledger
 *
 * The old flows were "read first, then write": requests arriving at the
 * same moment could spend the same balance twice, and a pending record could
 * be approved twice and the token loaded twice. This test fires requests AT
 * THE SAME TIME at the real database and checks that the balance never goes
 * negative and the approval goes through only once. The test data is deleted.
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
const { db, dbReady } = require("../src/lib/db") as typeof import("../src/lib/db");
const { spend, credit, decide, runLedger } = require("../src/lib/ledger") as typeof import("../src/lib/ledger");

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  [${ok ? "PASS" : "FAIL"}] ${name}${!ok && detail ? ` -> ${detail}` : ""}`);
}

async function main() {
  await dbReady;
  const suffix = Date.now().toString(36);
  const buyer = await db.user.create({
    data: { growId: `Led${suffix}`, growIdKey: `led${suffix}`, password: "x", oldTokens: 10, worldLocks: 5 },
  });

  try {
    console.log("Concurrent spending (balance 10, 8 requests x 10)");
    const spends = await Promise.all(
      Array.from({ length: 8 }, () =>
        runLedger(() => db.$transaction(async (tx) => spend(tx, buyer.id, "oldTokens", 10))),
      ),
    );
    const ok = spends.filter((r) => r.ok).length;
    const after = await db.user.findUniqueOrThrow({ where: { id: buyer.id } });
    check("only one request went through", ok === 1, `${ok} passed`);
    check("the balance did not go negative", after.oldTokens === 0, String(after.oldTokens));
    check("the others stopped with 'insufficient'", spends.filter((r) => !r.ok && r.reason === "insufficient").length === 7);

    console.log("\nA failed transaction leaves no side effect");
    const rolled = await runLedger(() =>
      db.$transaction(async (tx) => {
        await credit(tx, buyer.id, "worldLocks", 100);
        await spend(tx, buyer.id, "oldTokens", 1); // balance 0 - cancel
      }),
    );
    const afterRoll = await db.user.findUniqueOrThrow({ where: { id: buyer.id } });
    check("was cancelled", !rolled.ok);
    check("the previous step's load was rolled back", afterRoll.worldLocks === 5, String(afterRoll.worldLocks));

    console.log("\nDouble approval (the same load request 6 times at once)");
    const request = await db.topUpRequest.create({
      data: { userId: buyer.id, tokens: 25, amountEur: 125, summary: `ledger-${suffix}` },
    });
    const decisions = await Promise.all(
      Array.from({ length: 6 }, () =>
        runLedger(() =>
          db.$transaction(async (tx) => {
            await decide(() =>
              tx.topUpRequest.updateMany({ where: { id: request.id, status: "PENDING" }, data: { status: "APPROVED" } }),
            );
            await credit(tx, buyer.id, "oldTokens", 25);
          }),
        ),
      ),
    );
    const credited = await db.user.findUniqueOrThrow({ where: { id: buyer.id } });
    check("approval went through only once", decisions.filter((r) => r.ok).length === 1);
    check("the token was loaded once", credited.oldTokens === 25, String(credited.oldTokens));

    console.log("\nInvalid amount");
    const negative = await runLedger(() => db.$transaction(async (tx) => spend(tx, buyer.id, "oldTokens", -5)));
    check("negative spending was rejected", !negative.ok);

    console.log("\nWorld Lock Bank (game moves settled against the website balance)");
    const { lockParts, settleWlBank } = require("../src/lib/wl-bank") as typeof import("../src/lib/wl-bank");
    const { gamePool } = require("../src/lib/game-db") as typeof import("../src/lib/game-db");
    check("lockParts changes 1,980,002 WL into 198 Blue Gem Locks and 2 World Locks",
      JSON.stringify(lockParts(1_980_002)) === JSON.stringify([{ itemId: 7188, count: 198 }, { itemId: 242, count: 2 }]), JSON.stringify(lockParts(1_980_002)));
    const pool = gamePool();
    await pool.query("CREATE TABLE IF NOT EXISTS wl_bank_moves (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, growid VARCHAR(32) NOT NULL, amount BIGINT NOT NULL, created_at BIGINT NOT NULL, result TINYINT NOT NULL DEFAULT 0, INDEX(result), INDEX(growid))");
    const bankStart = (await db.user.findUniqueOrThrow({ where: { id: buyer.id } })).worldLocks;
    const ids: number[] = [];
    for (const amount of [50, -20, -100000]) {
      const [r] = await pool.query("INSERT INTO wl_bank_moves (growid, amount, created_at) VALUES (?, ?, ?)", [buyer.growId.toUpperCase(), amount, Math.floor(Date.now() / 1000)]);
      ids.push(Number((r as { insertId: number }).insertId));
    }
    await Promise.all([settleWlBank(), settleWlBank()]); // @note two at once: every move is settled exactly once
    await settleWlBank();
    const banked = await db.user.findUniqueOrThrow({ where: { id: buyer.id } });
    const [moves] = await pool.query(`SELECT id, result FROM wl_bank_moves WHERE id IN (${ids.join(",")}) ORDER BY id`);
    const results = (moves as { result: number }[]).map((m) => Number(m.result));
    check("a deposit is credited and a withdrawal spent, exactly once", banked.worldLocks === bankStart + 50 - 20, `${bankStart} -> ${banked.worldLocks}`);
    check("a withdrawal larger than the balance is refused", JSON.stringify(results) === "[1,1,2]", JSON.stringify(results));
    const out = await db.delivery.findMany({ where: { ref: { startsWith: `wlbank:${ids[1]}:out` } } });
    check("the withdrawn locks go to the game through the outbox", out.length === 1 && out[0].itemId === 242 && out[0].itemCount === 20, JSON.stringify(out));
    await pool.query(`DELETE FROM wl_bank_moves WHERE id IN (${ids.join(",")})`);
    await pool.query("DELETE FROM grant_queue WHERE ref LIKE ?", [`wlbank:${ids[1]}:%`]);
    await db.delivery.deleteMany({ where: { ref: { startsWith: "wlbank:" }, growId: { in: [buyer.growId, buyer.growId.toUpperCase()] } } });
    await db.wlBankMove.deleteMany({ where: { moveId: { in: ids } } });
    await db.activityLog.deleteMany({ where: { userId: buyer.id } });
  } finally {
    await db.topUpRequest.deleteMany({ where: { userId: buyer.id } });
    await db.user.delete({ where: { id: buyer.id } });
    await db.$disconnect();
  }

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

void main();
