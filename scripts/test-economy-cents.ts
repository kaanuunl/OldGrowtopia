import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import Module from "node:module";
import { randomUUID } from "node:crypto";

const root = process.cwd();
const dir = path.join(root, ".cache/vps-test", `economy-cents-${Date.now()}`);
fs.mkdirSync(dir, { recursive: true });
const dbPath = path.join(dir, "site.db");
new DatabaseSync(dbPath).close();
process.env.DATABASE_URL = `file:${dbPath.replace(/\\/g, "/")}`;
process.env.GAME_DB_HOST = "127.0.0.1";
process.env.GAME_DB_PORT = "1";
process.env.GAME_DB_NAME = "economy_cents_test";
process.env.GAME_DB_USER = "disabled_test_user";
process.env.AUTH_SECRET = randomUUID() + randomUUID();
process.env.CHECKPOINT_DISABLE = "1";
const push = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], { cwd: root, env: process.env, windowsHide: true, encoding: "utf8", timeout: 60000 });
assert.equal(push.status, 0, "Isolated SQLite schema must be prepared");
const original = Module.prototype.require;
// @ts-ignore isolated test permits server-only modules
Module.prototype.require = function (id: string, ...args: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore delegate
  return original.call(this, id, ...args);
};
/* eslint-disable @typescript-eslint/no-require-imports */
const { db, dbReady } = require("../src/lib/db") as typeof import("../src/lib/db");
const { tokenBalance, tokenCents, parseTokens } = require("../src/lib/tokens") as typeof import("../src/lib/tokens");
const { credit, spend, runLedger } = require("../src/lib/ledger") as typeof import("../src/lib/ledger");
const { purchaseCurrency } = require("../src/lib/currency-purchase") as typeof import("../src/lib/currency-purchase");
const { settleCurrencyDeliveries } = require("../src/lib/currency-settlement") as typeof import("../src/lib/currency-settlement");
const { DEFAULT_EXCHANGE_PACKS, customExchangePack, packEffect } = require("../src/lib/exchange-config") as typeof import("../src/lib/exchange-config");
const { DEFAULT_TOKEN_PACKS, EUR_PER_TOKEN, MIN_TOPUP_TOKENS } = require("../src/lib/plans") as typeof import("../src/lib/plans");
const store = require("../src/lib/store-config") as typeof import("../src/lib/store-config");
const checks: string[] = [];
function check(name: string, ok: unknown) { assert(ok, name); checks.push(name); console.log(`[PASS] ${name}`); }

async function main() {
  await dbReady;
  check("1 OT is 1 EUR; minimum top-up is 5", EUR_PER_TOKEN === 1 && MIN_TOPUP_TOKENS === 5);
  check("all top-ups respect minimum and exact EUR rate", DEFAULT_TOKEN_PACKS.every(p => p.tokens >= 5 && p.bonus === 0 && p.priceEur === p.tokens && store.validTokenPack(p)));
  check("below-minimum, bonus and wrong-rate top-ups are refused", !store.validTokenPack({ ...DEFAULT_TOKEN_PACKS[0], tokens: 1, priceEur: 1 }) && !store.validTokenPack({ ...DEFAULT_TOKEN_PACKS[0], bonus: 1 }) && !store.validTokenPack({ ...DEFAULT_TOKEN_PACKS[0], priceEur: 25 }));
  check("all default exchange packs follow the exact rate", DEFAULT_EXCHANGE_PACKS.every(store.validExchangePack));
  check("1 OT buys 1 BGL = 100 DL = 10000 WL", DEFAULT_EXCHANGE_PACKS.find(p => p.kind === "BGL" && p.amount === 1)?.tokens === 1 && packEffect({ kind: "DL", amount: 100 }).worldLocks === 10000);
  check("0.20 OT buys 2000 WL; custom gem amounts are no longer sold", !customExchangePack("GEMS", 0.2) && customExchangePack("WL", 0.2)?.amount === 2000);
  // The gem delivery outbox still pays gem orders (older orders): a gem pack built by hand
  const gemPack = { id: "custom", kind: "GEMS" as const, amount: 4_000_000, tokens: 0.2, enabled: true };
  check("custom 0.37 amount uses the same rate", customExchangePack("WL", parseTokens("0,37"))?.amount === 3700);
  check("sub-cent, exponent, negative and non-finite inputs rejected", ["0.001", "1e2", "-1", "NaN", "", "0.2junk"].every(v => parseTokens(v) === null) && [NaN, Infinity, -1, 0.001].every(v => tokenCents(v) === null));
  check("invalid custom kind and oversized purchases refused", !customExchangePack("BGL", 1) && !customExchangePack("GEMS", 5.01) && !customExchangePack("WL", 100.01) && !customExchangePack("WL", 0));
  check("founder cannot override the fixed rate", !store.validExchangePack({ ...DEFAULT_EXCHANGE_PACKS[0], tokens: 1 }));
  const u = await db.user.create({ data: { growId: "CentsBuyer", growIdKey: "centsbuyer", password: "disabled", oldTokens: 5, tokenQuarters: 1 } });
  const fresh = () => db.user.findUniqueOrThrow({ where: { id: u.id } });
  check("legacy whole tokens and quarters retain exact value", tokenBalance(u) === 5.25);
  const wl = customExchangePack("WL", 0.2)!;
  check("fractional WL purchase succeeds", (await purchaseCurrency(u, wl)).ok);
  check("5.25 minus 0.20 is exactly 5.05, with 2000 WL", tokenBalance(await fresh()) === 5.05 && (await fresh()).worldLocks === 2000);
  await db.$transaction(tx => credit(tx, u.id, "oldTokens", 0.2));
  check("fractional credit restores 5.25 exactly", tokenBalance(await fresh()) === 5.25);
  const rejected = await runLedger(() => db.$transaction(tx => spend(tx, u.id, "oldTokens", 0.001)));
  check("sub-cent payment cannot move money", !rejected.ok && tokenBalance(await fresh()) === 5.25);
  await db.user.update({ where: { id: u.id }, data: { oldTokens: 0, tokenCents: 20, tokenQuarters: 0 } });
  const concurrent = await Promise.all(Array.from({ length: 8 }, () => purchaseCurrency(u, wl)));
  check("eight concurrent purchases can spend 0.20 only once", concurrent.filter(r => r.ok).length === 1 && tokenBalance(await fresh()) === 0 && (await fresh()).worldLocks === 4000);
  const before = await db.delivery.count();
  check("insufficient funds create no gem delivery", !(await purchaseCurrency(u, gemPack)).ok && await db.delivery.count() === before);
  await db.$transaction(tx => credit(tx, u.id, "oldTokens", 0.25));
  check("gems purchase commits without touching MariaDB", (await purchaseCurrency(u, gemPack)).ok && tokenBalance(await fresh()) === 0.05);
  const d = await db.delivery.findFirstOrThrow({ where: { refundUserId: u.id } });
  check("exact refund and gem amount saved with durable outbox", d.gems === 4000000 && d.refundTokenCents === 20 && d.sentAt === null);
  await db.delivery.update({ where: { id: d.id }, data: { sentAt: new Date() } });
  await settleCurrencyDeliveries(async () => null);
  check("game outage does not refund a pending delivery", tokenBalance(await fresh()) === 0.05);
  await Promise.all(Array.from({ length: 4 }, () => settleCurrencyDeliveries(async () => new Map([[d.ref, 2]]))));
  check("rejected gem delivery refunds exactly once", tokenBalance(await fresh()) === 0.25 && await db.activityLog.count({ where: { userId: u.id, message: { contains: "refunded:" } } }) === 1);
  await purchaseCurrency(u, gemPack);
  const success = await db.delivery.findFirstOrThrow({ where: { settledAt: null } });
  await db.delivery.update({ where: { id: success.id }, data: { sentAt: new Date() } });
  await settleCurrencyDeliveries(async () => new Map([[success.ref, 1]]));
  await settleCurrencyDeliveries(async () => new Map([[success.ref, 2]]));
  check("successful delivery cannot subsequently be refunded", tokenBalance(await fresh()) === 0.05);
  await db.user.update({ where: { id: u.id }, data: { oldTokens: 1, tokenCents: 0, tokenQuarters: 0 } });
  for (let i = 0; i < 100; i++) await db.$transaction(tx => spend(tx, u.id, "oldTokens", 0.01));
  check("100 one-cent payments leave exactly zero", tokenBalance(await fresh()) === 0);
  const rolled = await runLedger(() => db.$transaction(async tx => { await credit(tx, u.id, "worldLocks", 100); await spend(tx, u.id, "oldTokens", 0.01); }));
  check("insufficient payment rolls back preceding credit", !rolled.ok && (await fresh()).worldLocks === 4000);
  await store.saveTokenPacks(DEFAULT_TOKEN_PACKS);
  await store.saveExchangePacks(DEFAULT_EXCHANGE_PACKS);
  check("new price lists persist under their versioned keys", await db.appSetting.count({ where: { key: { in: ["store.tokenPacks.eur1", "store.exchangePacks.eur1"] } } }) === 2);
  fs.writeFileSync(path.join(dir, "verified.json"), JSON.stringify({ at: new Date().toISOString(), checks, productionMutated: false }, null, 2));
  console.log(`Economy: ${checks.length} passed; ${dir}`);
}
main().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => db.$disconnect());
