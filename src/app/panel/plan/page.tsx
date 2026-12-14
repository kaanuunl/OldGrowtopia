import type { Metadata } from "next";
import { tokenBalance } from "@/lib/tokens";
import { timeAgo } from "@/lib/datetime";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PLAN_LIST, activePlan, planPerks, planTagline, toEur } from "@/lib/plans";
import { depositedTokens } from "@/lib/supporter";
import {eur, num} from "@/lib/format";
import { getT } from "@/i18n";
import { TokenIcon } from "@/components/logo";
import { Icon } from "@/components/icon";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.billing.title };
}
export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  const plan = activePlan(user);

  const [orders, listingCount, deposited] = await Promise.all([
    db.order.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.listing.count({ where: { sellerId: user.id, status: "OPEN" } }),
    depositedTokens(user.id),
  ]);
  const rank = (id: string) => PLAN_LIST.findIndex((p) => p.id === id);
  const next = PLAN_LIST.find((p) => p.deposit > deposited && rank(p.id) > rank(plan.id));

  const totalSpent = orders.filter((o) => o.kind === "TOKENS").reduce((s, o) => s + o.amountEur, 0);


  return (
    <div className="space-y-8">
      <header>
        <h1 className="gt-title text-2xl sm:text-3xl">{t.billing.title}</h1>
      </header>

      {/* Current plan */}
      <section className="gt-panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <p className="gt-caption">{t.billing.currentPlan}</p>
            <p className="mt-2 text-3xl font-extrabold" style={{ color: plan.color }}>
              {plan.name}
            </p>
            <p className="mt-1 text-sm text-ink-400">
              {plan.deposit === 0 ? t.common.free : t.x("billing.permanent")}
            </p>
            <p className="mt-3 text-sm text-ink-300">
              {t.x("billing.deposited", { n: num(deposited) })}
              {next && <span className="text-gold-400"> - {t.x("billing.nextGoal", { n: next.deposit - deposited, plan: next.name })}</span>}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-2.5 rounded-lg border border-gold-400/25 bg-gold-400/8 px-4 py-2.5">
              <TokenIcon size={28} />
              <div>
                <p className="gt-caption">{t.store.balance}</p>
                <p className="font-mono text-lg font-extrabold text-gold-400">{num(tokenBalance(user))} OT</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6 text-center">
              {[
                [t.billing.listingCol, `${listingCount}/${plan.listingLimit}`],
                [t.billing.chart, plan.historyDays >= 3650 ? "ALL" : plan.historyDays >= 7 ? "1W" : "-"],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="gt-caption">{label}</p>
                  <p className="mt-1 font-mono text-lg font-bold">{value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold-400/25 bg-gold-400/8 px-4 py-3 text-sm text-ink-300">
        <p>
{t.billing.demoNotice}
        </p>
        <Link href="/panel/store" className="gt-btn gt-btn-blue gt-btn-sm">
          {t.billing.topUp}
        </Link>
      </div>

      {/* Memberships: unlocked by the OldToken topped up in total, for good */}
      <div className="grid gap-5 lg:grid-cols-3">
        {PLAN_LIST.map((p) => {
          const current = p.id === plan.id;
          const below = rank(p.id) < rank(plan.id);
          return (
            <article
              key={p.id}
              className={`card flex flex-col p-6 ${current ? "border-grass-400/40" : ""}`}
              style={!current && p.id === "VIP" ? { borderColor: "#5cc8ff40" } : undefined}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-extrabold" style={{ color: p.color }}>
                    {p.name}
                  </h2>
                  <p className="text-xs text-ink-400">{planTagline(p, t)}</p>
                </div>
                {current && <span className="chip border-grass-400/30 bg-grass-400/10 text-grass-400">{t.common.current}</span>}
              </div>

              <div className="mt-5 flex items-baseline gap-2">
                {p.deposit === 0 ? (
                  <span className="text-3xl font-extrabold">{t.common.free}</span>
                ) : (
                  <>
                    <TokenIcon size={26} />
                    <span className="text-3xl font-extrabold">{p.deposit}</span>
                    <span className="text-sm font-medium text-ink-500">OT</span>
                  </>
                )}
              </div>
              {p.deposit > 0 && <p className="mt-1 text-xs text-ink-500">{t.x("billing.depositGoal", { n: p.deposit, amount: eur(toEur(p.deposit)) })}</p>}

              <ul className="mt-5 flex-1 space-y-2 text-sm text-ink-300">
                {planPerks(p, t).map((perk) => (
                  <li key={perk} className="flex gap-2.5">
                    <Icon name="check" size={13} className="mt-0.5 shrink-0 text-grass-400" />
                    {perk}
                  </li>
                ))}
              </ul>

              <div className="mt-6">
                {current ? (
                  <button disabled className="btn btn-ghost w-full">
                    {t.billing.inUse}
                  </button>
                ) : below ? (
                  <button disabled className="btn btn-ghost w-full">
                    {t.x("billing.unlocked")}
                  </button>
                ) : (
                  <Link href="/panel/store" className="btn btn-primary w-full">
                    {t.x("billing.depositMore", { n: Math.max(1, p.deposit - deposited) })}
                  </Link>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Billing history */}
      <section className="gt-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="gt-h2">{t.billing.history}</h2>
          <span className="chip">{t.x("billing.totalPaid", { amount: eur(totalSpent) })}</span>
        </div>

        {orders.length === 0 ? (
          <p className="mt-4 text-sm text-ink-500">{t.billing.noHistory}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="gt-thead">
                  <th className="py-3 pr-4 font-semibold">{t.billing.description}</th>
                  <th className="px-4 py-3 font-semibold">{t.billing.type}</th>
                  <th className="px-4 py-3 text-right font-semibold">{t.billing.tokens}</th>
                  <th className="px-4 py-3 text-right font-semibold">{t.billing.eurCol}</th>
                  <th className="py-3 pl-4 text-right font-semibold">{t.common.date}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 pr-4 font-medium">{o.label}</td>
                    <td className="px-4 py-3">
                      <span className="chip">{o.kind === "TOKENS" ? t.billing.typeTopUp : t.billing.typeMembership}</span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-bold ${
                        o.tokens >= 0 ? "text-grass-400" : "text-lava-400"
                      }`}
                    >
                      {o.tokens >= 0 ? "+" : ""}
                      {o.tokens} OT
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{eur(o.amountEur)}</td>
                    <td className="py-3 pl-4 text-right text-xs text-ink-500">{timeAgo(o.createdAt, t.locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
