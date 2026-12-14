import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/i18n";
import { loginAction } from "@/lib/actions";
import { ActionForm, Alert } from "@/components/form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.auth.loginTitle };
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  const [t, user, query] = await Promise.all([getT(), getCurrentUser(), searchParams]);
  if (user) redirect("/panel");

  return (
    <div className="gt-panel overflow-hidden">
      {/* Title strip of the in-game login dialog */}
      <div className="gt-dialog-head px-6 py-5 text-center">
        <h1 className="gt-title text-2xl">{t.auth.loginTitle}</h1>
        <p className="mt-1 text-sm text-white/90">{t.auth.loginSubtitle}</p>
      </div>

      <div className="p-6">
        {query.reset === "1" && (
          <div className="mb-4">
            <Alert kind="ok">{t.auth.resetDone}</Alert>
          </div>
        )}
        <ActionForm
          action={loginAction}
          submitLabel={t.common.login}
          pendingLabel={t.auth.signingIn}
          submitClassName="gt-btn gt-btn-lg w-full"
        >
          <div>
            <label className="label" htmlFor="growId">
              {t.auth.growId}
            </label>
            <input
              id="growId"
              name="growId"
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              className="field font-mono text-base tracking-wide"
              placeholder={t.auth.growId}
            />
          </div>

          <div>
            <label className="label" htmlFor="password">
              {t.auth.password}
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="field"
              placeholder="********"
            />
          </div>

          {/*
            If unchecked the session lives 12 hours - so the account does not stay
            open on a shared device. If checked, 60 days.
          */}
          <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm text-ink-200">
            <input
              type="checkbox"
              name="remember"
              value="1"
              defaultChecked
              className="h-5 w-5 shrink-0"
            />
            {t.auth.rememberMe}
          </label>
        </ActionForm>

        <p className="mt-4 text-center text-sm">
          <Link href="/forgot" className="gt-link">
            {t.auth.forgotLink}
          </Link>
        </p>

        <p className="mt-4 text-center text-sm text-ink-300">
          {t.auth.noAccount}{" "}
          <Link href="/register" className="gt-link">
            {t.auth.createFree}
          </Link>
        </p>
      </div>
    </div>
  );
}
