import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { requestPasswordResetAction } from "@/lib/recovery-actions";
import { ActionForm } from "@/components/form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.auth.forgotTitle };
}

/** Forgot password: a GrowID or the recovery e-mail. */
export default async function ForgotPage() {
  const [t, user] = await Promise.all([getT(), getCurrentUser()]);
  if (user) redirect("/panel/settings");

  return (
    <div className="gt-panel overflow-hidden">
      <div className="gt-dialog-head px-6 py-5 text-center">
        <h1 className="gt-title text-2xl">{t.auth.forgotTitle}</h1>
        <p className="mt-1 text-sm text-white/90">{t.auth.forgotSubtitle}</p>
      </div>

      <div className="p-6">
        <ActionForm
          action={requestPasswordResetAction}
          submitLabel={t.auth.forgotSend}
          pendingLabel={t.auth.forgotSending}
          submitClassName="gt-btn gt-btn-lg w-full"
        >
          <div>
            <label className="label" htmlFor="who">
              {t.auth.forgotWho}
            </label>
            <input
              id="who"
              name="who"
              required
              maxLength={254}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              className="field font-mono text-base tracking-wide"
              placeholder={t.auth.forgotWho}
            />
          </div>
        </ActionForm>

        <p className="mt-6 text-center text-sm text-ink-300">
          <Link href="/login" className="gt-link">
            {t.auth.resetBack}
          </Link>
        </p>
      </div>
    </div>
  );
}
