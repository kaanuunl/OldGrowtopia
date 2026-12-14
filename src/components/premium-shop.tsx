import { db } from "@/lib/db";
import type { Locale } from "@/i18n/config";
import { premiumLabels } from "@/i18n/premium";
import { PREMIUM_PRODUCTS, type PremiumGroup, type PremiumProduct } from "@/lib/premium";
import { buyPremiumAction } from "@/lib/premium-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { TokenIcon } from "@/components/logo";

/**
 * The in-game store's packs bought with OldToken: passes, gem packs and VIP subscriptions. Each
 * card shows the store button picture from the game (public/store) or the item's own icon, what
 * is inside, and the price. The in-game store's buttons open /panel/premium?item=<id>, which
 * lands here with that card marked.
 */
const GROUPS: PremiumGroup[] = ["pass", "gems", "vip"];
const fmt = new Intl.NumberFormat("en-US");

/** A Growtopia item sprite (public/items/id) */
function ItemSprite({ id, size }: { id: number; size: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/items/id/${id}.png`} alt="" width={size} height={size} className="shrink-0 [image-rendering:pixelated]" />;
}

export async function PremiumShop({ locale, chosen }: { locale: Locale; chosen?: string }) {
  const l = premiumLabels(locale);
  const ids = [...new Set(PREMIUM_PRODUCTS.flatMap((p) => p.items.map((g) => g.itemId)))];
  const items = await db.item.findMany({ where: { itemId: { in: ids } }, select: { itemId: true, name: true } });
  const nameOf = (id: number) => items.find((i) => i.itemId === id)?.name ?? `#${id}`;

  /** "17,500,000 Gems", "3,680 World Locks", "10 × Growtoken" ... */
  const lines = (p: PremiumProduct) => [
    ...(p.gems ? [{ icon: <ItemSprite id={112} size={18} />, text: `${fmt.format(p.gems)} ${l.gems}${p.id === "road_to_glory" ? ` · ${l.levelRewards}` : ""}` }] : []),
    ...(p.worldLocks ? [{
      // eslint-disable-next-line @next/next/no-img-element
      icon: <img src="/currency/world-lock.png" alt="" width={18} height={18} className="shrink-0 [image-rendering:pixelated]" />,
      text: `${fmt.format(p.worldLocks)} ${l.wl}`,
    }] : []),
    ...p.items.map((g) => ({ icon: <ItemSprite id={g.itemId} size={18} />, text: `${g.count} × ${nameOf(g.itemId)}` })),
  ];

  return (
    <section id="memberships" className="scroll-mt-24">
      <h2 className="gt-h2">{l.title}</h2>
      {GROUPS.map((group) => (
        <div key={group} className="mt-4">
          <h3 className="gt-caption mb-2">{l.groups[group]}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {PREMIUM_PRODUCTS.filter((p) => p.group === group).map((product) => {
              // A subscription's perks name its own length ("for 3 days"), not the 1-Year one's
              const period = product.days && product.days < 365 ? l.subscription.period.days.replace("{n}", String(product.days)) : l.subscription.period.year;
              const perks = product.perks === "royal" ? l.royal.perks : product.perks === "subscription" ? l.subscription.perks.map((x) => x.replace("{period}", period)) : null;
              return (
                <article
                  key={product.id}
                  id={`pack-${product.id}`}
                  className={`ot-store-card card flex flex-col overflow-hidden p-0 ${chosen === product.id ? "ring-2 ring-gold-400/70" : ""}`}
                >
                  {product.art ? (
                    // The store button at about its own size (256 x 160): enlarged it filled the screen (owner, 2026-11-22)
                    <div className="flex justify-center bg-black/25 px-3 pt-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/store/${product.id}.png`} alt={product.name} width={256} height={160} className="aspect-[8/5] w-full max-w-[232px] rounded-md object-cover" />
                    </div>
                  ) : (
                    <div className="ot-store-art mx-auto mt-3 grid aspect-[8/5] w-full max-w-[232px] place-items-center rounded-md">
                      <div className="flex flex-col items-center gap-2">
                        <ItemSprite id={product.icon} size={48} />
                        <span className="font-display text-lg font-bold text-white drop-shadow-[0_2px_0_#0008]">{product.name}</span>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <h4 className="truncate font-bold">{product.name}</h4>
                      <span className="flex shrink-0 items-center gap-1 font-mono text-sm font-bold text-gold-300"><TokenIcon size={16} />{product.tokens} OT</span>
                    </div>
                    <ul className="space-y-1 text-[13px] text-ink-200">
                      {lines(product).map((x, i) => <li key={i} className="flex items-center gap-1.5">{x.icon}<span className="min-w-0">{x.text}</span></li>)}
                    </ul>
                    {perks && (
                      <details className="text-[12px] text-ink-400">
                        <summary className="cursor-pointer font-semibold text-ink-300">{l.perks}{product.days ? ` · ${l.days.replace("{n}", String(product.days))}` : ""}</summary>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">{perks.map((perk) => <li key={perk}>{perk}</li>)}</ul>
                      </details>
                    )}
                    <ActionForm action={buyPremiumAction} className="mt-auto pt-1" successAnimation={<TokenIcon size={36} />}>
                      <input type="hidden" name="product" value={product.id} />
                      <input type="hidden" name="quoteTokens" value={product.tokens} />
                      <SubmitButton className="gt-btn gt-btn-block" pendingLabel={l.buying}>
                        {l.buy.replace("{n}", String(product.tokens))}
                      </SubmitButton>
                    </ActionForm>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
