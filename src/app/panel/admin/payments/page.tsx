import Link from "next/link";
import { redirect } from "next/navigation";
import { FounderTokens } from "@/components/founder-tokens";
import { requireUser } from "@/lib/auth";
import { isDeveloper } from "@/lib/roles";
import { getT } from "@/i18n";
import { operationLabels } from "@/i18n/operations";

export const dynamic = "force-dynamic";

export default async function FounderPaymentsPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  if (!isDeveloper(user.role)) redirect("/panel");
  const l = operationLabels(t.locale);
  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="eyebrow text-gold-400">{l.management}</p><h1 className="gt-title mt-1 text-2xl">{l.payments}</h1><p className="mt-1 text-sm text-ink-400">{l.paymentsNote}</p></div><Link className="gt-btn gt-btn-sm" href="/panel">{l.overview}</Link></header>
    <FounderTokens locale={t.locale} labels={{
      title: t.admin.founderTitle, note: t.admin.founderNote, pending: t.admin.founderPending, noPending: t.admin.founderNoPending,
      approve: t.admin.founderApprove, reject: t.admin.founderReject, reasonPlaceholder: t.admin.founderReasonPlaceholder,
      grantTitle: t.admin.founderGrantTitle, grantNote: t.admin.founderGrantNote, growId: t.admin.founderGrowId,
      amount: t.admin.founderAmount, grantAction: t.admin.founderGrantAction, recent: t.admin.founderRecent,
      payouts: t.admin.founderPayouts, noPayouts: t.admin.founderNoPayouts, markPaid: t.admin.founderMarkPaid,
      referenceHint: t.admin.founderReferenceHint, receiveTitle: t.admin.founderReceiveTitle,
      receiveAddress: t.payout.receiveAddress, network: t.payout.network, saveAddress: t.common.save,
      receiptAlt: t.cart.receiptAlt, receiptOpen: t.cart.receiptOpen,
      paymentAddress: l.address, paymentNetwork: l.network, legacyPayment: l.legacy,
    }} />
  </div>;
}
