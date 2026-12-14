/** Read-only check: game items.dat rarity versus the site's item catalog. */
import { readFileSync } from "node:fs";
import { ItemsDat } from "grow-items";
import { PrismaClient } from "@prisma/client";
import mysql from "mysql2/promise";
import { loadEnv } from "./load-env";
loadEnv();
const dat = new ItemsDat([...readFileSync(process.argv[2] ?? "server/items.dat")]);
await dat.decode();
const items = new Map([...dat.meta.items.values()].map((it) => [Number(it.id), it]));
const db = new PrismaClient();
const game = await mysql.createConnection({
  host: process.env.GAME_DB_HOST ?? "127.0.0.1", user: process.env.GAME_DB_USER ?? "root",
  password: process.env.GAME_DB_PASSWORD ?? "", database: process.env.GAME_DB_NAME ?? "oldgrowtopia",
});
try {
  const catalog = await db.item.findMany({ where: { itemId: { not: null } }, select: { itemId: true, rarity: true } });
  const mismatches = catalog.filter((it) => Number(items.get(it.itemId)?.rarity) !== it.rarity);
  const [players] = await game.query("SELECT inventory FROM peer");
  let invalidStacks = 0, invalidBlobs = 0;
  for (const player of players) {
    const b = Buffer.from(player.inventory ?? []);
    if (b.length < 6) { invalidBlobs++; continue; }
    const n = b.readInt16LE(4);
    if (n < 0 || 6 + n * 4 > b.length) { invalidBlobs++; continue; }
    const ids = new Set();
    for (let i = 0; i < n; i++) {
      const id = b.readInt16LE(6 + i * 4), count = b.readInt16LE(8 + i * 4);
      if (!items.has(id) || count < 1 || count > 200 || ids.has(id)) invalidStacks++;
      ids.add(id);
    }
  }
  console.log(JSON.stringify({ catalogItems: catalog.length, rarityMismatches: mismatches.length,
    invalidInventoryBlobs: invalidBlobs, invalidInventoryStacks: invalidStacks }));
  if (mismatches.length) console.log("Mismatched item IDs:", mismatches.map((it) => it.itemId).join(","));
  process.exitCode = mismatches.length || invalidBlobs || invalidStacks ? 1 : 0;
} finally { await db.$disconnect(); await game.end(); }
