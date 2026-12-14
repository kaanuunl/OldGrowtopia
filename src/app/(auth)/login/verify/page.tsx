import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { decrypt } from "@/lib/crypto";
import { readPendingLogin } from "@/lib/login-otp";
import { cancelPendingLoginAction, verifyLoginOtpAction } from "@/lib/actions";
import { getT } from "@/i18n";
import { ActionForm } from "@/components/form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.auth.otpTitle };
}

/** Masking: demo@example.com -> d***@example.com */
function maskEmail(email: string) {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  return `${name.slice(0, 1)}${"*".repeat(Math.max(name.length - 1, 1))}@${domain}`;
}

export default async function LoginVerifyPage() {
  if (await getCurrentUser()) redirect("/panel");

  const pending = await readPendingLogin();
  if (!pending) redirect("/login");
  const pendingId = pending.userId;

  const [t, user] = await Promise.all([
    getT(),
    db.user.findUnique({ where: { id: pendingId }, select: { growId: true, email: true, sessionVersion: true, banned: true } }),
  ]);

  if (!user || user.banned || user.sessionVersion !== pending.sessionVersion) redirect("/login");
  const email = decrypt(user.email);

  return (
    <div className="gt-panel overflow-hidden">
      <div className="gt-dialog-head px-6 py-5 text-center">
        <h1 className="gt-title text-2xl">{t.auth.otpTitle}</h1>
        <p className="mt-1 text-sm text-white/90">{t.auth.otpSubtitle}</p>
      </div>

      <div className="p-6">
        <div className="gt-well mb-5 px-4 py-3 text-sm">
          <p className="font-mono font-bold text-ink-100">{user.growId}</p>
          {email && <p className="mt-0.5 text-xs text-ink-400">{maskEmail(email)}</p>}
        </div>

        <ActionForm
          action={verifyLoginOtpAction}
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

        <form action={cancelPendingLoginAction} className="mt-4">
          <button type="submit" className="gt-text-btn w-full">
            {t.common.cancel}
          </button>
        </form>
      </div>
    </div>
  );
}
