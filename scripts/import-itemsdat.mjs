/**
 * Imports all 16,000+ items from the game's items.dat file.
 *
 *   node scripts/import-itemsdat.mjs [path to items.dat]
 *
 * Downloads the latest version from StileDevs/itemsdat-archive by default.
 * Pass a path to use your own server's items.dat file.
 *
 * Merges these sources:
 *   - items.dat        -> real name, rarity, type, clothing slot, texture coordinates (16,148 items)
 *   - wiki catalog     -> real game description and sprite, when available
 *   - prisma/items.ts  -> manually curated realistic prices
 *
 * Result: prisma/items.generated.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ItemsDat } from "grow-items";
import { ITEMS as CURATED } from "../prisma/items.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const spriteFile = path.join(root, "scripts", "sprite-index.json");
const wikiFile = path.join(root, "scripts", "wiki-catalog.json");
const outFile = path.join(root, "prisma", "items.generated.json");
const datPath = process.argv[2];

const DAT_URL =
  "https://raw.githubusercontent.com/StileDevs/itemsdat-archive/main/items-v5.47.dat";

/* ------------------------------------------------------------------ */
/* Category mapping                                                     */
/* ------------------------------------------------------------------ */

/** Clothing slot (bodyPartType) -> category */
const BODY_PART = {
  1: "Hat",
  2: "Clothing",
  3: "Clothing",
  4: "Feet",
  5: "Face",
  6: "Hand",
  7: "Back",
  8: "Hat",
  9: "Neck",
};

/** Name-based categories that take precedence over slot information */
const NAME_RULES = [
  [/\block$/i, "Lock"],
  [/wings?$/i, "Wings"],
  [/\b(seed)$/i, "Seed"],
  [/(background|wallpaper)/i, "Background"],
  [/(pet|leash)\b/i, "Pet"],
  [/(machine|processor|station|generator|provider)/i, "Machine"],
  [/(sword|axe|bow|blade|staff|trident|crossbow|shuriken|scythe|hammer|spear|dagger|gun|cannon)/i, "Weapon"],
];

const PALETTE = [
  "#5cc8ff", "#5ee08a", "#f5c451", "#c084fc", "#ff6f5e",
  "#38bdf8", "#a3e635", "#fb923c", "#f472b6", "#22d3ee",
  "#818cf8", "#facc15", "#4ade80", "#e879f9", "#fca5a5",
];

/** Base price range by category (World Lock). */
const PRICE_BASE = {
  Lock: [2, 400],
  Wings: [15, 900],
  Back: [10, 500],
  Hand: [20, 800],
  Weapon: [20, 700],
  Face: [15, 400],
  Hat: [10, 350],
  Neck: [10, 300],
  Feet: [8, 250],
  Clothing: [5, 200],
  Pet: [40, 1200],
  Machine: [30, 900],
  Background: [1, 40],
  Seed: [1, 60],
  Block: [1, 30],
  Other: [3, 150],
};

/* ------------------------------------------------------------------ */

const slugify = (name) =>
  name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");

function hash01(text, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

function glyphFor(name) {
  const words = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "??";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 3).map((w) => w[0]).join("").toUpperCase();
}

function categoryFor(item) {
  for (const [re, cat] of NAME_RULES) if (re.test(item.name)) return cat;
  const slot = BODY_PART[item.bodyPartType];
  if (slot) return slot;
  if (/seed/i.test(item.name)) return "Seed";
  if (/background/i.test(item.texture ?? "")) return "Background";
  return "Block";
}

/** Price: logarithmic estimate based on the actual game rarity. */
function estimatePrice(name, category, rarity) {
  const [lo, hi] = PRICE_BASE[category] ?? PRICE_BASE.Other;
  const t = Math.min(1, (rarity || 0) / 400);
  const jitter = 0.75 + hash01(name, 13) * 0.6;
  return Math.max(1, Math.round(lo * Math.pow(hi / lo, t) * jitter));
}

function volatilityFor(category, rarity) {
  if (category === "Block" || category === "Background") return 0.012;
  if (rarity > 300) return 0.024;
  if (rarity > 150) return 0.03;
  return 0.04;
}

/* ------------------------------------------------------------------ */

async function loadDat() {
  if (datPath) {
    console.log(`Reading items.dat: ${datPath}`);
    return fs.readFileSync(datPath);
  }
  console.log("Downloading items.dat (StileDevs/itemsdat-archive)...");
  const res = await fetch(DAT_URL, { headers: { "User-Agent": "oldgrowtopia-importer" } });
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const buffer = await loadDat();
const dat = new ItemsDat([...buffer]);
await dat.decode();

const raw = [...dat.meta.items.values()];
console.log(`items.dat v${dat.meta.version}: ${raw.length} records\n`);

// Enrich with wiki descriptions and sprites when available
const sprites = fs.existsSync(spriteFile) ? JSON.parse(fs.readFileSync(spriteFile, "utf8")) : {};
const spriteByNorm = new Map(Object.entries(sprites).map(([n, u]) => [norm(n), u]));

const wiki = fs.existsSync(wikiFile) ? JSON.parse(fs.readFileSync(wikiFile, "utf8")) : {};
const wikiByNorm = new Map(Object.entries(wiki).map(([n, d]) => [norm(n), d]));

const curatedBySlug = new Map(CURATED.map((c) => [c.slug, c]));

const seen = new Set();
const items = [];
let skipped = 0;

for (const it of raw) {
  const name = String(it.name ?? "").trim();

  // Skip empty / placeholder records
  if (!name || /^(blank|null|none)$/i.test(name)) {
    skipped++;
    continue;
  }

  let slug = slugify(name);
  if (!slug) {
    skipped++;
    continue;
  }
  // Seed/block pairs may share a name in items.dat; make slugs unique
  if (seen.has(slug)) slug = `${slug}-${it.id}`;
  seen.add(slug);

  const key = norm(name);
  const category = categoryFor(it);
  const rarity = Number(it.rarity) || 0;
  const spriteUrl = spriteByNorm.get(key) ?? null;
  const wikiData = wikiByNorm.get(key);

  items.push({
    slug,
    name,
    itemId: it.id,
    category,
    rarity,
    priceWl: estimatePrice(name, category, rarity),
    volatility: volatilityFor(category, rarity),
    color: PALETTE[Math.floor(hash01(name, 3) * PALETTE.length)],
    glyph: glyphFor(name),
    description: wikiData?.description || `${name} is an item in Growtopia.`,
    textureFile: String(it.texture ?? ""),
    textureX: Number(it.textureX) || 0,
    textureY: Number(it.textureY) || 0,
    spriteUrl,
    tracked: Boolean(spriteUrl),
    estimated: true,
  });
}

// Manually curated prices take precedence
let overridden = 0;
const merged = items.map((item) => {
  const curated = curatedBySlug.get(item.slug);
  if (!curated) return item;
  overridden++;
  return {
    ...item,
    ...curated,
    itemId: item.itemId,
    textureFile: item.textureFile,
    textureX: item.textureX,
    textureY: item.textureY,
    spriteUrl: item.spriteUrl,
    rarity: item.rarity,
    tracked: true,
    estimated: false,
  };
});

merged.sort((a, b) => b.priceWl - a.priceWl);
fs.writeFileSync(outFile, JSON.stringify(merged, null, 2), "utf8");

const byCat = {};
for (const m of merged) byCat[m.category] = (byCat[m.category] ?? 0) + 1;

console.log(`${merged.length} items written -> prisma/items.generated.json`);
console.log(`  skipped (empty records): ${skipped}`);
console.log(`  manually priced: ${overridden}`);
console.log(`  with wiki descriptions: ${merged.filter((m) => !m.description.endsWith("is an item in Growtopia.")).length}`);
console.log(`  with real sprites: ${merged.filter((m) => m.spriteUrl).length}`);
console.log("\ncategories:");
for (const [c, n] of Object.entries(byCat).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${c.padEnd(16)} ${n}`);
}
