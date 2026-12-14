import { tokenBalance } from "@/lib/tokens";
import { db } from "@/lib/db";
import { num } from "@/lib/format";
import { dateTime } from "@/lib/datetime";
import type { Locale } from "@/i18n/config";
import { ActionForm } from "@/components/form";
import { decideTopUpAction, grantTokensAction } from "@/lib/cart-actions";
import { decidePayoutAction, setCryptoMethodsAction } from "@/lib/payout-actions";
import { getCryptoMethods } from "@/lib/crypto-settings";
import { COINS, NETWORKS, methodKey, methodLabel } from "@/lib/crypto-config";
import { cryptoLabels } from "@/i18n/crypto";
import { Icon } from "@/components/icon";
import { RoleName } from "@/components/role-name";

export type FounderLabels = {
  title: string;
  note: string;
  pending: string;
  noPending: string;
  approve: string;
  reject: string;
  reasonPlaceholder: string;
  grantTitle: string;
  grantNote: string;
  growId: string;
  amount: string;
  grantAction: string;
  recent: string;
  payouts: string;
  noPayouts: string;
  markPaid: string;
  referenceHint: string;
  receiveTitle: string;
  receiveAddress: string;
  network: string;
  saveAddress: string;
  receiptAlt: string;
  receiptOpen: string;
  paymentAddress: string;
  paymentNetwork: string;
  legacyPayment: string;
};

/**
 * OldToken section for the founder.
 *
 * This component is drawn only for the DEVELOPER role. There is a separate
 * check on the server side as well (`decideTopUpAction` / `grantTokensAction`);
 * this only hides the interface, it does not protect authority on its own.
 */
export async function FounderTokens({
  labels,
  locale,
}: {
  labels: FounderLabels;
  locale: Locale;
}) {
  const cl = cryptoLabels(locale);
  const [pending, recent, payouts, methods] = await Promise.all([
    db.topUpRequest.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { growId: true, oldTokens: true, tokenQuarters: true, tokenCents: true, role: true } } },
    }),
    db.topUpRequest.findMany({
      where: { status: { not: "PENDING" } },
      orderBy: { decidedAt: "desc" },
      take: 8,
      include: { user: { select: { growId: true } } },
    }),
    db.payout.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { growId: true } } },
    }),
    getCryptoMethods(),
  ]);

  return (
    <section className="card border-gold-400/25 bg-gold-400/5 p-5">
      <h2 className="gt-h2 text-gold-400">{labels.title}</h2>

      {/* Pending requests */}
      <div className="mt-5">
        <p className="gt-caption">
          {labels.pending} ({pending.length})
        </p>

        {pending.length === 0 ? (
          <p className="mt-3 text-sm text-ink-500">{labels.noPending}</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {pending.map((r) => (
              <li key={r.id} className="rounded-lg border border-white/8 bg-white/3 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <RoleName growId={r.user.growId} role={r.user.role} />
                  <span className="font-mono text-sm font-extrabold text-gold-400">
                    +{num(r.tokens)} OT
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-400">{r.summary}</p>
                <dl className="mt-2 grid gap-1 rounded-md border border-white/6 bg-black/10 p-2 text-[11px] sm:grid-cols-[auto_1fr]">
                  <dt className="text-ink-500">{labels.paymentNetwork}</dt><dd className="font-mono text-ink-300">{r.paymentNetwork || labels.legacyPayment}</dd>
                  <dt className="text-ink-500">{labels.paymentAddress}</dt><dd className="break-all font-mono text-ink-300">{r.paymentAddress || labels.legacyPayment}</dd>
                </dl>

                {/*
                  Payment image.
                  The small version sits here; the full size opens in a separate tab -
                  on a bank screenshot the amount and date are in small type
                  and could not be read at the size that fits the list.
                */}
                {r.receipt && (
                  <a
                    href={`/api/receipts/${r.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 block overflow-hidden rounded-lg border border-[color:var(--color-line)] bg-night-900 transition hover:border-grass-400/40"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/receipts/${r.id}`}
                      alt={labels.receiptAlt}
                      className="max-h-44 w-full object-contain"
                    />
                    <span className="flex items-center justify-between gap-2 border-t border-[color:var(--color-line)] px-2 py-1.5">
                      <span className="min-w-0 truncate font-mono text-[10px] text-ink-500">
                        {r.receiptName || labels.receiptAlt}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[10px] text-grass-400">
                        <Icon name="external" size={11} />
                        {labels.receiptOpen}
                      </span>
                    </span>
                  </a>
                )}

                {r.note && <p className="mt-1 text-xs italic text-ink-500">“{r.note}”</p>}
                <p className="mt-1 text-[11px] text-ink-600">
                  {dateTime(r.createdAt, locale)} · {labels.amount}: {num(tokenBalance(r.user))} OT
                </p>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <ActionForm
                    action={decideTopUpAction}
                    submitLabel={labels.approve}
                    className="space-y-2"
                    submitClassName="btn btn-primary btn-sm w-full"
                  >
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="approve" value="1" />
                  </ActionForm>

                  <ActionForm
                    action={decideTopUpAction}
                    submitLabel={labels.reject}
                    className="space-y-2"
                    submitClassName="btn btn-ghost btn-sm w-full"
                  >
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="approve" value="0" />
                    <input
                      name="reason"
                      maxLength={200}
                      className="field text-xs"
                      placeholder={labels.reasonPlaceholder}
                      aria-label={labels.reasonPlaceholder}
                    />
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Direct top-up */}
      <div className="mt-6 border-t border-white/8 pt-5">
        <p className="gt-caption">
          {labels.grantTitle}
        </p>
        <p className="mt-1 text-[11px] text-ink-500">{labels.grantNote}</p>

        <div className="mt-3">
          <ActionForm
            action={grantTokensAction}
            submitLabel={labels.grantAction}
            className="space-y-2.5"
            submitClassName="btn btn-primary btn-sm w-full"
            resetOnSuccess
          >
            <input
              name="growId"
              required
              maxLength={18}
              className="field font-mono"
              placeholder={labels.growId}
              aria-label={labels.growId}
            />
            <input
              name="tokens"
              type="number"
              required
              min={-100000}
              max={100000}
              className="field font-mono"
              placeholder={labels.amount}
              aria-label={labels.amount}
            />
            <input
              name="reason"
              maxLength={200}
              className="field text-xs"
              placeholder={labels.reasonPlaceholder}
              aria-label={labels.reasonPlaceholder}
            />
          </ActionForm>
        </div>
      </div>

      {/* Pending withdrawal requests */}
      <div className="mt-6 border-t border-[color:var(--color-line)] pt-5">
        <p className="gt-caption">
          {labels.payouts} ({payouts.length})
        </p>

        {payouts.length === 0 ? (
          <p className="mt-3 text-sm text-ink-500">{labels.noPayouts}</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {payouts.map((r) => (
              <li key={r.id} className="rounded-lg border border-[color:var(--color-line)] bg-night-900 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-mono text-sm font-bold">{r.user.growId}</span>
                  <span className="font-mono text-sm font-extrabold text-grass-400">
                    {r.netEur} EUR
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-ink-400">
                  {num(r.tokens)} OT · -{r.feePercent}%
                </p>
                {r.coin && <p className="mt-1 text-[11px] font-semibold text-gold-300">{methodLabel(r.coin, r.network)}</p>}
                <p className="mt-1 break-all font-mono text-[11px] text-ink-500">{r.address}</p>
                <p className="mt-1 text-[11px] text-ink-600">{dateTime(r.createdAt, locale)}</p>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <ActionForm
                    action={decidePayoutAction}
                    submitLabel={labels.markPaid}
                    className="space-y-2"
                    submitClassName="btn btn-primary btn-sm w-full"
                  >
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="paid" value="1" />
                    <input
                      name="reference"
                      maxLength={200}
                      className="field text-xs"
                      placeholder={labels.referenceHint}
                      aria-label={labels.referenceHint}
                    />
                  </ActionForm>

                  <ActionForm
                    action={decidePayoutAction}
                    submitLabel={labels.reject}
                    className="space-y-2"
                    submitClassName="btn btn-ghost btn-sm w-full"
                  >
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="paid" value="0" />
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Crypto methods: per coin/network, open for top-ups (with the founder's address) and/or withdrawals */}
      <div className="mt-6 border-t border-[color:var(--color-line)] pt-5">
        <p className="gt-caption">{cl.methodsTitle}</p>
        <ActionForm action={setCryptoMethodsAction} submitLabel={cl.save} className="mt-3 space-y-2" submitClassName="btn btn-primary btn-sm w-full">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 px-1 text-[10px] font-bold uppercase tracking-wide text-ink-500">
            <span>{cl.colAddress}</span>
            <span className="w-11 text-center">{cl.colDeposit}</span>
            <span className="w-11 text-center">{cl.colWithdraw}</span>
          </div>
          <ul className="space-y-1.5">
            {methods.map((m) => {
              const key = methodKey(m.coin, m.network);
              const coin = COINS.find((c) => c.id === m.coin)!;
              return (
                <li key={key} className="rounded-lg border border-[color:var(--color-line)] bg-night-900/50 p-2">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-ink-100">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={coin.icon} alt="" width={18} height={18} className="shrink-0" />
                      {m.coin}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={NETWORKS[m.network].icon} alt="" width={14} height={14} className="ms-1 shrink-0 opacity-90" />
                      <span className="truncate font-normal text-ink-400">{NETWORKS[m.network].name}</span>
                    </span>
                    <input type="checkbox" name={`dep:${key}`} defaultChecked={m.deposit} aria-label={`${cl.colDeposit} ${key}`} className="mx-auto h-4 w-11 accent-[var(--color-grass-500)]" />
                    <input type="checkbox" name={`wd:${key}`} defaultChecked={m.withdraw} aria-label={`${cl.colWithdraw} ${key}`} className="mx-auto h-4 w-11 accent-[var(--color-grass-500)]" />
                  </div>
                  <input
                    name={`addr:${key}`}
                    defaultValue={m.address}
                    maxLength={120}
                    spellCheck={false}
                    className="field mt-1.5 h-8 font-mono text-[11px]"
                    placeholder={`${NETWORKS[m.network].short} …`}
                    aria-label={`${cl.colAddress} ${key}`}
                  />
                </li>
              );
            })}
          </ul>
        </ActionForm>
      </div>

      {/* Recent decisions */}
      {recent.length > 0 && (
        <div className="mt-6 border-t border-white/8 pt-5">
          <p className="gt-caption">
            {labels.recent}
          </p>
          <ul className="mt-3 divide-y divide-white/6">
            {recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                <span className="truncate">
                  <span className="font-mono font-bold">{r.user.growId}</span>{" "}
                  <span className="text-ink-500">{num(r.tokens)} OT</span>
                </span>
                <span
                  className={`chip shrink-0 ${
                    r.status === "APPROVED"
                      ? "border-grass-400/30 text-grass-400"
                      : "border-lava-400/30 text-lava-400"
                  }`}
                >
                  <Icon name={r.status === "APPROVED" ? "check" : "close"} size={12} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
