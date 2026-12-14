import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { decrypt } from "@/lib/crypto";
import { readSignup } from "@/lib/signup";
import { cancelSignupAction, resendSignupAction, verifySignupAction } from "@/lib/signup-actions";
import { getT } from "@/i18n";
import { ActionForm } from "@/components/form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.auth.signupVerifyTitle };
}

/** Masking: demo@example.com -> d***@example.com */
function maskEmail(email: string) {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  return `${name.slice(0, 1)}${"*".repeat(Math.max(name.length - 1, 1))}@${domain}`;
}

/** Signing up, step two: the code mailed to the address creates the GrowID. */
export default async function SignupVerifyPage() {
  if (await getCurrentUser()) redirect("/panel");
  const id = await readSignup();
  const pending = id ? await db.pendingSignup.findUnique({ where: { id }, select: { growId: true, email: true, expiresAt: true } }) : null;
  if (!pending || pending.expiresAt < new Date()) redirect("/register");
  const [t, email] = [await getT(), decrypt(pending.email)];

  return (
    <div className="gt-panel overflow-hidden">
      <div className="gt-dialog-head px-6 py-5 text-center">
        <h1 className="gt-title text-2xl">{t.auth.signupVerifyTitle}</h1>
        <p className="mt-1 text-sm text-white/90">{t.auth.signupVerifySubtitle}</p>
      </div>

      <div className="p-6">
        <div className="gt-well mb-5 px-4 py-3 text-sm">
          <p className="font-mono font-bold text-ink-100">{pending.growId}</p>
          {email && <p className="mt-0.5 text-xs text-ink-400">{maskEmail(email)}</p>}
        </div>

        <ActionForm
          action={verifySignupAction}
          submitLabel={t.auth.otpVerify}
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
        </ActionForm>

        <div className="mt-4">
          <ActionForm action={resendSignupAction} submitLabel={t.auth.signupResend} pendingLabel="..." submitClassName="btn btn-ghost w-full">
            <span />
          </ActionForm>
        </div>

        <form action={cancelSignupAction} className="mt-4">
          <button type="submit" className="gt-text-btn w-full">
            {t.auth.signupCancel}
          </button>
        </form>
      </div>
    </div>
  );
}
