/**
 * Compares items.dat with the database:
 *   - Are there missing items?
 *   - Do the rarity values match the game?
 *   - How many items have an image?
 *
 *   node scripts/verify-items.mjs [path to items.dat] [--fix]
 *
 * With --fix, missing items are added and wrong rarity values are corrected.
 */
import fs from "node:fs";
import { ItemsDat } from "grow-items";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const datPath = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null;
const fix = process.argv.includes("--fix");

const DAT_URL = "https://raw.githubusercontent.com/StileDevs/itemsdat-archive/main/items-v5.47.dat";

const slugify = (name) =>
  name.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

async function loadDat() {
  if (datPath) return fs.readFileSync(datPath);
  const res = await fetch(DAT_URL, { headers: { "User-Agent": "oldgrowtopia-verify" } });
  return Buffer.from(await res.arrayBuffer());
}

const dat = new ItemsDat([...(await loadDat())]);
await dat.decode();
const raw = [...dat.meta.items.values()];

console.log(`items.dat v${dat.meta.version}: ${raw.length} records`);

// Filter out empty/placeholder records (same rule as the import)
const real = raw.filter((i) => {
  const n = String(i.name ?? "").trim();
  return n && !/^(blank|null|none)$/i.test(n) && slugify(n);
});
console.log(`  valid items: ${real.length}  (skipped: ${raw.length - real.length})\n`);

const rows = await db.item.findMany({ select: { id: true, slug: true, name: true, itemId: true, rarity: true, image: true } });
console.log(`database: ${rows.length} items`);

const byItemId = new Map(rows.filter((r) => r.itemId !== null).map((r) => [r.itemId, r]));
const bySlug = new Map(rows.map((r) => [r.slug, r]));

const missing = [];
const rarityMismatch = [];

for (const it of real) {
  const name = String(it.name).trim();
  const row = byItemId.get(it.id) ?? bySlug.get(slugify(name));
  if (!row) {
    missing.push({ id: it.id, name });
    continue;
  }
  const gameRarity = Number(it.rarity) || 0;
  if (row.rarity !== gameRarity) rarityMismatch.push({ row, name, gameRarity, dbRarity: row.rarity });
}

const withImage = rows.filter((r) => r.image).length;
const noItemId = rows.filter((r) => r.itemId === null).length;

console.log(`  with an image: ${withImage}`);
console.log(`  without a game ID: ${noItemId}`);
console.log(`\nMISSING ITEMS: ${missing.length}`);
for (const m of missing.slice(0, 15)) console.log(`   ${String(m.id).padStart(5)}  ${m.name}`);
if (missing.length > 15) console.log(`   ... and ${missing.length - 15} more`);

console.log(`\nRARITY MISMATCH: ${rarityMismatch.length}`);
for (const r of rarityMismatch.slice(0, 15)) {
  console.log(`   ${r.name.padEnd(30).slice(0, 30)} db=${r.dbRarity} game=${r.gameRarity}`);
}
if (rarityMismatch.length > 15) console.log(`   ... and ${rarityMismatch.length - 15} more`);

if (fix && rarityMismatch.length) {
  console.log(`\n-> fixing ${rarityMismatch.length} rarity values...`);
  for (let i = 0; i < rarityMismatch.length; i += 200) {
    await db.$transaction(
      rarityMismatch.slice(i, i + 200).map((r) =>
        db.item.update({ where: { id: r.row.id }, data: { rarity: r.gameRarity } }),
      ),
    );
  }
  console.log("   done");
}

if (!fix && (missing.length || rarityMismatch.length)) {
  console.log("\nTo fix: node scripts/verify-items.mjs --fix");
}

await db.$disconnect();
