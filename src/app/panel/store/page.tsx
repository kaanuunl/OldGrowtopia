import { economyLabels } from "@/i18n/economy";
import { premiumLabels } from "@/i18n/premium";
import Link from "next/link";
import { tokenBalance } from "@/lib/tokens";
import { timeAgo } from "@/lib/datetime";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PLAN_LIST, toEur } from "@/lib/plans";
import { getTokenPacks } from "@/lib/store-config";
import {eur} from "@/lib/format";
import { getT } from "@/i18n";
import { addPackToCartAction } from "@/lib/cart-actions";
import { QtyField } from "@/components/qty-field";
import { MAX_LINE_AMOUNT } from "@/lib/cart-config";
import { ActionForm, SubmitButton } from "@/components/form";
import { TokenIcon } from "@/components/logo";
import { PayoutBox } from "@/components/payout-box";
import { Icon } from "@/components/icon";
import { TokenTransfer } from "@/components/token-transfer";
import { transferRule } from "@/lib/membership";
import { activePlan } from "@/lib/plans";
import { depositedTokens } from "@/lib/supporter";
import { DAILY_TRANSFER_CAP } from "@/lib/transfer-config";
import { gamePeer } from "@/lib/game-db";
import { gameFriends } from "@/lib/game-social";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.store.title };
}
export const dynamic = "force-dynamic";

export default async function StorePage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  const orders = await db.order.findMany({
    where: { userId: user.id, kind: "TOKENS" },
    orderBy: { createdAt: "desc" },
    take: 8,
  });

  const totalBought = orders.reduce((s, o) => s + o.tokens, 0);
  const deposited = await depositedTokens(user.id);

  /*
   * OldToken transfer lives here, where the OldToken balance in the top bar and
   * the profile box leads. Super Supporter members send to Super Supporter friends from the game;
   * staff send to any GrowID.
   */
  const rule = transferRule(user);
  const peer = rule === "PLAN_FRIENDS" ? await gamePeer(user) : null;
  const friends = peer ? await gameFriends(peer.uid) : [];
  const receivers = friends.length
    ? (
        await db.user.findMany({
          where: { growIdKey: { in: friends.map((f) => f.growId.toLowerCase()) } },
          select: { growId: true, plan: true, planUntil: true, banned: true },
        })
      )
        .filter((u) => !u.banned && activePlan(u).transfers)
        .map((u) => u.growId)
    : [];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="gt-title text-2xl sm:text-3xl">{t.store.title}</h1>
        </div>
      </header>

      <p className="text-sm text-grass-400">{economyLabels(t.locale).rate}</p>
      <div id="transfer" className="scroll-mt-24">
        <TokenTransfer
          rule={rule}
          friends={receivers}
          balance={tokenBalance(user)}
          labels={{
            title: t.transfer.title,
            noteFriends: t.x("transfer.noteFriends", { n: DAILY_TRANSFER_CAP }),
            noteStaff: t.transfer.noteStaff,
            locked: t.transfer.locked,
            seePlans: t.membership.seePlans,
            friend: t.transfer.friend,
            growId: t.transfer.growId,
            amount: t.transfer.amount,
            send: t.transfer.send,
            sending: t.transfer.sending,
            noFriends: t.transfer.noFriends,
          }}
        />
      </div>

      <div className="rounded-xl border border-gold-400/25 bg-gold-400/8 px-4 py-3 text-sm text-ink-300">
{t.store.demoNotice}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {(await getTokenPacks()).filter((pack) => pack.enabled).map((pack) => {
          const total = pack.tokens + pack.bonus;
          return (
            <article key={pack.id} className="ot-pack flex flex-col p-3" data-big={total >= 100}>
              <div className="flex items-center gap-2.5">
                <TokenIcon size={34} />
                <div className="min-w-0">
                  <p className="font-display text-xl font-bold leading-none tabular-nums text-gold-300">{total.toLocaleString("en-GB")}</p>
                  <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-400">OldToken{pack.bonus > 0 ? ` · +${pack.bonus}` : ""}</p>
                </div>
                <p className="ms-auto rounded-lg bg-black/25 px-2 py-1 font-mono text-sm font-bold text-ink-100">{eur(pack.priceEur)}</p>
              </div>
              {/* Direct purchase was removed: the pack goes to the cart, the cart files a request the founder approves */}
              <ActionForm action={addPackToCartAction} className="mt-2.5 flex items-stretch gap-1.5" successAnimation={<TokenIcon size={36} />} successAnimationKind="cart">
                <input type="hidden" name="packId" value={pack.id} />
                <QtyField max={MAX_LINE_AMOUNT} label={t.common.amount} compact />
                <SubmitButton className="gt-btn gt-btn-sm shrink-0 px-3" pendingLabel={t.store.processing}>
                  {t.cart.addToCart}
                </SubmitButton>
              </ActionForm>
            </article>
          );
        })}
      </div>

      {/* What can I buy? */}
      <section className="gt-panel p-5">
        <h2 className="gt-h2">{t.store.whatYouCanBuy}</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {PLAN_LIST.filter((p) => p.deposit > 0).map((plan) => {
            // Memberships unlock for good from the OldToken topped up in total (lib/plans.ts)
            const affordable = deposited >= plan.deposit || PLAN_LIST.findIndex((p) => p.id === activePlan(user).id) >= PLAN_LIST.findIndex((p) => p.id === plan.id);
            return (
              <li
                key={plan.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-white/8 bg-white/3 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-bold" style={{ color: plan.color }}>
                    {plan.name}
                  </p>
                  <p className="font-mono text-[11px] text-ink-500">{t.x("billing.depositGoal", { n: plan.deposit, amount: eur(toEur(plan.deposit)) })}</p>
                </div>
                <span
                  className={`chip ${
                    affordable
                      ? "border-grass-400/30 bg-grass-400/10 text-grass-400"
                      : "border-white/10 text-ink-500"
                  }`}
                >
                  {affordable ? t.x("billing.unlocked") : t.x("billing.nextGoal", { n: plan.deposit - deposited, plan: plan.name })}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Growtopia memberships (1-Year Subscription, Royal Grow Pass) - the in-game store's buttons lead here too */}
      <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="min-w-0">
          <h2 className="gt-h2">{premiumLabels(t.locale).title}</h2>
        </div>
        <Link href="/market#memberships" className="btn btn-ghost btn-sm shrink-0">
          {premiumLabels(t.locale).title}
          <Icon name="arrowRight" size={13} />
        </Link>
      </section>

      {/*
        In-game currency exchange moved to the MARKET.

        World Lock / Diamond Lock / Blue Gem Lock are the game's currencies;
        sitting in the token shop they caused the confusion "am I buying an
        OldToken pack or a lock?". Only the directions remain here.
      */}
      <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="min-w-0">
          <h2 className="gt-h2">
            {t.exchange.title}
          </h2>
        </div>
        <Link href="/market" className="btn btn-ghost btn-sm shrink-0">
          {t.nav.market}
          <Icon name="arrowRight" size={13} />
        </Link>
      </section>

      <section className="gt-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="gt-h2">{t.store.orders}</h2>
          {totalBought > 0 && <span className="chip">{t.x("store.totalBought", { n: totalBought })}</span>}
        </div>

        {orders.length === 0 ? (
          <p className="mt-4 text-sm text-ink-500">{t.store.noOrders}</p>
        ) : (
          <ul className="mt-4 divide-y divide-white/6">
            {orders.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{o.label}</p>
                  <p className="text-[11px] text-ink-500">
                    {timeAgo(o.createdAt, t.locale)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-mono text-sm font-bold">{eur(o.amountEur)}</p>
                  <p className="text-[11px] font-semibold text-grass-400">{t.store.paid}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* OldToken withdrawal */}
      <PayoutBox
        userId={user.id}
        balance={tokenBalance(user)}
        savedAddress={user.cryptoAddress ?? ""}
        savedCoin={user.cryptoCoin}
        savedNetwork={user.cryptoNetwork}
        locale={t.locale}
        labels={{
          title: t.payout.title,
          note: t.payout.note,
          amount: t.payout.amount,
          address: t.payout.address,
          addressHint: t.payout.addressHint,
          submit: t.payout.submit,
          pending: t.payout.pending,
          history: t.payout.history,
          paid: t.payout.paid,
          rejected: t.payout.rejected,
          waiting: t.payout.waiting,
          example: t.payout.example,
          manual: t.payout.manual,
        }}
      />
    </div>
  );
}
