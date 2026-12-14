import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { db } from "@/lib/db";
import { num } from "@/lib/format";
import { shortDate } from "@/lib/datetime";
import { ActionForm } from "@/components/form";
import {
  checkoutListingsAction,
  clearCartAction,
  readCart,
  removeFromCartAction,
  requestTopUpAction,
} from "@/lib/cart-actions";
import { GtIcon } from "@/components/gt-icon";
import { ReceiptField } from "@/components/receipt-field";
import { getCryptoMethods } from "@/lib/crypto-settings";
import { CryptoPicker } from "@/components/crypto-picker";
import { cryptoLabels } from "@/i18n/crypto";
import { RequestStatus } from "@/components/request-status";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.cart.title };
}

export default async function CartPage() {
  const [user, t, methods] = await Promise.all([requireUser(), getT(), getCryptoMethods()]);
  // The coin/network pairs open for top-ups, each with the founder's receiving address
  const deposits = methods.filter((m) => m.deposit && m.address).map((m) => ({ coin: m.coin, network: m.network, address: m.address }));

  const [cart, pending, history] = await Promise.all([
    readCart(),
    db.topUpRequest.findFirst({
      where: { userId: user.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    }),
    db.topUpRequest.findMany({
      where: { userId: user.id, status: { not: "PENDING" } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);

  const packLines = cart.lines.filter((l) => l.kind === "TOKENS");
  const listingLines = cart.lines.filter((l) => l.kind === "LISTING");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="gt-title text-2xl sm:text-3xl">{t.cart.title}</h1>
      </header>

      {cart.lines.length === 0 && !pending && (
        <div className="gt-panel p-8 text-center">
          <p className="text-sm text-ink-400">{t.cart.empty}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link href="/panel/store" className="gt-btn gt-btn-sm">
              <GtIcon name="pack" size="sm" />
              {t.panel.store}
            </Link>
            <Link href="/market" className="gt-btn gt-btn-blue gt-btn-sm">
              <GtIcon name="sign" size="sm" />
              {t.nav.market}
            </Link>
          </div>
        </div>
      )}

      {/*
        Pending purchase.

        After the user has sent their payment they should not have to ask "what
        happens now?"; the status sits at the very top, directly under the
        purchase button, with the same sentence.
      */}
      {pending && (
        <section className="card border-gold-400/30 bg-gold-400/6 p-5">
          <p className="section-kicker text-gold-400">{t.cart.pendingTitle}</p>
          <p className="mt-2 text-sm text-ink-200">
            {num(pending.tokens)} OldToken · {pending.summary}
          </p>
          <RequestStatus
            className="mt-2"
            state="PENDING"
            label={t.cart.pendingNote}
            detail={shortDate(pending.createdAt, t.locale)}
          />
        </section>
      )}

      {/* OldToken packs */}
      {packLines.length > 0 && (
        <section className="gt-panel p-5">
          <h2 className="gt-h2">
            {t.cart.packsTitle}
          </h2>

          <ul className="mt-4 divide-y divide-white/6">
            {packLines.map((line) => (
              <li key={line.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink-100">{line.label}</p>
                  <p className="text-xs text-ink-500">
                    {line.amount} × {line.unitPrice} EUR · +{num(line.tokens)} OldToken
                  </p>
                </div>
                <RemoveButton id={line.id} label={t.cart.remove} />
              </li>
            ))}
          </ul>

          <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-4">
            <span className="gt-caption">{t.cart.total}</span>
            <span className="font-mono text-lg font-extrabold text-gold-400">
              {cart.totalEur} EUR · {num(cart.totalTokens)} OT
            </span>
          </div>

          {pending ? (
            <div className="mt-4">
              {/*
                The button stays but is locked.
                When it was removed entirely, users kept refreshing the page asking
                "where is the purchase?"; the locked state is the most direct way of
                saying "your request was received, it is queued".
              */}
              <button type="button" disabled className="btn btn-primary w-full">
                {t.cart.requestTopUp}
              </button>
              <RequestStatus
                className="mt-2 justify-center"
                state="PENDING"
                label={t.cart.pendingNote}
                detail={t.cart.alreadyPending}
              />
            </div>
          ) : (
            <div className="mt-4">
              {/*
                THE PAYMENT ADDRESS IS ONLY HERE.

                The user makes the payment at the step where they upload the receipt;
                the address used to sit in the OldToken shop and they had to go back and
                forth between two pages.
              */}
              <ActionForm action={requestTopUpAction} submitLabel={t.cart.requestTopUp}>
                {/* Coin -> network -> the founder's address for that pair (copy), then the payment screenshot */}
                {deposits.length ? (
                  <CryptoPicker mode="deposit" methods={deposits} labels={cryptoLabels(t.locale)} />
                ) : (
                  <p className="text-sm text-ink-500">{t.payout.notSet}</p>
                )}
                {/*
                  The payment IMAGE is mandatory: the founder verifies the payment with their own eyes.
                  A hand-typed transaction reference could be made up and proved
                  nothing.
                */}
                <ReceiptField
                  labels={{
                    label: t.cart.receiptLabel,
                    hint: t.cart.receiptHint,
                    choose: t.cart.receiptChoose,
                    replace: t.cart.receiptReplace,
                    remove: t.cart.receiptRemove,
                    tooBig: t.cart.receiptTooBig,
                    wrongType: t.cart.receiptWrongType,
                  }}
                />

                <div>
                  <label className="label" htmlFor="topup-note">
                    {t.cart.noteLabel}
                  </label>
                  <input
                    id="topup-note"
                    name="note"
                    maxLength={300}
                    className="field"
                    placeholder={t.cart.notePlaceholder}
                  />
                </div>

              </ActionForm>
            </div>
          )}
        </section>
      )}

      {/* Market listings */}
      {listingLines.length > 0 && (
        <section className="gt-panel p-5">
          <h2 className="gt-h2">
            {t.cart.listingsTitle}
          </h2>

          <ul className="mt-4 divide-y divide-white/6">
            {listingLines.map((line) => (
              <li key={line.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink-100">{line.label}</p>
                  <p className="text-xs text-ink-500">
                    {num(line.unitPrice)} WL × {line.amount}
                    {!line.available && (
                      <span className="ml-2 text-lava-400">{t.cart.unavailable}</span>
                    )}
                  </p>
                </div>
                <RemoveButton id={line.id} label={t.cart.remove} />
              </li>
            ))}
          </ul>

          <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-4">
            <span className="gt-caption">{t.cart.total}</span>
            <span className="font-mono text-lg font-extrabold text-grass-400">
              {num(cart.totalWl)} WL
            </span>
          </div>

          <p className="mt-2 text-[11px] text-ink-500">
            {t.cart.balance}: {num(user.worldLocks)} WL
          </p>

          <div className="mt-4">
            <ActionForm
              action={checkoutListingsAction}
              submitLabel={t.cart.checkout}
              className=""
              successAnimation={<GtIcon name="pack" size="lg" />}
            >
              <span className="sr-only">{t.cart.checkout}</span>
            </ActionForm>
          </div>
        </section>
      )}

      {cart.lines.length > 0 && (
        <ActionForm
          action={clearCartAction}
          submitLabel={t.cart.clear}
          className=""
          submitClassName="btn btn-ghost btn-sm"
        >
          <span className="sr-only">{t.cart.clear}</span>
        </ActionForm>
      )}

      {/* Past requests */}
      {history.length > 0 && (
        <section className="gt-panel p-5">
          <h2 className="gt-h2">
            {t.cart.historyTitle}
          </h2>
          <ul className="mt-4 divide-y divide-white/6">
            {history.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate text-ink-200">
                    {num(r.tokens)} OldToken · {r.summary}
                  </p>
                  {r.reason && <p className="text-xs text-ink-500">{r.reason}</p>}
                </div>
                <RequestStatus
                  className="shrink-0"
                  state={r.status === "APPROVED" ? "APPROVED" : "REJECTED"}
                  label={r.status === "APPROVED" ? t.cart.approved : t.cart.rejected}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Small form that removes the line from the cart. */
function RemoveButton({ id, label }: { id: string; label: string }) {
  return (
    <ActionForm
      action={removeFromCartAction}
      submitLabel={label}
      className=""
      submitClassName="btn btn-ghost btn-sm shrink-0"
    >
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}
