import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { registerAction } from "@/lib/actions";
import { ActionForm } from "@/components/form";
import { GrowIdField } from "@/components/growid-field";
import { Icon } from "@/components/icon";
import { registrationState } from "@/lib/registration";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.auth.registerTitle };
}

export default async function RegisterPage() {
  const [t, user, places] = await Promise.all([getT(), getCurrentUser(), registrationState()]);
  if (user) redirect("/panel");

  // Every place is taken (registration.ts): no form, just the reason
  if (!places.open) {
    return (
      <div className="gt-panel overflow-hidden">
        <div className="gt-dialog-head px-6 py-5 text-center">
          <h1 className="gt-title text-2xl text-gold-300">{t.auth.registrationFullTitle}</h1>
        </div>
        <div className="p-6 text-center">
          <p className="text-sm leading-relaxed text-ink-200">{t.x("auth.registrationFullBody", { limit: places.limit })}</p>
          <p className="mt-6 text-sm text-ink-300">
            {t.auth.haveAccount}{" "}
            <Link href="/login" className="gt-link">{t.common.login}</Link>
          </p>
        </div>
      </div>
    );
  }

  const rules = [t.auth.rule1, t.auth.rule2, t.auth.rule3, t.auth.rule4];

  return (
    <div className="gt-panel overflow-hidden">
      <div className="gt-dialog-head px-6 py-5 text-center">
        <h1 className="gt-title text-2xl">{t.auth.registerTitle}</h1>
        <p className="mt-1 text-sm text-white/90">{t.auth.registerSubtitle}</p>
      </div>

      <div className="p-6">
        <ActionForm
          action={registerAction}
          submitLabel={t.auth.registerTitle}
          pendingLabel={t.auth.creating}
          submitClassName="gt-btn gt-btn-lg w-full"
        >
          <GrowIdField
            labels={{
              label: t.auth.growId,
              placeholder: t.auth.demoAccount,
              checking: t.auth.checking,
              available: t.auth.available,
              taken: t.auth.taken,
              hint: t.auth.growIdHint,
            }}
          />

          <div>
            <label className="label" htmlFor="password">
              {t.auth.password}
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              className="field"
              placeholder={t.settings.passwordMin}
            />
          </div>

          <div>
            <label className="label" htmlFor="passwordAgain">
              {t.auth.passwordAgain}
            </label>
            <input
              id="passwordAgain"
              name="passwordAgain"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              className="field"
              placeholder={t.auth.passwordAgain}
            />
          </div>

          <div>
            <label className="label" htmlFor="email">
              {t.auth.email}
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              className="field"
              placeholder={t.auth.emailHint}
            />
          </div>

          <label className="flex items-start gap-2.5 text-sm text-ink-200">
            <input type="checkbox" name="acceptTerms" value="1" required className="mt-0.5 h-4 w-4 shrink-0 accent-grass-500" />
            <span>
              {t.terms.acceptLabel.split("{link}")[0]}
              <Link href="/terms" target="_blank" className="gt-link">{t.terms.agreementTitle}</Link>
              {t.terms.acceptLabel.split("{link}")[1]}
            </span>
          </label>
        </ActionForm>

        <div className="gt-well mt-6 p-4">
          <p className="gt-caption">{t.auth.growIdRules}</p>
          <ul className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5">
            {rules.map((r) => (
              <li key={r} className="flex items-start gap-1.5 text-xs text-ink-200">
                <Icon name="check" size={14} strokeWidth={2.2} className="mt-px shrink-0 text-grass-400" />
                {r}
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-6 text-center text-sm text-ink-300">
          {t.auth.haveAccount}{" "}
          <Link href="/login" className="gt-link">
            {t.common.login}
          </Link>
        </p>
      </div>
    </div>
  );
}
