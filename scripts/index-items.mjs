/**
 * Lists ALL item pages on the Growtopia Wiki.
 *
 *   node scripts/index-items.mjs
 *
 * All pages that use the "Template:Item" template are fetched - this is the
 * canonical list of item pages on the wiki. Result: scripts/item-index.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(root, "scripts", "item-index.json");

const API = "https://growtopia.fandom.com/api.php";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";

/** Filters out helper pages that use the template but are not item pages. */
const SKIP = /^(Template:|Category:|User:|File:|Growtopia Wiki|List of|Update|Sandbox)/i;

const names = new Set();
let cursor;
let pages = 0;

console.log("Scanning wiki item pages (those using Template:Item)...");

while (true) {
  const params = new URLSearchParams({
    action: "query",
    list: "embeddedin",
    eititle: "Template:Item",
    einamespace: "0",
    eilimit: "500",
    format: "json",
  });
  if (cursor) params.set("eicontinue", cursor);

  const res = await fetch(`${API}?${params}`, { headers: { "User-Agent": UA } });
  if (!res.ok) {
    console.error(`  API error ${res.status}`);
    break;
  }

  const data = await res.json();
  for (const p of data?.query?.embeddedin ?? []) {
    if (!SKIP.test(p.title)) names.add(p.title);
  }

  pages++;
  cursor = data?.continue?.eicontinue;
  if (pages % 5 === 0) console.log(`  ${names.size} items found...`);
  if (!cursor) break;

  await new Promise((r) => setTimeout(r, 120));
}

const sorted = [...names].sort((a, b) => a.localeCompare(b));
fs.writeFileSync(outFile, JSON.stringify(sorted, null, 2), "utf8");

console.log(`\nDone. ${sorted.length} item names -> scripts/item-index.json`);
