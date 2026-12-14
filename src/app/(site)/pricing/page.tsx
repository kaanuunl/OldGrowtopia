import { economyLabels } from "@/i18n/economy";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getLocale, getT } from "@/i18n";
import { PLAN_LIST, SUPER_SUPPORTER_DEPOSIT, SUPPORTER_DEPOSIT, historyLabel, packLabel, planPerks, planTagline, toEur } from "@/lib/plans";
import { getTokenPacks } from "@/lib/store-config";
import { eur } from "@/lib/format";
import { TokenIcon } from "@/components/logo";
import type { Locale } from "@/i18n/config";
import { Icon } from "@/components/icon";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.plans.title, description: t.plans.subtitle };
}

/** Billing FAQ - kept here because the content changes with the language. */
function billingFaq(locale: Locale, eurPerToken: number) {
  if (locale === "tr") {
    return [
      {
        q: "OldToken nedir, neden yerel para birimi değil?",
        a: `OldToken sitenin tek premium para birimidir ve değeri sabittir: 1 OldToken = ${eurPerToken} EUR. Böylece üyelik fiyatları her ülkede aynı kalır, kur farkından etkilenmez.`,
      },
      {
        q: "Ödeme nasıl yapılıyor?",
        a: "Jeton paketini sepete ekler, ödemeyi yapar ve dekontunu yüklersin. Kurucu ödemeyi onaylayınca OldToken hesabına geçer. Sitede kart bilgisi istenmez ve saklanmaz.",
      },
      {
        q: "Supporter veya Super Supporter nasıl olurum?",
        a: `Satın alma yok: onaylanan OldToken yüklemelerinin toplamı ${SUPPORTER_DEPOSIT} OT'ye ulaşınca Supporter, ${SUPER_SUPPORTER_DEPOSIT} OT'ye ulaşınca Super Supporter olursun. Yükleme onaylandıktan sonra bir dakika içinde açılır; yüklediğin OldToken bakiyende kalır ve istediğin gibi harcayabilirsin.`,
      },
      {
        q: "Üyelik ne kadar sürer?",
        a: "Süresiz. Bir kez açılan Supporter veya Super Supporter hiç bitmez, yenilemen gerekmez.",
      },
    ];
  }

  if (locale === "id") {
    return [
      {
        q: "Apa itu OldToken, kenapa bukan mata uang lokal?",
        a: `OldToken adalah satu-satunya mata uang premium situs ini dengan nilai tetap: 1 OldToken = ${eurPerToken} EUR. Dengan begitu harga keanggotaan sama di semua negara dan tidak terpengaruh kurs.`,
      },
      {
        q: "Apakah saya harus membayar?",
        a: "Tambahkan paket token ke keranjang, lakukan pembayaran dan unggah bukti transfer. Setelah pendiri menyetujui, OldToken masuk ke akunmu. Situs tidak pernah meminta atau menyimpan data kartu.",
      },
      {
        q: "Bagaimana menjadi Supporter atau Super Supporter?",
        a: `Tidak perlu membeli: saat total top-up OldToken yang disetujui mencapai ${SUPPORTER_DEPOSIT} OT kamu menjadi Supporter, dan ${SUPER_SUPPORTER_DEPOSIT} OT menjadi Super Supporter. Terbuka dalam satu menit setelah disetujui; OldToken tetap ada di saldomu.`,
      },
      {
        q: "Berapa lama keanggotaan berlaku?",
        a: "Selamanya. Supporter atau Super Supporter yang sudah terbuka tidak pernah habis.",
      },
    ];
  }

  return [
    {
      q: "What is OldToken, and why not local currency?",
      a: `OldToken is the single premium currency of this site and its value is fixed: 1 OldToken = ${eurPerToken} EUR. Membership prices stay identical in every country and are never affected by exchange rates.`,
    },
    {
      q: "How does payment work?",
      a: "Add a token pack to your cart, pay, and upload your receipt. Once the founder approves the payment, the OldToken lands in your account. The site never asks for or stores card details.",
    },
    {
      q: "How do I become a Supporter or Super Supporter?",
      a: `Nothing to buy: when your approved OldToken top-ups reach ${SUPPORTER_DEPOSIT} OT in total you become a Supporter, at ${SUPER_SUPPORTER_DEPOSIT} OT a Super Supporter. It unlocks within a minute of the approval, and the OldToken stays in your balance to spend as you like.`,
    },
    {
      q: "How long does a membership last?",
      a: "For good. Once unlocked, Supporter or Super Supporter never runs out and never needs renewing.",
    },
  ];
}

export default async function PricingPage() {
  const [t, locale, user] = await Promise.all([getT(), getLocale(), requireUser()]);

  // The comparison table is generated from the plan definitions - no manual repetition
  const compare = [
    {
      label: t.billing.title,
      values: PLAN_LIST.map((p) => (p.deposit === 0 ? t.common.free : `${p.deposit} OT`)),
    },
    {
      label: t.billing.eurCol,
      values: PLAN_LIST.map((p) => (p.deposit === 0 ? "-" : `${toEur(p.deposit)} EUR`)),
    },
    { label: t.billing.listingCol, values: PLAN_LIST.map((p) => String(p.listingLimit)) },
    {
      label: t.itemDetail.priceHistory,
      values: PLAN_LIST.map((p) => historyLabel(p)),
    },
    { label: t.billing.supportCol, values: PLAN_LIST.map((p) => (p.prioritySupport ? "✓" : "-")) },
  ];

  const faq = billingFaq(locale, toEur(1));

  return (
    <div className="min-w-0">
      <header className="max-w-2xl">
        <h1 className="gt-title text-3xl sm:text-4xl">{t.plans.title}</h1>
        <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-gold-400/30 bg-gold-400/8 px-4 py-2">
          <TokenIcon size={22} />
          <span className="text-sm font-bold text-gold-400">
            {t.x("plans.tokenRate", { eur: toEur(1) })}
          </span>
        </div>
      </header>

      {/* Plans */}
      <div className="mt-12 grid gap-5 lg:grid-cols-3">
        {PLAN_LIST.map((plan) => {
          const current = user?.plan === plan.id;
          return (
            <article
              key={plan.id}
              className={`card relative flex flex-col p-6 ${
                plan.id === "VIP" ? "border-gem-400/35 shadow-[0_24px_70px_-46px_#5cc8ff]" : ""
              }`}
            >
              {plan.id === "VIP" && (
                <span className="absolute -top-3 start-6 rounded-full bg-gem-400 px-2.5 py-0.5 font-display text-xs font-semibold text-night-950">
                  {t.plans.mostPopular}
                </span>
              )}
              {current && (
                <span className="absolute -top-3 end-6 rounded-full bg-grass-400 px-2.5 py-0.5 font-display text-xs font-semibold text-night-950">
                  {t.plans.currentPlan}
                </span>
              )}

              <h2 className="text-xl font-extrabold" style={{ color: plan.color }}>
                {plan.name}
              </h2>
              <p className="text-xs text-ink-400">{planTagline(plan, t)}</p>

              <div className="mt-6 flex items-baseline gap-2">
                {plan.deposit === 0 ? (
                  <span className="text-4xl font-extrabold tracking-tight">{t.common.free}</span>
                ) : (
                  <>
                    <TokenIcon size={30} />
                    <span className="text-4xl font-extrabold tracking-tight">{plan.deposit}</span>
                    <span className="text-sm font-medium text-ink-500">OT</span>
                  </>
                )}
              </div>
              <p className="mt-1.5 text-xs text-ink-500">
                {plan.deposit === 0
                  ? t.plans.noCard
                  : t.x("billing.depositGoal", { n: plan.deposit, amount: eur(toEur(plan.deposit)) })}
              </p>

              <ul className="mt-6 flex-1 space-y-2.5 text-sm text-ink-300">
                {planPerks(plan, t).map((p) => (
                  <li key={p} className="flex gap-2.5">
                    <Icon name="check" size={13} className="mt-0.5 shrink-0 text-grass-400" />
                    {p}
                  </li>
                ))}
              </ul>

              <Link
                href={user ? "/panel/plan" : "/register"}
                className={`btn mt-7 w-full ${plan.id === "VIP" ? "btn-primary" : "btn-ghost"}`}
              >
                {current
                  ? t.plans.managePlan
                  : user
                    ? t.x("plans.selectPlan", { plan: plan.name })
                    : t.common.register}
              </Link>
            </article>
          );
        })}
      </div>

      {/* OldToken packs */}
      <section className="mt-16">
        <div className="text-center">
          <h2 className="text-2xl font-extrabold tracking-tight">{t.plans.tokenPacks}</h2>
        </div>

        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(await getTokenPacks()).filter((pack) => pack.enabled).map((pack) => (
            <article key={pack.id} className="card card-hover flex flex-col items-center p-5 text-center">
              {pack.bonus > 0 ? (
                <span className="chip mb-3 border-gold-400/30 bg-gold-400/10 text-gold-400">+{pack.bonus} {t.store.bonus}</span>
              ) : (
                <span className="mb-3 h-[26px]" />
              )}
              <TokenIcon size={52} />
              <h3 className="mt-3 text-sm font-bold">{packLabel(pack)}</h3>
              <p className="mt-2 font-mono text-2xl font-extrabold text-gold-400">
                {pack.tokens + pack.bonus} OT
              </p>
              {pack.bonus > 0 && (
                <p className="text-[11px] text-grass-400">
                  {pack.tokens} + {pack.bonus} {t.store.bonus}
                </p>
              )}
              <p className="mt-3 text-sm font-bold">{eur(pack.priceEur)}</p>
              <Link href={user ? "/panel/store" : "/register"} className="btn btn-ghost btn-sm mt-4 w-full">
                {user ? t.plans.goToStore : t.common.register}
              </Link>
            </article>
          ))}
        </div>
      </section>

      <p className="mt-5 text-center text-sm text-grass-400">{economyLabels(t.locale).rate}</p>
      {/* Comparison */}
      <section className="mt-16">
        <h2 className="text-center text-2xl font-extrabold tracking-tight">{t.plans.compare}</h2>
        <div className="card mt-6 overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead>
              <tr className="gt-thead">
                <th className="px-5 py-4 font-semibold">{t.plans.feature}</th>
                {PLAN_LIST.map((p) => (
                  <th key={p.id} className="px-5 py-4 text-center font-semibold" style={{ color: p.color }}>
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              {compare.map((row) => (
                <tr key={row.label} className="transition hover:bg-white/3">
                  <td className="px-5 py-3.5 font-medium text-ink-300">{row.label}</td>
                  {row.values.map((v, i) => (
                    <td key={i} className="px-5 py-3.5 text-center font-mono">
                      {v === "-" ? <span className="text-ink-500">—</span> : v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mx-auto mt-16 max-w-3xl">
        <h2 className="text-center text-2xl font-extrabold tracking-tight">{t.plans.billingFaq}</h2>
        <div className="mt-6 space-y-3">
          {faq.map((f) => (
            <details key={f.q} className="card group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer items-center justify-between gap-4 text-sm font-semibold">
                {f.q}
                <span className="shrink-0 text-ink-500 transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-ink-400">{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
