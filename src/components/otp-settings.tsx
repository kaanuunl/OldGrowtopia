import { sendOtpAction, toggleOtpAction, verifyOtpAction } from "@/lib/settings-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { getT } from "@/i18n";

/**
 * Email verification and two-step login.
 * Entirely optional; if SMTP is not configured the section comes up disabled with an explanation.
 */
export async function OtpSettings({
  user,
  mailAvailable,
}: {
  user: { email: string | null; emailVerified: boolean; otpEnabled: boolean };
  mailAvailable: boolean;
}) {
  const t = await getT();

  return (
    <section className="gt-panel p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="gt-h2">{t.settings.otpTitle}</h2>
        <div className="flex items-center gap-2">
          <span
            className={`chip ${
              user.emailVerified
                ? "border-grass-400/30 bg-grass-400/10 text-grass-400"
                : "border-white/10 text-ink-500"
            }`}
          >
            {user.emailVerified ? t.settings.otpVerified : t.settings.otpNotVerified}
          </span>
          <span
            className={`chip ${
              user.otpEnabled ? "border-gem-400/30 bg-gem-400/10 text-gem-400" : "border-white/10 text-ink-500"
            }`}
          >
            {user.otpEnabled ? t.settings.otpEnabled : t.settings.otpDisabled}
          </span>
        </div>
      </div>

      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-400">{t.settings.otpBody}</p>

      {!user.email ? (
        <p className="mt-4 rounded-lg border border-gold-400/25 bg-gold-400/8 px-4 py-3 text-sm text-ink-300">
          {t.settings.otpNeedEmail}
        </p>
      ) : !mailAvailable ? (
        <p className="mt-4 rounded-lg border border-gold-400/25 bg-gold-400/8 px-4 py-3 text-sm text-ink-300">
          {t.settings.otpNotConfigured}
        </p>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          {/* 1. Send the code */}
          <div className="rounded-lg border border-white/8 bg-white/3 p-4">
            <p className="gt-caption">1 · {t.auth.otpCode}</p>
            <p className="mt-1.5 text-xs text-ink-500">{user.email}</p>
            <div className="mt-3">
              <ActionForm action={sendOtpAction} className="space-y-2">
                <input type="hidden" name="purpose" value={user.otpEnabled ? "DISABLE" : "VERIFY"} />
                <SubmitButton className="gt-btn gt-btn-blue gt-btn-sm gt-btn-block" pendingLabel="...">
                  {t.settings.otpSendCode}
                </SubmitButton>
              </ActionForm>
            </div>
          </div>

          {/* 2. Verify the code */}
          <div className="rounded-lg border border-white/8 bg-white/3 p-4">
            <p className="gt-caption">
              2 · {t.settings.otpEnterCode}
            </p>
            <div className="mt-3">
              <ActionForm action={verifyOtpAction} className="space-y-3" resetOnSuccess>
                <input type="hidden" name="purpose" value={user.otpEnabled ? "DISABLE" : "VERIFY"} />
                <input
                  name="code"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  className="field text-center font-mono text-lg tracking-[0.4em]"
                  placeholder="000000"
                  aria-label={t.settings.otpEnterCode}
                />
                <SubmitButton className="btn btn-primary btn-sm w-full" pendingLabel="...">
                  {user.otpEnabled ? t.settings.otpDisable : t.settings.otpVerify}
                </SubmitButton>
              </ActionForm>
            </div>
          </div>
        </div>
      )}

      {/*
        Turning on happens here; turning off is ONLY with the code sent to the email
        (steps 1-2 above, purpose DISABLE). Switching off with one click let a
        borrowed session remove the second step.
      */}
      {user.email && user.emailVerified && mailAvailable && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-4">
          <p className="text-sm text-ink-400">
            {user.otpEnabled ? t.settings.otpDisableNeedsCode : t.settings.otpDisabled}
          </p>
          {!user.otpEnabled && (
            <ActionForm action={toggleOtpAction} className="contents">
              <input type="hidden" name="enable" value="1" />
              <SubmitButton className="btn btn-sm btn-primary" pendingLabel="...">
                {t.settings.otpEnable}
              </SubmitButton>
            </ActionForm>
          )}
        </div>
      )}
    </section>
  );
}
