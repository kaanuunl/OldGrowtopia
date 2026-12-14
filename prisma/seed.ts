/**
 * Database setup. Runs at every site start (docker/site-entrypoint.sh), so it
 * must never destroy data: it SYNCS the item catalogue - new items are added and
 * catalogue fields (name, category, texture...) updated - while prices, price
 * history, proposals, votes and listings stay exactly as they are.
 *
 * IMPORTANT: This script DOES NOT PRODUCE FAKE DATA.
 *   - Items come from the game's items.dat file: real name, real rarity,
 *     real category, real texture coordinates.
 *   - No price is PRODUCED. Every item starts as "unpriced" (priceWl = 0).
 *     Prices form only through a community vote or a staff member's entry.
 *   - No price history is PRODUCED. The charts fill up as real price changes
 *     are recorded.
 *   - No fake player, world, listing, order or statistic is created.
 *
 * The one exception: an admin account is created so you can manage the system.
 * The password is given through an environment variable, not embedded in the code.
 */
import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";

const db = new PrismaClient();

type CatalogItem = {
  slug: string;
  name: string;
  category: string;
  rarity: number;
  color: string;
  glyph: string;
  description: string;
  itemId?: number;
  textureFile?: string;
  textureX?: number;
  textureY?: number;
};

const catalogPath = path.join(process.cwd(), "prisma", "items.generated.json");
if (!fs.existsSync(catalogPath)) {
  throw new Error("prisma/items.generated.json is missing. Run this first: npm run items:import");
}
const ITEMS: CatalogItem[] = JSON.parse(fs.readFileSync(catalogPath, "utf8"));

/** The image path if public/items/<slug>.png exists, otherwise empty. */
function spriteFor(slug: string) {
  const abs = path.join(process.cwd(), "public", "items", `${slug}.png`);
  return fs.existsSync(abs) ? `/items/${slug}.png` : "";
}

/** Every other item's icon, cut from the game's sheets by scripts/extract-item-icons.py (public/items/id/<itemId>.png). */
function iconFor(itemId: number | undefined) {
  if (itemId == null) return "";
  return fs.existsSync(path.join(process.cwd(), "public", "items", "id", `${itemId}.png`)) ? `/items/id/${itemId}.png` : "";
}

const ADMIN_GROWID = process.env.SEED_ADMIN_GROWID || "SysAdmin";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "";

/**
 * Category names of catalogues imported before 2026-10-03 (Turkish) -> the
 * English names the catalogue uses now. Renamed in place.
 */
const LEGACY_CATEGORIES: Record<string, string> = {
  Tohum: "Seed", Blok: "Block", Sapka: "Hat", Kiyafet: "Clothing", Maske: "Face", Ayak: "Feet",
  Sirt: "Back", Silah: "Weapon", El: "Hand", Kanat: "Wings", Arkaplan: "Background",
  Makine: "Machine", Kilit: "Lock", Boyun: "Neck", Diger: "Other",
};

/** The catalogue fields of an item; prices and market data are not among them. */
function catalogRow(item: CatalogItem) {
  // `tracked` (the hand-picked items with their own sprite) stays as it was; the rest gets the game's icon too
  const own = spriteFor(item.slug);
  const image = own || iconFor(item.itemId);
  return {
    name: item.name,
    // an older catalogue file may still carry the Turkish names
    category: Object.hasOwn(LEGACY_CATEGORIES, item.category) ? LEGACY_CATEGORIES[item.category] : item.category,
    rarity: item.rarity, // real value from items.dat
    image,
    color: item.color,
    glyph: item.glyph,
    description: item.description,
    itemId: item.itemId ?? null,
    textureFile: item.textureFile ?? "",
    textureX: item.textureX ?? 0,
    textureY: item.textureY ?? 0,
    tracked: Boolean(own),
  };
}
type CatalogRow = ReturnType<typeof catalogRow>;
const CATALOG_FIELDS: (keyof CatalogRow)[] = [
  "name", "category", "rarity", "image", "color", "glyph", "description",
  "itemId", "textureFile", "textureX", "textureY", "tracked",
];
/** What staff edit on OldPricer: kept as staff left it on an item with `staffEdited`. */
const STAFF_FIELDS = new Set<keyof CatalogRow>(["name", "category", "rarity", "image", "color", "glyph", "description", "tracked"]);

async function syncCatalog() {
  console.log("-> Syncing the item catalogue (prices, listings and user data are kept)...");

  for (const [from, to] of Object.entries(LEGACY_CATEGORIES)) {
    await db.item.updateMany({ where: { category: from }, data: { category: to } });
  }

  const existing = await db.item.findMany({
    select: {
      id: true, slug: true, name: true, category: true, rarity: true, image: true, color: true, glyph: true,
      description: true, itemId: true, textureFile: true, textureX: true, textureY: true, tracked: true, staffEdited: true,
    },
  });
  const bySlug = new Map(existing.map((row) => [row.slug, row]));
  const inCatalog = new Set(ITEMS.map((item) => item.slug));

  let withSprite = 0;
  const creates: Prisma.ItemCreateManyInput[] = [];
  const updates: { id: number; data: Partial<CatalogRow> }[] = [];
  for (const item of ITEMS) {
    const row = catalogRow(item);
    if (row.tracked) withSprite++;
    const current = bySlug.get(item.slug);
    if (!current) {
      // No price is made up: 0 = not priced yet
      creates.push({ slug: item.slug, ...row, priceWl: 0, change24h: 0, supply: 0, estimated: false, priceSource: "SEED" });
      continue;
    }
    const data: Partial<CatalogRow> = {};
    for (const key of CATALOG_FIELDS) {
      if (current.staffEdited && STAFF_FIELDS.has(key)) continue; // @note staff own these now (OldPricer edit)
      if (current[key] !== row[key]) Object.assign(data, { [key]: row[key] });
    }
    if (Object.keys(data).length > 0) updates.push({ id: current.id, data });
  }

  // Items that left the catalogue go only when no listing, proposal or price history refers to them.
  const staleIds = existing.filter((row) => !inCatalog.has(row.slug) && !row.staffEdited).map((row) => row.id); // @note staff-added items stay
  const { count: removed } = staleIds.length
    ? await db.item.deleteMany({
        where: { id: { in: staleIds }, listings: { none: {} }, proposals: { none: {} }, history: { none: {} } },
      })
    : { count: 0 };

  // itemId is unique: a row holding an id that the catalogue gives to another item releases it first.
  const owner = new Map<number, string>();
  for (const item of ITEMS) if (item.itemId != null) owner.set(item.itemId, item.slug);
  const release = existing
    .filter((row) => row.itemId !== null && owner.has(row.itemId) && owner.get(row.itemId) !== row.slug)
    .map((row) => row.id);
  if (release.length) await db.item.updateMany({ where: { id: { in: release } }, data: { itemId: null } });

  for (let i = 0; i < updates.length; i += 200) {
    await db.$transaction(updates.slice(i, i + 200).map(({ id, data }) => db.item.update({ where: { id }, data })));
  }
  for (let i = 0; i < creates.length; i += 500) {
    await db.item.createMany({ data: creates.slice(i, i + 500) });
    if ((i + 500) % 5000 === 0) console.log(`   ${Math.min(i + 500, creates.length)}/${creates.length}...`);
  }

  console.log(`   catalogue: ${ITEMS.length} items - ${creates.length} added, ${updates.length} updated, ` +
    `${removed} removed, ${staleIds.length - removed} kept (no longer in the catalogue but still referenced)`);
  console.log(`   real sprites: ${withSprite}/${ITEMS.length}`);
}

async function main() {
  await syncCatalog();

  // --- Admin account ---
  const existingAdmin = await db.user.findFirst({ where: { role: { in: ["ADMIN", "DEVELOPER"] } } });
  if (existingAdmin) {
    console.log(`\n-> Admin account already exists: ${existingAdmin.growId}`);
  } else if (!ADMIN_PASSWORD) {
    console.log("\n! Admin account was not created.");
    console.log("  To create it, set a password and run again:");
    console.log("    SEED_ADMIN_GROWID=MyName SEED_ADMIN_PASSWORD=a-strong-password npm run db:seed");
  } else if (ADMIN_PASSWORD.length < 8) {
    console.log("\n! The admin password must be at least 8 characters. Account was not created.");
  } else {
    await db.user.create({
      data: {
        growId: ADMIN_GROWID,
        growIdKey: ADMIN_GROWID.toLowerCase(),
        password: await bcrypt.hash(ADMIN_PASSWORD, 12),
        role: "ADMIN",
        plan: "LEGEND",
        oldTokens: 0,
        worldLocks: 0,
      },
    });
    console.log(`\n-> Admin account created: ${ADMIN_GROWID}`);
  }

  const [users, items, priced, worlds] = await Promise.all([
    db.user.count(),
    db.item.count(),
    db.item.count({ where: { priceWl: { gt: 0 } } }),
    db.world.count(),
  ]);

  console.log("\nStatus:");
  console.log(`  items: ${items}  (priced: ${priced})`);
  console.log(`  users: ${users}   worlds: ${worlds}`);
  console.log("\nNo fake data was produced. Prices will form through community voting.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
