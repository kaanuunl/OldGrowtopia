import { toggleGameOtpAction } from "@/lib/settings-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { getT } from "@/i18n";

/**
 * Staff only: an e-mailed code at every game login (src/lib/game-otp.ts).
 * On needs a verified e-mail; off needs the password.
 */
export async function GameOtpSettings({ user }: { user: { email: string | null; emailVerified: boolean; gameOtp: boolean } }) {
  const t = await getT();
  return (
    <section className="gt-panel p-6" data-game-otp={user.gameOtp ? "on" : "off"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="gt-h2">{t.settings.gameOtpTitle}</h2>
        <span className={`chip ${user.gameOtp ? "border-gem-400/30 bg-gem-400/10 text-gem-400" : "border-white/10 text-ink-500"}`}>
          {user.gameOtp ? t.settings.gameOtpOn : t.settings.gameOtpOff}
        </span>
      </div>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-400">{t.settings.gameOtpBody}</p>
      {!user.email || !user.emailVerified ? (
        <p className="mt-4 rounded-lg border border-gold-400/25 bg-gold-400/8 px-4 py-3 text-sm text-ink-300">{t.settings.otpNeedEmail}</p>
      ) : user.gameOtp ? (
        <ActionForm action={toggleGameOtpAction} className="mt-4 flex flex-wrap items-end gap-3">
          <input type="hidden" name="enable" value="0" />
          <div className="min-w-56 flex-1">
            <label className="label" htmlFor="gameOtpPassword">{t.settings.gameOtpPassword}</label>
            <input id="gameOtpPassword" name="password" type="password" required autoComplete="current-password" className="field" />
          </div>
          <SubmitButton className="btn btn-sm" pendingLabel="...">{t.settings.gameOtpDisable}</SubmitButton>
        </ActionForm>
      ) : (
        <ActionForm action={toggleGameOtpAction} className="mt-4">
          <input type="hidden" name="enable" value="1" />
          <SubmitButton className="btn btn-sm btn-primary" pendingLabel="...">{t.settings.gameOtpEnable}</SubmitButton>
        </ActionForm>
      )}
    </section>
  );
}
