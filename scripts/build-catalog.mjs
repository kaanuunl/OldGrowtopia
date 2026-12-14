/**
 * Builds the full item catalog from the Growtopia Wiki.
 *
 *   node scripts/index-sprites.mjs      # sprite index first
 *   node scripts/build-catalog.mjs      # then this
 *
 * For every item in sprite-index.json it pulls from the wiki page
 *   - the real in-game description ({{Item|...}})
 *   - the categories ([[Category:...]])
 * and derives type, rarity and an estimated market value from them.
 *
 * Result: prisma/items.generated.json
 *
 * Hand-priced items (prisma/items.ts) override this file;
 * so curated prices are kept and the rest is estimated.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ITEMS as CURATED } from "../prisma/items.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const spriteFile = path.join(root, "scripts", "sprite-index.json");
const itemFile = path.join(root, "scripts", "item-index.json");
const outFile = path.join(root, "prisma", "items.generated.json");

const API = "https://growtopia.fandom.com/api.php";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";

/* ------------------------------------------------------------------ */
/* Category mapping: wiki category -> group on the site                  */
/* ------------------------------------------------------------------ */

const CATEGORY_RULES = [
  [/^Locks?$/i, "Lock"],
  [/Wings/i, "Wings"],
  [/Back Items?/i, "Back"],
  [/Hand Items?/i, "Hand"],
  [/(Face Items?|Masks?)/i, "Face"],
  [/(Hats?|Hair)/i, "Hat"],
  [/Neck Items?/i, "Neck"],
  [/(Feet Items?|Shoes)/i, "Feet"],
  [/(Shirts?|Pants|Clothes)/i, "Clothing"],
  [/Pets?/i, "Pet"],
  [/(Weather Machines?|Machines?|Providers?)/i, "Machine"],
  [/Backgrounds?/i, "Background"],
  [/(Consumables?|Food)/i, "Tuketilebilir"],
  [/(Seeds?|Farmables?|Trees?)/i, "Seed"],
  [/(Blocks?|Foreground)/i, "Block"],
];

/** Text hints used when guessing the category (from the intro paragraph). */
const TEXT_RULES = [
  [/\block\b/i, "Lock"],
  [/\bwings?\b/i, "Wings"],
  [/\bback item\b/i, "Back"],
  [/\bhand item\b/i, "Hand"],
  [/\b(face item|mask)\b/i, "Face"],
  [/\b(hat|hair item)\b/i, "Hat"],
  [/\bneck item\b/i, "Neck"],
  [/\b(feet item|shoes)\b/i, "Feet"],
  [/\b(shirt|pants|clothing)\b/i, "Clothing"],
  [/\bpet\b/i, "Pet"],
  [/\bbackground\b/i, "Background"],
  [/\b(consumable|food)\b/i, "Tuketilebilir"],
  [/\b(seed|tree|farmable)\b/i, "Seed"],
  [/\bblock\b/i, "Block"],
];

/** Base price range per category (in World Locks). */
const PRICE_BASE = {
  Lock: [2, 400],
  Wings: [15, 900],
  Back: [10, 500],
  Hand: [20, 800],
  Face: [15, 400],
  Hat: [10, 350],
  Neck: [10, 300],
  Feet: [8, 250],
  Clothing: [5, 200],
  Pet: [40, 1200],
  Machine: [30, 900],
  Background: [1, 40],
  Tuketilebilir: [2, 120],
  Seed: [1, 60],
  Block: [1, 30],
  Other: [3, 150],
};

const PALETTE = [
  "#5cc8ff", "#5ee08a", "#f5c451", "#c084fc", "#ff6f5e",
  "#38bdf8", "#a3e635", "#fb923c", "#f472b6", "#22d3ee",
  "#818cf8", "#facc15", "#4ade80", "#e879f9", "#fca5a5",
];

/* ------------------------------------------------------------------ */

const slugify = (name) =>
  name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Deterministic number (0-1) from the name - looks random but is the same on every run. */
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
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function pickCategory(categories, intro) {
  for (const [re, group] of CATEGORY_RULES) {
    if (categories.some((c) => re.test(c))) return group;
  }
  for (const [re, group] of TEXT_RULES) {
    if (re.test(intro)) return group;
  }
  return "Other";
}

/** Rarity: category + "unsplicable"/event hints + deterministic distribution. */
function estimateRarity(name, categories, category) {
  const r = hash01(name, 7);
  let base = 20 + r * 180;

  if (categories.some((c) => /Unsplicable/i.test(c))) base += 60;
  if (categories.some((c) => /(Legendary|Ancestral|Chandelier of|Anniversary)/i.test(c))) base += 150;
  if (categories.some((c) => /(Event|Week|Season|Anniversary|Halloween|Winterfest|Valentine|St\. Patrick)/i.test(c)))
    base += 40;
  if (category === "Block" || category === "Background" || category === "Seed") base *= 0.25;
  if (category === "Pet") base += 70;

  return Math.max(0, Math.round(base));
}

/** Price: within the category range, log-scaled by rarity. */
function estimatePrice(name, category, rarity) {
  const [lo, hi] = PRICE_BASE[category] ?? PRICE_BASE.Other;
  const t = Math.min(1, rarity / 420); // 0..1
  const jitter = 0.75 + hash01(name, 13) * 0.6; // 0.75 - 1.35
  const value = lo * Math.pow(hi / lo, t) * jitter;
  return Math.max(1, Math.round(value));
}

function volatilityFor(category, rarity) {
  if (category === "Block" || category === "Background") return 0.012;
  if (rarity > 300) return 0.024;
  if (rarity > 150) return 0.03;
  return 0.04;
}

/* ------------------------------------------------------------------ */

async function fetchWikitext(titles) {
  const params = new URLSearchParams({
    action: "query",
    titles: titles.join("|"),
    prop: "revisions",
    rvprop: "content",
    rvslots: "main",
    format: "json",
  });

  const res = await fetch(`${API}?${params}`, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`API ${res.status}`);
  const data = await res.json();

  const out = {};
  for (const page of Object.values(data?.query?.pages ?? {})) {
    const text = page?.revisions?.[0]?.slots?.main?.["*"];
    if (text) out[page.title] = text;
  }
  return out;
}

/** Converts wiki markup to plain text. */
function clean(markup) {
  return markup
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/'''?/g, "")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parsePage(name, text) {
  const categories = [...text.matchAll(/\[\[Category:([^\]|]+)/gi)].map((m) => m[1].trim());

  // In-game description: {{Item|<description>}}
  const itemTpl = /\{\{Item\|([^}]*)\}\}/i.exec(text);
  let description = itemTpl ? clean(itemTpl[1].split("|")[0]) : "";

  // Intro paragraph (for type detection and as a fallback description)
  const introMatch = /^'''.*$|^The '''.*$/m.exec(text);
  const intro = introMatch ? clean(introMatch[0]) : clean(text.slice(0, 400));

  if (!description) description = intro.slice(0, 180);
  if (description.length > 200) description = `${description.slice(0, 197)}...`;

  return { categories, description, intro };
}

/* ------------------------------------------------------------------ */

const sprites = JSON.parse(fs.readFileSync(spriteFile, "utf8"));

// Sprite names and item names may differ in apostrophes / hyphens.
// Match with a normalized key: "Builder's Lock" == "Builders Lock"
const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");
const spriteByNorm = new Map(Object.entries(sprites).map(([name, url]) => [norm(name), url]));

// All item names (7000+). If item-index.json is missing, only those that have a sprite are used.
const names = fs.existsSync(itemFile)
  ? JSON.parse(fs.readFileSync(itemFile, "utf8"))
  : Object.keys(sprites);
const curatedBySlug = new Map(CURATED.map((c) => [c.slug, c]));

console.log(`Fetching wiki info for ${names.length} items...\n`);

const results = [];
const BATCH = 50;

for (let i = 0; i < names.length; i += BATCH) {
  const batch = names.slice(i, i + BATCH);
  let pages = {};
  try {
    pages = await fetchWikitext(batch);
  } catch (err) {
    console.log(`  ! ${i}-${i + BATCH}: ${err.message}`);
  }

  for (const name of batch) {
    const slug = slugify(name);
    const text = pages[name] ?? "";
    const { categories, description, intro } = text
      ? parsePage(name, text)
      : { categories: [], description: "", intro: "" };

    const category = pickCategory(categories, intro);
    const rarity = estimateRarity(name, categories, category);

    results.push({
      slug,
      name,
      category,
      rarity,
      priceWl: estimatePrice(name, category, rarity),
      volatility: volatilityFor(category, rarity),
      color: PALETTE[Math.floor(hash01(name, 3) * PALETTE.length)],
      glyph: glyphFor(name),
      description: description || `${name} is an item in Growtopia.`,
      estimated: true,
      spriteUrl: spriteByNorm.get(norm(name)) ?? null,
      tracked: spriteByNorm.has(norm(name)), // has a real sprite -> the full price history is kept
    });
  }

  if ((i / BATCH) % 10 === 0 || i + BATCH >= names.length) {
    console.log(`  ${Math.min(i + BATCH, names.length)}/${names.length} processed`);
  }
  await new Promise((r) => setTimeout(r, 120));
}

// Hand-priced items override the generated data
let overridden = 0;
const merged = results.map((item) => {
  const curated = curatedBySlug.get(item.slug);
  if (!curated) return item;
  overridden++;
  return { ...curated, estimated: false, tracked: true, spriteUrl: item.spriteUrl ?? spriteByNorm.get(norm(curated.name)) ?? null };
});

// Check that nothing in curated is missing from the index
const seen = new Set(merged.map((m) => m.slug));
for (const c of CURATED) {
  if (!seen.has(c.slug)) merged.push({ ...c, estimated: false, tracked: true, spriteUrl: spriteByNorm.get(norm(c.name)) ?? null });
}

merged.sort((a, b) => b.priceWl - a.priceWl);
fs.writeFileSync(outFile, JSON.stringify(merged, null, 2), "utf8");

const byCat = {};
for (const m of merged) byCat[m.category] = (byCat[m.category] ?? 0) + 1;

console.log(`\n${merged.length} items written -> prisma/items.generated.json`);
console.log(`  hand-priced: ${overridden}   estimated: ${merged.length - overridden}`);
console.log("\ncategories:");
for (const [c, n] of Object.entries(byCat).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${c.padEnd(16)} ${n}`);
}
