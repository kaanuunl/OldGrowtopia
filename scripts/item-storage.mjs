/**
 * Writes scripts/item-storage.json: the item ids of every texture storage type other than a single
 * frame (items.dat `storageType`), for scripts/extract-item-icons.py - a tiling block's inventory
 * icon is not its first texture cell.
 *
 *   node scripts/item-storage.mjs [server/items.dat]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ItemsDat } from "grow-items";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dat = new ItemsDat([...fs.readFileSync(process.argv[2] ?? path.join(root, "server", "items.dat"))]);
await dat.decode();
const out = {};
for (const it of dat.meta.items.values()) if (it.storageType !== 1) (out[it.storageType] ??= []).push(it.id);
fs.writeFileSync(path.join(root, "scripts", "item-storage.json"), JSON.stringify(out));
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.length}`).join(", "));
