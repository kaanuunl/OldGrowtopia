"use client";
import { useState } from "react";
import { ActionForm } from "@/components/form";
import { buyCurrencyAction } from "@/lib/exchange-actions";
import { customExchangePack } from "@/lib/exchange-config";
import { parseTokens } from "@/lib/tokens";
import { num, wl } from "@/lib/format";
import { economyLabels } from "@/i18n/economy";

export function CustomExchange({ locale, buy, processing }: { locale: string; buy: string; processing: string }) {
  const l = economyLabels(locale);
  const [amount, setAmount] = useState("0.20");
  const pack = customExchangePack("WL", parseTokens(amount)); // @note locks only: gems come with the Growtopia Store packs
  return <div className="mt-5 border-t border-white/10 pt-5" data-custom-exchange>
    <h3 className="gt-h2">{l.custom}</h3>
    <ActionForm action={buyCurrencyAction} submitLabel={buy} pendingLabel={processing} className="mt-3 space-y-3">
      <input type="hidden" name="packId" value="custom" />
      <input type="hidden" name="kind" value="WL" />
      <label className="block text-sm sm:max-w-xs">{l.amount}<input name="tokens" inputMode="decimal" required value={amount} onChange={e => setAmount(e.target.value)} className="field mt-1 font-mono" maxLength={12} /></label>
      <p aria-live="polite" className="text-sm text-grass-400">{pack ? `${num(pack.tokens)} OldToken → ${wl(pack.amount)} (${num(pack.amount)} WL)` : l.invalid}</p>
    </ActionForm>
  </div>;
}
