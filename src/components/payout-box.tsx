import { getCryptoMethods } from "@/lib/crypto-settings";
import { db } from "@/lib/db";
import { num } from "@/lib/format";
import { PayoutForm } from "@/components/payout-form";
import { GtIcon } from "@/components/gt-icon";
import { shortDate } from "@/lib/datetime";
import type { Locale } from "@/i18n/config";
import { Icon } from "@/components/icon";
import { RequestStatus } from "@/components/request-status";

export type PayoutLabels = {
  title: string;
  note: string;
  amount: string;
  address: string;
  addressHint: string;
  submit: string;
  pending: string;
  history: string;
  paid: string;
  rejected: string;
  waiting: string;
  example: string;
  manual: string;
};

/**
 * OldToken withdrawal box.
 *
 * The user wants to withdraw their balance as euros to a crypto wallet.
 * The form calculates the fee and net payment as the user edits the amount.
 */
export async function PayoutBox({
  userId,
  balance,
  savedAddress,
  savedCoin = null,
  savedNetwork = null,
  labels,
  locale,
}: {
  userId: string;
  balance: number;
  savedAddress: string;
  savedCoin?: string | null;
  savedNetwork?: string | null;
  labels: PayoutLabels;
  locale: Locale;
}) {
  // The coin/network pairs the founder opened for withdrawals
  const methods = (await getCryptoMethods()).filter((m) => m.withdraw).map((m) => ({ coin: m.coin, network: m.network }));
  const [pending, history] = await Promise.all([
    db.payout.findFirst({ where: { userId, status: "PENDING" }, orderBy: { createdAt: "desc" } }),
    db.payout.findMany({
      where: { userId, status: { not: "PENDING" } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);

  return (
    <section id="withdrawal" className="card scroll-mt-24 p-5">
      <h2 className="flex items-center gap-2 gt-h2">
        <GtIcon name="pack" size="sm" />
        {labels.title}
      </h2>

      {pending ? (
        /*
          Pending withdrawal.

          The button stays locked and its status is written right under it:
          it answers "where is my withdrawal?" before it is asked. Hiding the box
          entirely gave the impression that the request had disappeared.
        */
        <div className="mt-4">
          <div className="rounded-lg border border-gold-400/30 bg-gold-400/6 p-4">
            <p className="section-kicker text-gold-400">{labels.pending}</p>
            <p className="mt-2 font-mono text-sm text-ink-200">
              {num(pending.tokens)} OT{" "}
              <Icon name="arrowRight" size={11} className="inline text-ink-500" />{" "}
              {pending.netEur} EUR
            </p>
          </div>
          <button type="button" disabled className="btn btn-primary mt-3 w-full">
            {labels.submit}
          </button>
          <RequestStatus
            className="mt-2 justify-center"
            state="PENDING"
            label={labels.waiting}
            detail={shortDate(pending.createdAt, locale)}
          />
        </div>
      ) : (
        <div className="mt-4">
          <PayoutForm balance={balance} savedAddress={savedAddress} savedCoin={savedCoin} savedNetwork={savedNetwork} methods={methods} labels={labels} locale={locale} />
        </div>
      )}

      {history.length > 0 && (
        <div className="mt-5 border-t border-[color:var(--color-line)] pt-4">
          <p className="gt-caption">
            {labels.history}
          </p>
          <ul className="mt-2 divide-y divide-[color:var(--color-line)]">
            {history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                <span className="font-mono text-ink-300">
                  {num(h.tokens)} OT <Icon name="arrowRight" size={11} className="inline text-ink-500" /> {h.netEur} EUR
                </span>
                <RequestStatus
                  className="shrink-0"
                  state={h.status === "PAID" ? "PAID" : "REJECTED"}
                  label={h.status === "PAID" ? labels.paid : labels.rejected}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
