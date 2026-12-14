import { tokenBalance } from "@/lib/tokens";
import type { Metadata } from "next";
import { timeAgo } from "@/lib/datetime";
import Link from "next/link";
import { db } from "@/lib/db";
import { syncMarket } from "@/lib/market";
import { requireUser } from "@/lib/auth";
import { getT } from "@/i18n";
import {bestUnit, inUnit, num, wl} from "@/lib/format";
import { ChangeBadge, Sparkline, StatTile } from "@/components/charts";
import { ItemIcon } from "@/components/item-icon";
import { ActionForm } from "@/components/form";
import { addListingToCartAction } from "@/lib/cart-actions";
import { GtIcon } from "@/components/gt-icon";
import { RoleName } from "@/components/role-name";
import { ExchangeShop } from "@/components/exchange-shop";
import { LockBankCard } from "@/components/lock-bank-card";
import { getExchangePacks } from "@/lib/store-config";
import { isSoldKind } from "@/lib/exchange-config";
import { canSeePrices, historyDaysFor } from "@/lib/membership";
import { getPlan } from "@/lib/plans";
import { PlanLocked } from "@/components/plan-locked";
import { gameTitles } from "@/lib/game-db";
import { PremiumShop } from "@/components/premium-shop";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.market.title, description: t.market.subtitle };
}

export default async function MarketPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const [t, user, params] = await Promise.all([getT(), requireUser(), searchParams]);
  // Let listings taken into escrow go on sale, and pending deliveries go to the game
  await syncMarket();

  // Free members see listings and the exchange, but not the price market
  const prices = canSeePrices(user);
  const historyTake = Math.min(14, historyDaysFor(user));
  const [gainers, losers, listings, pricedCount, openCount] = await Promise.all([
    prices
      ? db.item.findMany({
          where: { priceWl: { gt: 0 }, change24h: { gt: 0 } },
          orderBy: { change24h: "desc" },
          take: 6,
          include: { history: { orderBy: { day: "desc" }, take: historyTake } },
        })
      : [],
    prices
      ? db.item.findMany({
          where: { priceWl: { gt: 0 }, change24h: { lt: 0 } },
          orderBy: { change24h: "asc" },
          take: 6,
          include: { history: { orderBy: { day: "desc" }, take: historyTake } },
        })
      : [],
    db.listing.findMany({
      where: { status: "OPEN" },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { item: true, seller: { select: { growId: true, plan: true, role: true } } },
    }),
    db.item.count({ where: { priceWl: { gt: 0 } } }),
    db.listing.count({ where: { status: "OPEN" } }),
  ]);

  const volume = listings.reduce((sum, l) => sum + l.amount * l.unitPrice, 0);
  const sellerTitles = await gameTitles(listings.map((l) => l.seller.growId));

  const blocks = [
    { title: t.market.gainers, items: gainers, tone: "text-grass-400" },
    { title: t.market.losers, items: losers, tone: "text-lava-400" },
  ];

  return (
    <div className="min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="gt-title text-2xl sm:text-3xl">{t.market.title}</h1>
        </div>
        {/* New listings are made on the My Listings page (/panel/market) */}
      </header>

      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile
          label={t.market.openListings}
          value={num(openCount)}
          sub={t.market.allServer}
          accent="grass"
        />
        <StatTile label={t.market.volume} value={wl(volume)} sub={t.market.last30} accent="gem" />
        {prices && (
          <StatTile
            label={t.market.trackedItems}
            value={num(pricedCount)}
            sub={t.home.fromItemsDat}
            accent="gold"
          />
        )}
        {prices && (
          <StatTile
            label={t.market.topGainer}
            value={gainers[0] ? `${gainers[0].change24h.toFixed(1)}%` : "-"}
            sub={gainers[0]?.name ?? ""}
            accent="grass"
          />
        )}
      </div>

      {!prices && (
        <div className="mt-10">
          <PlanLocked compact title={t.membership.lockedPricesTitle} body={t.membership.lockedPricesBody} cta={t.membership.seePlans} />
        </div>
      )}
      <div className={`mt-10 grid gap-5 lg:grid-cols-2 ${prices ? "" : "hidden"}`}>
        {blocks.map((block) => (
          <section key={block.title} className="gt-panel p-5">
            <h2 className={`gt-h2 ${block.tone}`}>{block.title}</h2>

            {block.items.length === 0 ? (
              <p className="mt-4 text-sm text-ink-500">{t.market.notEnoughData}</p>
            ) : (
              <ul className="mt-4 divide-y divide-white/6">
                {block.items.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/items/${item.slug}`}
                      className="flex items-center gap-3 py-3 transition hover:opacity-80"
                    >
                      <ItemIcon item={item} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{item.name}</p>
                        <p className="font-mono text-[11px] text-ink-500">
                          {inUnit(item.priceWl, bestUnit(item.priceWl))}
                        </p>
                      </div>
                      {item.history.length > 1 && (
                        <Sparkline values={item.history.map((h) => h.price).reverse()} width={70} height={26} />
                      )}
                      <ChangeBadge value={item.change24h} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/*
        In-game currency exchange.

        World Lock / Diamond Lock / Blue Gem Lock live here, not in the token
        shop: all three are game currency and belong to the same world as what
        is bought and sold in the market. While they sat in the shop there was
        confusion over "am I buying an OldToken pack or a lock?".
      */}
      {user && (
        <div className="mt-10">
          <ExchangeShop
            balance={tokenBalance(user)}
            packs={(await getExchangePacks()).filter((pack) => pack.enabled && isSoldKind(pack.kind))}
            labels={{
              title: t.exchange.title,
              note: t.exchange.note,
              rate: t.exchange.rate,
              buy: t.exchange.buy,
              processing: t.exchange.processing,
              balance: t.exchange.balance,
              notEnough: t.exchange.notEnough,
            }}
          />
          <div className="mt-6">
            <LockBankCard userId={user.id} locale={t.locale} />
          </div>
        </div>
      )}

      {/* In-game memberships (1-Year Subscription, Royal Grow Pass) */}
      {user && (
        <div className="mt-10">
          <PremiumShop locale={t.locale} chosen={params.item} />
        </div>
      )}

      <section className="mt-10">
        <h2 className="gt-h2">
          {t.market.openListingsTitle}
        </h2>

        {listings.length === 0 ? (
          <div className="card mt-4 p-12 text-center">
            <GtIcon name="sign" size="xl" className="mx-auto" />
            <p className="mt-3 font-semibold">{t.market.empty}</p>
            <p className="mt-1 text-sm text-ink-400">{t.market.emptyHint}</p>
          </div>
        ) : (
          <div className="card mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="gt-thead">
                  <th className="px-5 py-3 font-bold">{t.common.item}</th>
                  <th className="px-4 py-3 font-bold">{t.market.sellerGrowId}</th>
                  <th className="px-4 py-3 text-right font-bold">{t.common.amount}</th>
                  <th className="px-4 py-3 text-right font-bold">{t.market.unitPrice}</th>
                  <th className="px-4 py-3 text-right font-bold">{t.common.total}</th>
                  <th className="px-5 py-3 text-right font-bold">{t.market.opened}</th>
                  <th className="px-4 py-3 text-right font-bold sr-only">{t.cart.addToCart}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {listings.map((l) => (
                  <tr key={l.id} className="transition hover:bg-white/4">
                    <td className="px-5 py-3">
                      <Link
                        href={`/items/${l.item.slug}`}
                        className="flex items-center gap-2.5 font-semibold hover:text-grass-400"
                      >
                        <ItemIcon item={l.item} size="sm" />
                        {l.item.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1.5 font-mono">
                        <RoleName growId={l.seller.growId} role={l.seller.role} size="xs" titles={sellerTitles.get(l.seller.growId.toLowerCase())} />
                        {l.seller.plan !== "SPROUT" && (
                          <span
                            className="rounded px-1 py-px text-[9px] font-extrabold uppercase"
                            style={{
                              color: l.seller.plan === "LEGEND" ? "#f5c451" : "#5cc8ff",
                              background: l.seller.plan === "LEGEND" ? "#f5c45118" : "#5cc8ff18",
                            }}
                          >
                            {getPlan(l.seller.plan).name}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{l.amount}</td>
                    <td className="px-4 py-3 text-right font-mono text-grass-400">
                      {inUnit(l.unitPrice, bestUnit(l.unitPrice))}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold">{wl(l.amount * l.unitPrice)}</td>
                    <td className="px-5 py-3 text-right text-xs text-ink-500">{timeAgo(l.createdAt, t.locale)}</td>
                    <td className="px-4 py-3 text-right">
                      {user && user.id !== l.sellerId && (
                        <ActionForm
                          action={addListingToCartAction}
                          submitLabel={t.cart.addToCart}
                          className=""
                          submitClassName="btn btn-ghost btn-sm whitespace-nowrap"
                        >
                          <input type="hidden" name="listingId" value={l.id} />
                          <input type="hidden" name="amount" value={l.amount} />
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
