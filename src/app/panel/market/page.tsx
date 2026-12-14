import { tokenBalance } from "@/lib/tokens";
import type { Metadata } from "next";
import { timeAgo } from "@/lib/datetime";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { gameView } from "@/lib/game-view";
import { activePlan } from "@/lib/plans";
import { getT } from "@/i18n";
import {bestUnit, inUnit, wl} from "@/lib/format";
import { cancelListingAction, createListingAction } from "@/lib/actions";
import { MAX_LISTING_AMOUNT, MAX_UNIT_PRICE } from "@/lib/market-config";
import { syncMarket } from "@/lib/market";
import { ActionForm, ConfirmButton } from "@/components/form";
import { ItemIcon } from "@/components/item-icon";
import { GtIcon } from "@/components/gt-icon";
import { CurrencyPanel } from "@/components/currency-panel";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.listings.title };
}

export default async function PanelMarketPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  const plan = activePlan(user);
  // Sync escrow results and pending deliveries from the game
  await syncMarket();

  /* Gem balance comes from the GAME - the site copy is only a mirror. */
  const [game, listings, items] = await Promise.all([
    gameView(user),
    db.listing.findMany({
      where: { sellerId: user.id },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      include: { item: true },
    }),
    // Only items with a community price can be listed (and only on a plan that can list)
    plan.listingLimit > 0
      ? db.item.findMany({
          where: { priceWl: { gt: 0 } },
          orderBy: { name: "asc" },
          select: { id: true, name: true, priceWl: true, glyph: true },
        })
      : [],
  ]);

  const open = listings.filter((l) => l.status === "OPEN");
  // The limit is the same as on the server: a listing awaiting escrow counts too
  const full = listings.filter((l) => l.status === "OPEN" || l.status === "ESCROW").length >= plan.listingLimit;
  const totalValue = open.reduce((s, l) => s + l.amount * l.unitPrice, 0);

  const statusLabel: Record<string, { label: string; className: string }> = {
    OPEN: { label: t.listings.statusOpen, className: "border-grass-400/30 bg-grass-400/10 text-grass-400" },
    SOLD: { label: t.listings.statusSold, className: "border-gem-400/30 bg-gem-400/10 text-gem-400" },
    CANCELLED: { label: t.listings.statusCancelled, className: "border-white/10 bg-white/5 text-ink-500" },
    ESCROW: { label: t.listings.statusEscrow, className: "border-gold-400/30 bg-gold-400/10 text-gold-400" },
    FAILED: { label: t.listings.statusFailed, className: "border-lava-400/30 bg-lava-400/10 text-lava-400" },
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="gt-title text-2xl sm:text-3xl">{t.listings.title}</h1>
        </div>
        <Link href="/market" className="gt-btn gt-btn-blue gt-btn-sm">
          {t.listings.viewMarket}
        </Link>
      </header>

      {/* In-game currencies */}
      <CurrencyPanel
        worldLocks={user.worldLocks}
        gems={game.gems}
        oldTokens={tokenBalance(user)}
        labels={{
          title: t.currency.title,
          note: t.currency.note,
          gems: t.currency.gems,
          worldLocks: t.currency.worldLocks,
          diamondLocks: t.currency.diamondLocks,
          blueGemLocks: t.currency.blueGemLocks,
          oldToken: t.currency.oldToken,
          inGame: t.currency.inGame,
        }}
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <section className="order-2 lg:order-1">
          {listings.length === 0 ? (
            <div className="card p-12 text-center">
              <GtIcon name="sign" size="xl" className="mx-auto" />
              <p className="mt-3 font-semibold">{t.listings.empty}</p>
              <p className="mt-1 text-sm text-ink-400">{t.listings.emptyHint}</p>
            </div>
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="gt-thead">
                    <th className="px-5 py-3 font-semibold">{t.listings.item}</th>
                    <th className="px-5 py-3 text-right font-semibold">{t.common.amount}</th>
                    <th className="px-5 py-3 text-right font-semibold">{t.market.unitPrice}</th>
                    <th className="px-5 py-3 text-right font-semibold">{t.common.total}</th>
                    <th className="px-5 py-3 text-center font-semibold">{t.common.status}</th>
                    <th className="px-5 py-3 text-right font-semibold"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6">
                  {listings.map((l) => {
                    const status = statusLabel[l.status] ?? statusLabel.CANCELLED;
                    return (
                      <tr key={l.id} className="transition hover:bg-white/3">
                        <td className="px-5 py-3">
                          <Link
                            href={`/items/${l.item.slug}`}
                            className="flex items-center gap-2.5 font-semibold hover:text-grass-400"
                          >
                            <ItemIcon item={l.item} size="sm" />
                            <span className="min-w-0">
                              <span className="block truncate">{l.item.name}</span>
                              <span className="block text-[11px] font-normal text-ink-500">
                                {timeAgo(l.createdAt, t.locale)}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td className="px-5 py-3 text-right font-mono">{l.amount}</td>
                        <td className="px-5 py-3 text-right font-mono text-grass-400">
                          {inUnit(l.unitPrice, bestUnit(l.unitPrice))}
                        </td>
                        <td className="px-5 py-3 text-right font-mono font-bold">
                          {wl(l.amount * l.unitPrice)}
                        </td>
                        <td className="px-5 py-3 text-center">
                          <span className={`chip ${status.className}`}>{status.label}</span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          {(l.status === "OPEN" || l.status === "ESCROW") && (
                            <form action={cancelListingAction}>
                              <input type="hidden" name="id" value={l.id} />
                              <ConfirmButton
                                message={t.listings.cancelConfirm}
                                className="gt-btn gt-btn-blue gt-btn-sm"
                              >
                                {t.listings.cancel}
                              </ConfirmButton>
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="order-1 lg:order-2">
          <div className="card sticky top-24 p-5">
            <h2 className="gt-h2">
              {t.listings.newListing}
            </h2>

            {plan.listingLimit === 0 ? (
              <div className="mt-4 rounded-lg border border-gold-400/25 bg-gold-400/8 p-4 text-sm">
                <p className="font-semibold text-gold-400">{t.membership.lockedListingsTitle}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-300">{t.membership.lockedListingsBody}</p>
                <Link href="/panel/plan" className="btn btn-primary btn-sm mt-3 w-full">
                  {t.membership.seePlans}
                </Link>
              </div>
            ) : full ? (
              <div className="mt-4 rounded-lg border border-gold-400/25 bg-gold-400/8 p-4 text-sm">
                <p className="font-semibold text-gold-400">{t.listings.limitTitle}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-300">
                  {t.x("listings.limitBody", { plan: plan.name, n: plan.listingLimit })}
                </p>
                <Link href="/panel/plan" className="btn btn-primary btn-sm mt-3 w-full">
                  {t.listings.upgradePlan}
                </Link>
              </div>
            ) : items.length === 0 ? (
              <p className="mt-4 rounded-lg border border-white/8 bg-white/3 px-4 py-3 text-sm text-ink-400">
                {t.listings.onlyPriced}
              </p>
            ) : (
              <div className="mt-4">
                <ActionForm action={createListingAction} submitLabel={t.listings.publish} resetOnSuccess>
                  <div>
                    <label className="label" htmlFor="itemId">
                      {t.listings.item}
                    </label>
                    <select id="itemId" name="itemId" className="field" required defaultValue="">
                      <option value="" disabled className="bg-night-850">
                        {t.listings.selectItem}
                      </option>
                      {items.map((i) => (
                        <option key={i.id} value={i.id} className="bg-night-850">
                          {i.glyph ? `[${i.glyph}] ` : ""}
                          {i.name} - {inUnit(i.priceWl, bestUnit(i.priceWl))}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label" htmlFor="amount">
                        {t.common.amount}
                      </label>
                      <input
                        id="amount"
                        name="amount"
                        type="number"
                        min={1}
                        max={MAX_LISTING_AMOUNT}
                        defaultValue={1}
                        required
                        className="field font-mono"
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="unitPrice">
                        {t.market.unitPrice} (WL)
                      </label>
                      <input
                        id="unitPrice"
                        name="unitPrice"
                        type="number"
                        min={1}
                        max={MAX_UNIT_PRICE}
                        defaultValue={1}
                        required
                        className="field font-mono"
                      />
                    </div>
                  </div>
                </ActionForm>
              </div>
            )}

            <div className="mt-5 border-t border-white/8 pt-4 text-xs leading-relaxed text-ink-500">
              {t.listings.footerNote}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
