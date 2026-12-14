import { WL_PER_BGL, WL_PER_DL, num } from "@/lib/format";
import { ActionForm, SubmitButton } from "@/components/form";
import { GtIcon } from "@/components/gt-icon";
import { TokenIcon } from "@/components/logo";
import { buyCurrencyAction } from "@/lib/exchange-actions";
import { GEMS_PER_WL, packIcon, type ExchangePack } from "@/lib/exchange-config";
import { CustomExchange } from "@/components/custom-exchange";
import { economyLabels } from "@/i18n/economy";
import { premiumLabels } from "@/i18n/premium";
import { getT } from "@/i18n";

/** The lock's picture in the game's store button look (scripts/make-lock-buttons.py), its name and sprite. */
const LOCK: Partial<Record<ExchangePack["kind"], { art: string; name: string; sprite: string; wl: number }>> = {
  WL: { art: "/store/lock-wl.png", name: "World Lock", sprite: "/currency/world-lock.png", wl: 1 },
  DL: { art: "/store/lock-dl.png", name: "Diamond Lock", sprite: "/currency/diamond-lock.png", wl: WL_PER_DL },
  BGL: { art: "/store/lock-bgl.png", name: "Blue Gem Lock", sprite: "/currency/blue-gem-lock.png", wl: WL_PER_BGL },
};

export type ExchangeLabels = {
  title: string;
  note: string;
  rate: string;
  buy: string;
  processing: string;
  balance: string;
  notEnough: string;
};

/**
 * Shop for buying in-game currency with OldToken.
 *
 * The balance bought is valid in the game directly: the game server reads the
 * same account row, there is no separate transfer step.
 */
export async function ExchangeShop({
  balance,
  packs,
  labels,
}: {
  balance: number;
  /** Enabled packs of the founder's price list. */
  packs: ExchangePack[];
  labels: ExchangeLabels;
}) {
  const { locale } = await getT();
  const economy = economyLabels(locale);
  const store = premiumLabels(locale);
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="gt-h2">
            {labels.title}
          </h2>
        </div>

        <span className="flex items-center gap-1.5 rounded-lg border border-gold-400/25 bg-gold-400/8 px-2.5 py-1.5 font-mono text-xs font-bold text-gold-400">
          <TokenIcon size={16} />
          {num(balance)}
        </span>
      </div>

      <p className="mt-3 font-mono text-[11px] text-ink-500">
        {labels.rate}: {num(GEMS_PER_WL)} Gems = 1 WL · {num(WL_PER_DL)} WL = 1 DL · {num(WL_PER_BGL / WL_PER_DL)} DL = 1 BGL
      </p>
      <p className="mt-2 text-sm text-grass-400">{economy.rate}</p>

      {/* The same cards as the Growtopia Store packs (components/premium-shop.tsx), with the amount on the picture */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {packs.map((pack) => {
          const affordable = balance >= pack.tokens;
          const icon = packIcon(pack.kind);
          const lock = LOCK[pack.kind];

          return (
            <article key={pack.id} className="ot-store-card card flex flex-col overflow-hidden p-0">
              <div className="flex justify-center bg-black/25 px-3 pt-3">
                <span className="relative w-full max-w-[232px]">
                  {lock ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={lock.art} alt={lock.name} width={256} height={160} className="aspect-[8/5] w-full select-none rounded-md object-cover" draggable={false} />
                  ) : (
                    <span className="ot-store-art grid aspect-[8/5] w-full place-items-center rounded-md"><GtIcon name={icon} size="lg" /></span>
                  )}
                  {/* The amount like the store's own "x20" */}
                  <span className="ot-pack-count">x{num(pack.amount)}</span>
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h4 className="truncate font-bold">{lock?.name ?? pack.kind}</h4>
                  <span className="flex shrink-0 items-center gap-1 font-mono text-sm font-bold text-gold-300"><TokenIcon size={16} />{num(pack.tokens)} OT</span>
                </div>
                <p className="flex items-center gap-1.5 text-[13px] text-ink-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {lock && <img src={lock.sprite} alt="" width={18} height={18} className="shrink-0 [image-rendering:pixelated]" />}
                  <span className="min-w-0">
                    {num(pack.amount)} × {lock?.name ?? pack.kind}
                    {lock && lock.wl > 1 && <span className="text-ink-400"> = {num(pack.amount * lock.wl)} WL</span>}
                  </span>
                </p>
                <ActionForm action={buyCurrencyAction} className="mt-auto pt-1" successAnimation={<GtIcon name={icon} size="lg" />}>
                  <input type="hidden" name="packId" value={pack.id} />
                  <input type="hidden" name="quoteTokens" value={pack.tokens} />
                  <SubmitButton className={`gt-btn gt-btn-block ${affordable ? "" : "opacity-60"}`} pendingLabel={labels.processing}>
                    {affordable ? store.buy.replace("{n}", num(pack.tokens)) : labels.notEnough}
                  </SubmitButton>
                </ActionForm>
              </div>
            </article>
          );
        })}
      </div>
      <CustomExchange locale={locale} buy={labels.buy} processing={labels.processing} />
    </section>
  );
}
