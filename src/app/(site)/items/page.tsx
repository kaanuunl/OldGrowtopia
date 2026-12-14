import type { Metadata } from "next";
import { timeAgo } from "@/lib/datetime";
import Link from "next/link";
import { permanentRedirect } from "next/navigation";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { categoryLabel, getT } from "@/i18n";
import { requireUser } from "@/lib/auth";
import { isStaff } from "@/lib/roles";
import { itemAdminLabels } from "@/i18n/item-admin";
import { parsePrefs, type Prefs } from "@/lib/prefs";
import {bestUnit, inUnit, isUnit, num, rarityMeta, type CurrencyUnit} from "@/lib/format";
import { ChangeBadge, Sparkline } from "@/components/charts";
import { ItemIcon } from "@/components/item-icon";
import { PlanLocked } from "@/components/plan-locked";
import { canSeePrices, historyDaysFor } from "@/lib/membership";
import { Icon } from "@/components/icon";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.items.title, description: t.items.subtitle };
}

export const dynamic = "force-dynamic";

const PER_PAGE = 50;

/** The "all categories" filter value (categories are capitalised names, so it never collides). */
const ALL = "all";

/** Query keys of the old Turkish addresses -> current keys; old links redirect once. */
const LEGACY_KEYS: Record<string, string> = { kategori: "category", sirala: "sort", birim: "unit", sayfa: "page" };

/**
 * Converts the sort name used in settings into the id used in the address bar.
 *
 * The two places name it differently: preferences use the short name
 * (`price`), links carry the direction too (`price-desc`). The conversion
 * lives in one place so that changing one side does not silently break the other.
 */
function sortIdFor(pref: Prefs["sort"]): string {
  switch (pref) {
    case "priceAsc":
      return "price-asc";
    case "change":
      return "change-desc";
    case "changeAsc":
      return "change-asc";
    case "rarity":
      return "rarity-desc";
    case "name":
      return "name";
    default:
      return "price-desc";
  }
}

/** OldPricer lists only items with a picture (owner, 2026-11-22): every item and seed has its game sprite now. */
const HAS_PICTURE = { image: { not: "" } };

/** Category counts rarely change - do not recompute them on every request. */
const getCategoryCounts = unstable_cache(
  async () => db.item.groupBy({ by: ["category"], where: HAS_PICTURE, _count: true, orderBy: { category: "asc" } }),
  ["item-category-counts-pictured"],
  { revalidate: 300, tags: ["items"] },
);

/** The unfiltered total is cached too; the 16,000-row COUNT should not run on every request. */
const getTotalItemCount = unstable_cache(async () => db.item.count({ where: HAS_PICTURE }), ["item-total-count-pictured"], {
  revalidate: 300,
  tags: ["items"],
});

/** Page number strip: 1 … 4 5 [6] 7 8 … 320 */
function pageWindow(page: number, total: number): (number | "...")[] {
  const out: (number | "...")[] = [];
  const push = (n: number | "...") => out.push(n);

  const from = Math.max(2, page - 2);
  const to = Math.min(total - 1, page + 2);

  push(1);
  if (from > 2) push("...");
  for (let i = from; i <= to; i++) push(i);
  if (to < total - 1) push("...");
  if (total > 1) push(total);

  return out;
}

function PageLink({ href, disabled, label }: { href: string; disabled: boolean; label: string }) {
  if (disabled) {
    return (
      <span aria-disabled="true" className="grid min-h-10 min-w-10 place-items-center rounded-lg border px-2.5 font-display text-sm font-semibold transition cursor-not-allowed border-white/6 text-ink-600/60">
        {label}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className="grid min-h-10 min-w-10 place-items-center rounded-lg border px-2.5 font-display text-sm font-semibold transition border-[color:var(--color-rim)] bg-night-900 text-ink-300 hover:border-[#a57a4f] hover:text-ink-100"
    >
      {label}
    </Link>
  );
}

function orderFor(sort: string) {
  switch (sort) {
    case "price-asc":
      return { priceWl: "asc" as const };
    case "change-desc":
      return { change24h: "desc" as const };
    case "change-asc":
      return { change24h: "asc" as const };
    case "rarity-desc":
      return { rarity: "desc" as const };
    case "name":
      return { name: "asc" as const };
    default:
      return { priceWl: "desc" as const };
  }
}

export default async function ItemsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    sort?: string;
    unit?: string;
    page?: string;
    sprite?: string;
  }>;
}) {
  const [t, sp, user] = await Promise.all([getT(), searchParams, requireUser()]);
  if (Object.keys(sp).some((key) => Object.hasOwn(LEGACY_KEYS, key))) {
    const moved = new URLSearchParams();
    for (const [key, value] of Object.entries(sp)) {
      if (typeof value === "string") moved.set(Object.hasOwn(LEGACY_KEYS, key) ? LEGACY_KEYS[key] : key, value);
    }
    permanentRedirect(`/items?${moved.toString()}`);
  }
  if (!canSeePrices(user)) {
    return <PlanLocked title={t.membership.lockedPricesTitle} body={t.membership.lockedPricesBody} cta={t.membership.seePlans} />;
  }
  const q = (sp.q ?? "").trim();

  /*
   * Defaults come from the ACCOUNT.
   *
   * Unit, sort order, page size and the "priced only" choice are saved from
   * the settings page. If the address bar explicitly carries another value,
   * that one wins - so the user can change it for a single visit.
   */
  const prefs = parsePrefs(
    (await db.user.findUnique({ where: { id: user.id }, select: { prefs: true } }))?.prefs,
  );

  const SORTS = [
    { id: "price-desc", label: t.items.sortPriceDesc },
    { id: "price-asc", label: t.items.sortPriceAsc },
    { id: "change-desc", label: t.items.sortChangeDesc },
    { id: "change-asc", label: t.items.sortChangeAsc },
    { id: "rarity-desc", label: t.items.sortRarity },
    { id: "name", label: t.items.sortName },
  ];

  // Categories change slowly; cached for 5 minutes.
  const groups = await getCategoryCounts();
  const CATEGORIES = [ALL, ...groups.map((g) => g.category)];
  const counts = new Map(groups.map((g) => [g.category, g._count]));

  const category = sp.category && CATEGORIES.includes(sp.category) ? sp.category : ALL;
  const sort = sp.sort ?? sortIdFor(prefs.sort);
  const unit: CurrencyUnit | "AUTO" = isUnit(sp.unit) ? sp.unit : prefs.unit;
  const onlySprite = sp.sprite !== undefined ? sp.sprite === "1" : prefs.onlyPriced;
  const perPage = prefs.perPage;

  // The catalogue holds 16,000+ items; it is shown page by page.
  const where = {
    ...HAS_PICTURE,
    ...(category !== ALL ? { category } : {}),
    ...(q ? { name: { contains: q } } : {}),
    ...(onlySprite ? { tracked: true } : {}),
  };

  // With no filter, use the cached total
  const hasFilter = category !== ALL || Boolean(q) || onlySprite;
  const total = hasFilter ? await db.item.count({ where }) : await getTotalItemCount();
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(Number(sp.page) || 1, 1), totalPages);

  const items = await db.item.findMany({
    where,
    orderBy: orderFor(sort),
    skip: (page - 1) * perPage,
    take: perPage,
    // Only the recent history of the items on this page is fetched (never more than the plan opens)
    include: { history: { where: { day: { lt: Math.min(14, historyDaysFor(user)) } }, orderBy: { day: "desc" } } },
  });

  const keep = (patch: Record<string, string>) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (category !== ALL) p.set("category", category);
    if (sort !== sortIdFor(prefs.sort)) p.set("sort", sort);
    if (unit !== prefs.unit) p.set("unit", unit);
    if (onlySprite !== prefs.onlyPriced) p.set("sprite", onlySprite ? "1" : "0");
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const qs = p.toString();
    return qs ? `/items?${qs}` : "/items";
  };

  // Unpriced items show a dash instead of a made-up number.
  const priceOf = (wlPrice: number) =>
    wlPrice > 0 ? inUnit(wlPrice, unit === "AUTO" ? bestUnit(wlPrice) : unit) : "-";
  const lastUpdate = items.reduce<Date | null>(
    (acc, i) => (!acc || i.updatedAt > acc ? i.updatedAt : acc),
    null,
  );

  return (
    <div className="min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-wrap items-center gap-3">
          <h1 className="gt-title text-2xl sm:text-3xl">{t.items.title}</h1>
          {isStaff(user.role) && (
            <Link href="/items/new" className="gt-btn gt-btn-sm">
              {itemAdminLabels(t.locale).addButton}
            </Link>
          )}
        </div>

        <div className="gt-seg">
          {(["AUTO", "WL", "DL", "BGL"] as const).map((u) => (
            <Link
              key={u}
              href={keep({ unit: u === "AUTO" ? "" : u })}
              aria-current={unit === u ? "true" : undefined}
              className="inline-flex items-center gap-1.5"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={u === "WL" ? "/currency/world-lock.png" : u === "DL" ? "/currency/diamond-lock.png" : u === "BGL" ? "/currency/blue-gem-lock.png" : "/nav/prices.png"}
                alt=""
                width={16}
                height={16}
                className="shrink-0 [image-rendering:pixelated]"
              />
              {u}
            </Link>
          ))}
        </div>
      </header>

      {/* Filter */}
      <form className="card mt-7 flex flex-col gap-4 p-4 lg:flex-row lg:items-end">
        {unit !== "AUTO" && <input type="hidden" name="unit" value={unit} />}
        {onlySprite && <input type="hidden" name="sprite" value="1" />}
        <div className="flex-1">
          <label className="label" htmlFor="q">
            {t.common.search}
          </label>
          <input
            id="q"
            name="q"
            defaultValue={q}
            className="field"
            placeholder={t.items.searchPlaceholder}
          />
        </div>
        <div className="lg:w-44">
          <label className="label" htmlFor="category">
            {t.common.category}
          </label>
          <select id="category" name="category" defaultValue={category} className="field">
            {CATEGORIES.map((c) => (
              <option key={c} value={c} className="bg-night-850">
                {c === ALL ? t.common.all : categoryLabel(t, c)}
                {c !== ALL && ` (${counts.get(c) ?? 0})`}
              </option>
            ))}
          </select>
        </div>
        <div className="lg:w-48">
          <label className="label" htmlFor="sort">
            {t.items.sortBy}
          </label>
          <select id="sort" name="sort" defaultValue={sort} className="field">
            {SORTS.map((s) => (
              <option key={s.id} value={s.id} className="bg-night-850">
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-primary lg:w-28">
          {t.common.filter}
        </button>
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-ink-400">
        <span className="chip">{num(total)} {t.common.items}</span>
        <span className="chip">
          {t.items.page} {page} / {num(totalPages)}
        </span>
        <Link
          href={keep({ sprite: onlySprite ? "" : "1", page: "" })}
          className={`chip transition ${
            onlySprite ? "border-grass-400/40 bg-grass-400/10 text-grass-400" : "hover:text-ink-100"
          }`}
        >
          {onlySprite && <Icon name="check" size={12} />}
          {t.items.onlyWithImages}
        </Link>
        {lastUpdate && <span className="chip">{t.items.lastUpdate} {timeAgo(lastUpdate, t.locale)}</span>}
        {(q || category !== ALL || onlySprite) && (
          <Link href="/items" className="text-grass-400 hover:underline">
            {t.common.clear}
          </Link>
        )}
      </div>

      {items.length === 0 ? (
        <div className="card mt-6 p-12 text-center">
          <Icon name="search" size={38} className="mx-auto text-ink-600" />
          <p className="mt-3 font-semibold">{t.items.notFound}</p>
          <p className="mt-1 text-sm text-ink-400">{t.items.notFoundHint}</p>
        </div>
      ) : (
        <div className="card mt-5 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="gt-thead">
                <th className="px-5 py-3 font-bold">{t.common.item}</th>
                <th className="px-4 py-3 font-bold">{t.common.category}</th>
                <th className="px-4 py-3 text-right font-bold">{t.common.rarity}</th>
                <th className="px-4 py-3 text-right font-bold">{t.common.price}</th>
                <th className="px-4 py-3 text-right font-bold">{t.items.change24h}</th>
                <th className="px-5 py-3 text-right font-bold">{t.items.trend14d}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              {items.map((item) => {
                const rarity = rarityMeta(item.rarity);
                return (
                  <tr key={item.id} className="group transition hover:bg-white/4">
                    <td className="px-5 py-3">
                      <Link href={`/items/${item.slug}`} className="flex items-center gap-3">
                        <ItemIcon item={item} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold group-hover:text-grass-400">
                            {item.name}
                          </span>
                          <span className="block truncate text-[11px] text-ink-500">
                            {t.items.supply} {num(item.supply)}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-ink-400">{categoryLabel(t, item.category)}</td>
                    <td className="px-4 py-3 text-right">
                      <span className="font-mono text-xs font-bold" style={{ color: rarity.color }}>
                        {item.rarity > 0 ? item.rarity : "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className={`font-mono font-bold ${item.priceWl > 0 ? "" : "text-ink-600"}`}>
                        {priceOf(item.priceWl)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.priceWl > 0 ? <ChangeBadge value={item.change24h} /> : <span className="text-ink-600">-</span>}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end">
                        {item.history.length > 1 ? (
                          <Sparkline values={item.history.map((h) => h.price).reverse()} width={92} height={28} />
                        ) : (
                          <span className="text-[10px] text-ink-600">-</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <nav className="mt-6 flex flex-wrap items-center justify-center gap-1.5" aria-label={t.items.page}>
          <PageLink href={keep({ page: "1" })} disabled={page === 1} label="«" />
          <PageLink href={keep({ page: String(page - 1) })} disabled={page === 1} label="‹" />

          {pageWindow(page, totalPages).map((p, i) =>
            p === "..." ? (
              /* The key depends on position: Math.random() changes on every render,
                 and React would needlessly destroy and rebuild the element. */
              <span key={`gap-${i}`} className="px-2 text-xs text-ink-500">
                …
              </span>
            ) : (
              <Link
                key={p}
                href={keep({ page: String(p) })}
                aria-current={p === page ? "page" : undefined}
                className={`grid min-h-10 min-w-10 place-items-center rounded-lg border px-2.5 font-display text-sm font-semibold transition ${
                  p === page
                    ? "border-[#a57a4f] bg-[#3f8023] text-white"
                    : "border-[color:var(--color-rim)] bg-night-900 text-ink-300 hover:border-[#a57a4f] hover:text-ink-100"
                }`}
              >
                {p}
              </Link>
            ),
          )}

          <PageLink href={keep({ page: String(page + 1) })} disabled={page === totalPages} label="›" />
          <PageLink href={keep({ page: String(totalPages) })} disabled={page === totalPages} label="»" />
        </nav>
      )}

    </div>
  );
}
