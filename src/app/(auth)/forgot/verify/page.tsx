import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { readReset } from "@/lib/password-reset";
import { cancelResetAction, resetPasswordAction } from "@/lib/recovery-actions";
import { getT } from "@/i18n";
import { ActionForm } from "@/components/form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.auth.resetTitle };
}

/** The reset code and the new password. */
export default async function ResetPage() {
  if (await getCurrentUser()) redirect("/panel/settings");
  const who = await readReset();
  if (!who) redirect("/forgot");
  const t = await getT();

  return (
    <div className="gt-panel overflow-hidden">
      <div className="gt-dialog-head px-6 py-5 text-center">
        <h1 className="gt-title text-2xl">{t.auth.resetTitle}</h1>
        <p className="mt-1 text-sm text-white/90">{t.auth.resetSubtitle}</p>
      </div>

      <div className="p-6">
        <div className="gt-well mb-5 px-4 py-3 text-sm">
          <p className="font-mono font-bold text-ink-100">{who}</p>
        </div>

        <ActionForm
          action={resetPasswordAction}
          submitLabel={t.auth.resetSubmit}
          pendingLabel="..."
          submitClassName="gt-btn gt-btn-lg w-full"
        >
          <div>
            <label className="label" htmlFor="code">
              {t.auth.otpCode}
            </label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              autoFocus
              required
              autoComplete="one-time-code"
              className="field text-center font-mono text-2xl tracking-[0.4em]"
              placeholder="000000"
            />
          </div>
          <div>
            <label className="label" htmlFor="next">
              {t.auth.newPassword}
            </label>
            <input id="next" name="next" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className="field" placeholder="********" />
          </div>
          <div>
            <label className="label" htmlFor="again">
              {t.auth.passwordAgain}
            </label>
            <input id="again" name="again" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className="field" placeholder="********" />
          </div>
        </ActionForm>

        <form action={cancelResetAction} className="mt-4">
          <button type="submit" className="gt-text-btn w-full">
            {t.common.cancel}
          </button>
        </form>
      </div>
    </div>
  );
}
