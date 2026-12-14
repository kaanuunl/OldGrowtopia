import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { activePlan } from "@/lib/plans";
import { canSeePrices, historyDaysFor } from "@/lib/membership";
import { PlanLocked } from "@/components/plan-locked";
import { categoryLabel, getT } from "@/i18n";
import {bestUnit, inUnit, isUnit, num, rarityMeta, wl, type CurrencyUnit} from "@/lib/format";
import { ChangeBadge, PriceChart } from "@/components/charts";
import { ItemIcon } from "@/components/item-icon";
import { PriceGovernance } from "@/components/price-governance";
import { REQUIRED_APPROVALS } from "@/lib/pricing";
import { dayMonth, timeAgo } from "@/lib/datetime";
import { Icon } from "@/components/icon";
import { RoleName } from "@/components/role-name";
import { gameTitles } from "@/lib/game-db";
import { isStaff } from "@/lib/roles";
import { ItemEditor } from "@/components/item-editor";
import { itemAdminLabels } from "@/i18n/item-admin";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  await requireUser();
  const { slug } = await params;
  const [item, t] = await Promise.all([db.item.findUnique({ where: { slug } }), getT()]);
  if (!item) return { title: t.itemDetail.metaNotFound };
  return {
    title: t.x("itemDetail.metaTitle", { name: item.name }),
    description: t.x("itemDetail.metaDescription", {
      name: item.name,
      price: wl(item.priceWl),
      desc: item.description,
    }),
  };
}

/** Same range options as gtpricetracker */
const RANGES = [
  { id: "1D", days: 2 },
  { id: "5D", days: 5 },
  { id: "1W", days: 7 },
  { id: "1M", days: 30 },
  { id: "6M", days: 180 },
  { id: "1Y", days: 365 },
  { id: "ALL", days: 365 },
] as const;

/** Query keys of the old Turkish addresses -> current keys; old links redirect once. */
const LEGACY_KEYS: Record<string, string> = { aralik: "range", birim: "unit" };

export default async function ItemDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ range?: string; unit?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  if (Object.keys(sp).some((key) => Object.hasOwn(LEGACY_KEYS, key))) {
    const moved = new URLSearchParams();
    for (const [key, value] of Object.entries(sp)) {
      if (typeof value === "string") moved.set(Object.hasOwn(LEGACY_KEYS, key) ? LEGACY_KEYS[key] : key, value);
    }
    permanentRedirect(`/items/${encodeURIComponent(slug)}?${moved.toString()}`);
  }

  const [user, t] = await Promise.all([requireUser(), getT()]);
  if (!canSeePrices(user)) {
    return <PlanLocked title={t.membership.lockedPricesTitle} body={t.membership.lockedPricesBody} cta={t.membership.seePlans} />;
  }
  const plan = activePlan(user);
  const historyDays = historyDaysFor(user);

  // Default: one month on Super Supporter, one week on Supporter; never more than the plan opens
  const allowed = RANGES.filter((r) => r.days <= historyDays);
  const fallback = allowed.find((r) => r.id === (historyDays >= 30 ? "1M" : "1W")) ?? allowed.at(-1) ?? RANGES[0];
  const requested = RANGES.find((r) => r.id === sp.range) ?? fallback;
  const range = requested.days <= historyDays ? requested : fallback;

  const item = await db.item.findUnique({
    where: { slug },
    include: {
      history: { where: { day: { lt: range.days } }, orderBy: { day: "desc" } },
      listings: {
        where: { status: "OPEN" },
        orderBy: { unitPrice: "asc" },
        take: 6,
        include: { seller: { select: { growId: true, plan: true, role: true } } },
      },
    },
  });

  if (!item) notFound();

  const unit: CurrencyUnit = isUnit(sp.unit) ? sp.unit : bestUnit(item.priceWl);
  const rarity = rarityMeta(item.rarity);
  const prices = item.history.map((h) => h.price);

  const high = prices.length ? Math.max(...prices) : item.priceWl;
  const low = prices.length ? Math.min(...prices) : item.priceWl;
  const avg = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : item.priceWl;

  const mid = Math.floor(item.history.length / 2);
  const labels = [
    item.history[0] ? dayMonth(item.history[0].date, t.locale) : "",
    item.history[mid] ? dayMonth(item.history[mid].date, t.locale) : "",
    t.itemDetail.today,
  ];

  const sellerTitles = await gameTitles(item.listings.map((l) => l.seller.growId));
  const [related, openProposal, proposalHistory] = await Promise.all([
    db.item.findMany({
      where: { category: item.category, NOT: { id: item.id }, image: { not: "" } }, // @note only items with a picture (OldPricer)
      take: 5,
      orderBy: { priceWl: "desc" },
    }),
    db.priceProposal.findFirst({
      where: { itemId: item.id, status: "OPEN" },
      include: { user: { select: { growId: true } }, votes: true },
    }),
    db.priceProposal.findMany({
      where: { itemId: item.id, status: { not: "OPEN" } },
      orderBy: { resolvedAt: "desc" },
      take: 5,
      include: { user: { select: { growId: true } }, votes: true },
    }),
  ]);

  const qs = (patch: { range?: string; unit?: string }) => {
    const p = new URLSearchParams();
    p.set("range", patch.range ?? range.id);
    p.set("unit", patch.unit ?? unit);
    return `/items/${item.slug}?${p.toString()}`;
  };

  return (
    <div className="min-w-0">
      <nav className="flex items-center gap-2 text-xs text-ink-500">
        <Link href="/items" className="hover:text-grass-400">
          {t.items.title}
        </Link>
        <span>/</span>
        <Link href={`/items?category=${encodeURIComponent(item.category)}`} className="hover:text-grass-400">
          {categoryLabel(t, item.category)}
        </Link>
        <span>/</span>
        <span className="text-ink-300">{item.name}</span>
      </nav>

      <div className="mt-5 grid gap-6 lg:grid-cols-[1.65fr_1fr]">
        {/* -------------------------------------------------- Price card */}
        <section className="gt-panel overflow-hidden">
          {/* Title + unit picker */}
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 px-5 py-4">
            <div className="flex items-center gap-3">
              <ItemIcon item={item} size="lg" />
              <div>
                <h1 className="gt-title text-xl sm:text-2xl">{item.name}</h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-display text-xs font-semibold" style={{ color: rarity.color }}>
                    {t.items[`rarityTier${rarity.tier}`]}
                  </span>
                  {item.rarity > 0 && <span className="font-mono text-ink-500">{t.common.rarity} {item.rarity}</span>}
                  <span className="chip">{categoryLabel(t, item.category)}</span>
                </div>
              </div>
            </div>

            <div className="gt-seg">
              {(["WL", "DL", "BGL"] as CurrencyUnit[]).map((u) => (
                <Link
                  key={u}
                  href={qs({ unit: u })}
                  scroll={false}
                  aria-current={unit === u ? "true" : undefined}
                  className="inline-flex items-center gap-1.5"
                >
                  {/* The game's own lock (the same pictures as the price list's unit switch) */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={u === "WL" ? "/currency/world-lock.png" : u === "DL" ? "/currency/diamond-lock.png" : "/currency/blue-gem-lock.png"}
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

          {/* Current price */}
          <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-5">
            <div>
              {item.priceWl > 0 ? (
                <>
                  <p className="font-display text-4xl font-bold tabular-nums">{inUnit(item.priceWl, unit)}</p>
                  <p className="mt-1.5 font-mono text-xs text-ink-500">{wl(item.priceWl)}</p>
                </>
              ) : (
                <>
                  <p className="font-mono text-3xl font-extrabold tracking-tight text-ink-600">-</p>
                  <p className="mt-1.5 text-xs text-ink-500">{t.itemDetail.noCommunityPrice}</p>
                </>
              )}
            </div>
            {item.priceWl > 0 && (
              <div className="flex items-center gap-2 pb-1">
                <ChangeBadge value={item.change24h} />
                <span className="text-[11px] text-ink-500">{t.itemDetail.hours24}</span>
              </div>
            )}
          </div>

          {/* Range picker */}
          <div className="mt-5 px-5">
            <div className="gt-seg">
            {RANGES.map((r) => {
              const locked = r.days > historyDays;
              if (locked) {
                return (
                  <span
                    key={r.id}
                    title={t.itemDetail.upgradeForRange}
                    aria-disabled="true"
                  >
                    <Icon name="lock" size={11} />
                    {r.id}
                  </span>
                );
              }
              return (
                <Link
                  key={r.id}
                  href={qs({ range: r.id })}
                  scroll={false}
                  aria-current={range.id === r.id ? "true" : undefined}
                >
                  {r.id}
                </Link>
              );
            })}
            </div>
          </div>

          {/* Chart */}
          <div className="px-3 pt-4">
            {/* Without history the chart is a flat line at today's price (charts.tsx), with a note under it */}
            <PriceChart values={prices.length ? prices : [item.priceWl]} labels={labels} unit={unit} aria={t.itemDetail.priceHistory} />
            {prices.length < 2 && <p className="pb-2 text-center text-xs text-ink-500">{t.itemDetail.noHistory}</p>}
          </div>

          {/* Period low / high / updated */}
          <div className="mt-4 grid grid-cols-2 gap-px border-t border-white/8 bg-white/6 sm:grid-cols-4">
            {[
              [t.itemDetail.periodLow, inUnit(low, unit)],
              [t.itemDetail.periodHigh, inUnit(high, unit)],
              [t.itemDetail.average, inUnit(avg, unit)],
              [t.itemDetail.updated, timeAgo(item.updatedAt, t.locale)],
            ].map(([label, value]) => (
              <div key={label} className="bg-night-900 px-5 py-3.5">
                <p className="gt-caption">{label}</p>
                <p className="mt-1 font-mono text-sm font-bold">{value}</p>
              </div>
            ))}
          </div>

          {historyDays < 3650 && (
            <p className="border-t border-white/8 px-5 py-3.5 text-xs text-ink-400">
              {t.x("itemDetail.historyRange", { plan: plan.name, n: historyDays })}{" "}
              <Link href="/pricing" className="font-semibold text-gold-400 hover:underline">
                {t.itemDetail.upgradeForRange}
              </Link>{" "}
              {t.itemDetail.upgradeForRangeEnd}
            </p>
          )}
        </section>

        {/* ---------------------------------------------------- Side panel */}
        <aside className="space-y-5">
          <div className="gt-panel p-5">
            <h2 className="gt-h2">{t.itemDetail.itemInfo}</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-400">{item.description}</p>
            <dl className="mt-4 space-y-2.5 border-t border-white/8 pt-4 text-sm">
              {[
                [t.common.rarity, item.rarity > 0 ? String(item.rarity) : t.itemDetail.noRarity],
                [t.common.category, categoryLabel(t, item.category)],
                [t.itemDetail.gameId, item.itemId ? String(item.itemId) : "-"],
                [t.itemDetail.openListings, String(item.listings.length)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <dt className="text-ink-500">{k}</dt>
                  <dd className="font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="gt-panel p-5">
            <h2 className="gt-h2">{t.itemDetail.cheapestListings}</h2>
            {item.listings.length === 0 ? (
              <p className="mt-4 text-sm text-ink-500">{t.itemDetail.noListings}</p>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {item.listings.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <RoleName growId={l.seller.growId} role={l.seller.role} size="xs" titles={sellerTitles.get(l.seller.growId.toLowerCase())} />
                      <p className="text-[11px] text-ink-500">{l.amount}</p>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-bold text-grass-400">
                      {inUnit(l.unitPrice, unit)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/market" className="btn btn-ghost btn-sm mt-4 w-full">
              {t.itemDetail.goToMarket}
            </Link>
          </div>

          {related.length > 0 && (
            <div className="gt-panel p-5">
              <h2 className="gt-h2">
                {t.itemDetail.sameCategory}
              </h2>
              <ul className="mt-4 space-y-1">
                {related.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/items/${r.slug}`}
                      className="flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-white/5"
                    >
                      <ItemIcon item={r} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.name}</span>
                      <span className="shrink-0 font-mono text-xs text-ink-400">
                        {inUnit(r.priceWl, bestUnit(r.priceWl))}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.65fr_1fr]">
        <PriceGovernance locale={t.locale}
          item={item}
          open={openProposal}
          history={proposalHistory}
          user={user}
          labels={{
            title: t.pricing.governanceTitle,
            body: t.x("pricing.governanceBody", { approvals: REQUIRED_APPROVALS }),
            proposeButton: t.pricing.proposeButton,
            newPrice: t.pricing.newPrice,
            reason: t.pricing.reason,
            reasonPlaceholder: t.pricing.reasonPlaceholder,
            openProposal: t.pricing.openProposal,
            proposedBy: t.pricing.proposedBy,
            approvals: t.pricing.approvals,
            approve: t.pricing.approve,
            reject: t.pricing.reject,
            needMore: t.pricing.needMore,
            enough: t.pricing.enough,
            ownProposal: t.pricing.ownProposal,
            alreadyVoted: t.pricing.alreadyVoted,
            loginToVote: t.pricing.loginToVote,
            loginToPropose: t.pricing.loginToPropose,
            adminTitle: t.pricing.adminTitle,
            adminBody: t.pricing.adminBody,
            adminApply: t.pricing.adminApply,
            adminApproveNow: t.pricing.adminApproveNow,
            reject2: t.pricing.reject,
            decisions: t.pricing.decisions,
            estimated: t.common.estimated,
            estimatedTitle: t.items.notPricedHint,
            login: t.common.login,
            sourceSeed: t.pricing.sourceSeed,
            sourceVote: t.pricing.sourceVote,
            sourceAdmin: t.pricing.sourceAdmin,
            statusOpen: t.pricing.statusOpen,
            statusApplied: t.pricing.statusApplied,
            statusRejected: t.pricing.statusRejected,
          }}
        />
        {/* Staff: rename the item, change its picture, category, rarity or description (lib/item-admin-actions) */}
        {isStaff(user.role) && (
          <section className="gt-panel p-5">
            <h2 className="gt-h2">{itemAdminLabels(t.locale).editTitle}</h2>
            <p className="mb-3 mt-1 text-xs text-ink-400">{itemAdminLabels(t.locale).editNote}</p>
            <ItemEditor
              item={{ id: item.id, name: item.name, category: item.category, rarity: item.rarity, description: item.description, itemId: item.itemId }}
              labels={itemAdminLabels(t.locale)}
              categoryLabels={t.itemCategories}
            />
          </section>
        )}
      </div>
    </div>
  );
}
