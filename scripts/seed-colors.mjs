/**
 * Writes scripts/seed-colors.json: every seed's look from items.dat - {id: [seedBase, seedOverlay,
 * seedColor, seedOverlayColor]} - for scripts/make-seed-icons.py (the game draws a seed from
 * game/seed.rttex: a base shape and an overlay pattern, each tinted; colours are 0xBBGGRRAA).
 *
 *   node scripts/seed-colors.mjs [server/items.dat]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ItemsDat } from "grow-items";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dat = new ItemsDat([...fs.readFileSync(process.argv[2] ?? path.join(root, "server", "items.dat"))]);
await dat.decode();
const out = {};
for (const it of dat.meta.items.values()) {
  if (it.id % 2 !== 1) continue; // @note seeds are the odd ids
  out[it.id] = [it.seedBase, it.seedOverlay, it.seedColor >>> 0, it.seedOverlayColor >>> 0];
}
fs.writeFileSync(path.join(root, "scripts", "seed-colors.json"), JSON.stringify(out));
console.log(`${Object.keys(out).length} seeds`);
