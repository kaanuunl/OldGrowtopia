/**
 * Verifies buying in-game currency with OldToken and the founder's price list.
 *
 *   npm run test:exchange
 *
 * The default packs follow Growtopia's ladder (2,000 Gems = 1 WL, 100 WL =
 * 1 DL, 100 DL = 1 BGL) at 1 OT = 10,000 WL. The founder can change every price
 * in the database: the list is validated before it is saved, and a
 * damaged setting falls back to the defaults instead of breaking the store.
 * The test restores the settings it touches.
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
const { PrismaClient } = require("@prisma/client") as typeof import("@prisma/client");
const { WL_PER_BGL, WL_PER_DL } = require("../src/lib/format") as typeof import("../src/lib/format");
const config = require("../src/lib/exchange-config") as typeof import("../src/lib/exchange-config");
const plans = require("../src/lib/plans") as typeof import("../src/lib/plans");
const store = require("../src/lib/store-config") as typeof import("../src/lib/store-config");

const db = new PrismaClient();
const { DEFAULT_EXCHANGE_PACKS: PACKS, GEMS_PER_WL, WL_PER_TOKEN, packEffect, packValueWl, suggestedTokens } = config;

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

async function main() {
  console.log(`Ladder: ${GEMS_PER_WL} Gems = 1 WL, ${WL_PER_DL} WL = 1 DL, ${WL_PER_BGL / WL_PER_DL} DL = 1 BGL; anchor 1 OT = ${WL_PER_TOKEN} WL\n`);

  console.log("Default packs");
  check("There are at least five packs", PACKS.length >= 5, String(PACKS.length));
  check("Pack IDs are unique", new Set(PACKS.map((p) => p.id)).size === PACKS.length);
  check("Every lock kind is on sale; gems are not (they come with the store packs)", ["WL", "DL", "BGL"].every((k) => PACKS.some((p) => p.kind === k && config.isSoldKind(p.kind))) && !config.isSoldKind("GEMS"));
  check("Every default pack passes validation", PACKS.every(store.validExchangePack));
  for (const pack of PACKS) {
    check(`${pack.id}: ${pack.amount} ${pack.kind} -> ${pack.tokens} OT follows the ladder`,
      pack.tokens === suggestedTokens(pack.kind, pack.amount), `expected ${suggestedTokens(pack.kind, pack.amount)}`);
  }
  check("2,000 Gems are worth 1 WL", packValueWl("GEMS", 2_000) === 1);
  check("1 DL = 100 WL", packEffect({ kind: "DL", amount: 1 }).worldLocks === WL_PER_DL);
  check("1 BGL = 10,000 WL", packEffect({ kind: "BGL", amount: 1 }).worldLocks === WL_PER_BGL);
  check("1 BGL costs 1 OT by default", PACKS.find((p) => p.kind === "BGL" && p.amount === 1)?.tokens === 1);
  for (const pack of PACKS) {
    const e = packEffect(pack);
    check(`${pack.id}: gives either WL or Gems`, (e.worldLocks > 0) !== (e.gems > 0), `WL=${e.worldLocks} Gem=${e.gems}`);
  }

  console.log("\nValidation rejects bad rows");
  const good = { id: "wl-100", kind: "WL", amount: 100, tokens: 0.01, enabled: true };
  check("A valid row passes", store.validExchangePack(good));
  check("Unknown kind", !store.validExchangePack({ ...good, kind: "OT" }));
  check("Zero price", !store.validExchangePack({ ...good, tokens: 0 }));
  check("Sub-cent price", !store.validExchangePack({ ...good, tokens: 0.001 }));
  check("Gems above the game's limit", !store.validExchangePack({ ...good, kind: "GEMS", amount: 2_000_000_000 }));
  check("Id with spaces", !store.validExchangePack({ ...good, id: "wl 5" }));
  check("Missing enabled flag", !store.validExchangePack({ id: "x", kind: "WL", amount: 1, tokens: 1 }));
  const tokenGood = { id: "pack-5", tokens: 5, bonus: 0, priceEur: 5, enabled: true };
  check("Token pack 5 EUR passes", store.validTokenPack(tokenGood));
  check("Token pack with a third decimal", !store.validTokenPack({ ...tokenGood, priceEur: 4.999 }));
  check("Token pack with a negative bonus", !store.validTokenPack({ ...tokenGood, bonus: -1 }));
  check("Token pack for free", !store.validTokenPack({ ...tokenGood, priceEur: 0 }));
  check("Default token packs pass", plans.DEFAULT_TOKEN_PACKS.every(store.validTokenPack));

  console.log("\nThe founder's list is saved, read and guarded");
  const keys = ["store.exchangePacks.eur1", "store.tokenPacks.eur1"];
  const before = await db.appSetting.findMany({ where: { key: { in: keys } } });
  try {
    const custom = [{ id: "dl-1", kind: "DL" as const, amount: 1, tokens: 0.01, enabled: true }, { id: "bgl-1", kind: "BGL" as const, amount: 1, tokens: 1, enabled: false }];
    check("A valid list is saved", await store.saveExchangePacks(custom));
    const read = await store.getExchangePacks();
    check("The saved list is read back", JSON.stringify(read) === JSON.stringify(custom), JSON.stringify(read));
    check("An enabled pack can be bought", (await store.findExchangePack("dl-1"))?.tokens === 0.01);
    check("A disabled pack cannot be bought", (await store.findExchangePack("bgl-1")) === undefined);
    check("An unknown pack cannot be bought", (await store.findExchangePack("no-such-pack")) === undefined);
    check("A duplicate id is refused", !(await store.saveExchangePacks([custom[0], custom[0]])));
    check("A too long list is refused", !(await store.saveExchangePacks(Array.from({ length: 25 }, (_, i) => ({ ...custom[0], id: `wl-${i}` })))));
    await db.appSetting.update({ where: { key: "store.exchangePacks.eur1" }, data: { value: "{damaged" } });
    check("A damaged setting falls back to the defaults", JSON.stringify(await store.getExchangePacks()) === JSON.stringify(PACKS));

    const tokenList = [{ id: "pack-25", tokens: 25, bonus: 0, priceEur: 25, enabled: true }];
    check("A token pack list is saved", await store.saveTokenPacks(tokenList));
    check("The token pack is sold", (await store.findTokenPack("pack-25"))?.priceEur === 25);
    check("A removed token pack is no longer sold", (await store.findTokenPack("pack-1")) === undefined);
  } finally {
    await db.appSetting.deleteMany({ where: { key: { in: keys } } });
    for (const row of before) await db.appSetting.create({ data: row });
  }
  check("Settings restored", (await db.appSetting.count({ where: { key: { in: keys } } })) === before.length);

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  await db.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error(error);
  await db.$disconnect();
  process.exit(1);
});
