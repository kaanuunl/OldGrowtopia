"use client";

import { useState } from "react";
import { ActionForm } from "@/components/form";
import type { PayoutLabels } from "@/components/payout-box";
import { payoutCalculatorLabels } from "@/i18n/payout";
import type { Locale } from "@/i18n/config";
import { requestPayoutAction } from "@/lib/payout-actions";
import { MIN_PAYOUT_TOKENS, quotePayout } from "@/lib/payout-config";
import { EUR_PER_TOKEN } from "@/lib/plans";
import { CryptoPicker } from "@/components/crypto-picker";
import { cryptoLabels } from "@/i18n/crypto";
import type { CoinId, NetworkId } from "@/lib/crypto-config";

export function PayoutForm({ balance, savedAddress, savedCoin, savedNetwork, methods, labels, locale }: {
  balance: number;
  savedAddress: string;
  savedCoin: string | null;
  savedNetwork: string | null;
  /** The coin/network pairs open for withdrawals */
  methods: { coin: CoinId; network: NetworkId }[];
  labels: PayoutLabels;
  locale: Locale;
}) {
  const [amount, setAmount] = useState(String(Math.max(Math.floor(balance), MIN_PAYOUT_TOKENS)));
  const t = payoutCalculatorLabels(locale);
  const tokens = amount.trim() === "" ? NaN : Number(amount);
  const quote = Number.isSafeInteger(tokens) && tokens > 0 ? quotePayout(tokens, EUR_PER_TOKEN) : null;
  const withinBalance = quote !== null && tokens <= balance;
  const valid = withinBalance && tokens >= MIN_PAYOUT_TOKENS;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
  const minimum = t.minimum.replace("{min}", String(MIN_PAYOUT_TOKENS));

  return (
    <div data-payout-calculator>
      <ActionForm action={requestPayoutAction} submitLabel={labels.submit}>
        <div>
          <label className="label" htmlFor="payout-tokens">{labels.amount}</label>
          <input
            id="payout-tokens"
            name="tokens"
            type="number"
            min={MIN_PAYOUT_TOKENS}
            max={Math.floor(balance)}
            step={1}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
            aria-describedby="payout-rules payout-quote"
            aria-invalid={amount !== "" && !valid}
            className="field font-mono"
          />
          <p id="payout-rules" className="mt-2 text-[11px] leading-relaxed text-ink-500">
            {t.balance}: {number.format(balance)} OT. {minimum}
          </p>
        </div>

        <div id="payout-quote" aria-live="polite" aria-atomic="true" className="rounded-lg border border-grass-400/25 bg-grass-400/5 p-4">
          <p className="section-kicker text-grass-400">{t.quote}</p>
          {quote ? (
            <>
              <dl className="mt-3 space-y-2 text-xs">
                <div className="flex flex-wrap justify-between gap-1">
                  <dt className="text-ink-400">{t.gross}</dt>
                  <dd className="font-mono text-ink-200" data-payout-gross={quote.tokens}>
                    {number.format(quote.tokens)} OT ({money.format(quote.grossEur)})
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-1">
                  <dt className="text-ink-400">{t.fee} ({quote.feePercent}%)</dt>
                  <dd className="font-mono text-gold-400" data-payout-fee={quote.feeEur}>
                    −{number.format(quote.feeEur / EUR_PER_TOKEN)} OT ({money.format(quote.feeEur)})
                  </dd>
                </div>
                <div className="border-t border-grass-400/20 pt-3">
                  <dt className="text-ink-200">{t.net}</dt>
                  <dd className="mt-1 font-mono text-2xl font-bold text-grass-400" data-payout-net={quote.netEur}>
                    {money.format(quote.netEur)}
                  </dd>
                  <dd className="mt-1 text-ink-400">
                    {t.equivalent}: {number.format(quote.netEur / EUR_PER_TOKEN)} OT
                  </dd>
                </div>
                {valid && (
                  <div className="flex flex-wrap justify-between gap-1 pt-2">
                    <dt className="text-ink-500">{t.remaining}</dt>
                    <dd className="font-mono text-ink-300" data-payout-remaining={Math.round((balance - tokens) * 100) / 100}>
                      {number.format(balance - tokens)} OT
                    </dd>
                  </div>
                )}
              </dl>
            </>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-ink-400">{amount === "" ? t.empty : minimum}</p>
          )}
          {quote && !valid && (
            <p className="mt-3 text-xs leading-relaxed text-gold-400" data-payout-warning>
              {tokens < MIN_PAYOUT_TOKENS ? minimum : t.insufficient}
            </p>
          )}
        </div>

        {/* Coin -> network -> the player's address (checked against the network as they type) */}
        <CryptoPicker mode="withdraw" methods={methods} labels={cryptoLabels(locale)} initial={{ coin: savedCoin, network: savedNetwork, address: savedAddress }} />
      </ActionForm>
    </div>
  );
}
