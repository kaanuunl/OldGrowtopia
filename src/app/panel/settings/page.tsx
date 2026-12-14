import type { Metadata } from "next";
import { tokenBalance } from "@/lib/tokens";
import { requireUser } from "@/lib/auth";
import { gameView } from "@/lib/game-view";
import { getPlan } from "@/lib/plans";
import { num } from "@/lib/format";
import { getLocale, getT } from "@/i18n";
import { changePasswordAction, deleteAccountAction, logoutEverywhereAction, updateProfileAction } from "@/lib/actions";
import { mailAvailableAction, savePrefsAction } from "@/lib/settings-actions";
import { parsePrefs } from "@/lib/prefs";
import { db } from "@/lib/db";
import { RoleName } from "@/components/role-name";
import { ActionForm, ConfirmButton } from "@/components/form";
import { LocaleChoice } from "@/components/locale-switcher";
import { OtpSettings } from "@/components/otp-settings";
import { GameOtpSettings } from "@/components/game-otp-settings";
import { DiscordSettings } from "@/components/discord-settings";
import { isStaff } from "@/lib/roles";
import { shortDate } from "@/lib/datetime";
import { gameTitles } from "@/lib/game-db";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.settings.title };
}

export default async function SettingsPage() {
  const [user, t, locale, mailAvailable] = await Promise.all([
    requireUser(),
    getT(),
    getLocale(),
    mailAvailableAction(),
  ]);
  const plan = getPlan(user.plan);

  /* The level is read from the GAME - so the account summary shows the real value. */
  const game = await gameView(user);

  // UI preferences live on the account, not in a cookie
  const prefs = parsePrefs(
    (await db.user.findUnique({ where: { id: user.id }, select: { prefs: true } }))?.prefs,
  );

  const myTitles = (await gameTitles([user.growId])).get(user.growId.toLowerCase()) ?? 0;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="gt-title text-2xl sm:text-3xl">{t.settings.title}</h1>
      </header>

      {/* GrowID */}
      <section className="gt-panel p-6">
        <h2 className="gt-h2">{t.settings.growIdTitle}</h2>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <span className="grid h-14 w-14 place-items-center rounded-xl bg-gradient-to-b from-grass-400 to-grass-600 text-xl font-extrabold text-night-950 pixel-edge">
            {user.growId.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <RoleName growId={user.growId} role={user.role} size="md" titles={myTitles} />
          </div>
        </div>
      </section>

      {/* Language */}
      <section className="gt-panel p-6">
        <h2 className="gt-h2">{t.settings.languageTitle}</h2>
        <div className="mt-4">
          <LocaleChoice current={locale} />
        </div>
      </section>

      {/*
        UI preferences.

        The language was already written to the account; the price unit, page
        size, sort order and chat panel were stored nowhere and reset on every
        refresh. All of them are now inside `User.prefs`.
      */}
      <section className="gt-panel p-6">
        <h2 className="gt-h2">
          {t.settings.prefsTitle}
        </h2>

        <div className="mt-4 max-w-xl">
          <ActionForm
            action={savePrefsAction}
            submitLabel={t.common.save}
            submitClassName="btn btn-ghost btn-sm"
          >
            {/* Checkboxes are not sent when unchecked, so this is how we tell the form arrived */}
            <input type="hidden" name="prefsSubmitted" value="1" />

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="pref-unit">
                  {t.settings.prefUnit}
                </label>
                <select id="pref-unit" name="unit" defaultValue={prefs.unit} className="field">
                  <option value="AUTO">{t.settings.prefUnitAuto}</option>
                  <option value="WL">World Lock</option>
                  <option value="DL">Diamond Lock</option>
                  <option value="BGL">Blue Gem Lock</option>
                </select>
              </div>

              <div>
                <label className="label" htmlFor="pref-perpage">
                  {t.settings.prefPerPage}
                </label>
                <select
                  id="pref-perpage"
                  name="perPage"
                  defaultValue={String(prefs.perPage)}
                  className="field"
                >
                  <option value="25">25</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="label" htmlFor="pref-sort">
                  {t.settings.prefSort}
                </label>
                <select id="pref-sort" name="sort" defaultValue={prefs.sort} className="field">
                  <option value="price">{t.items.sortPriceDesc}</option>
                  <option value="priceAsc">{t.items.sortPriceAsc}</option>
                  <option value="change">{t.items.sortChangeDesc}</option>
                  <option value="changeAsc">{t.items.sortChangeAsc}</option>
                  <option value="rarity">{t.items.sortRarity}</option>
                  <option value="name">{t.items.sortName}</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-ink-300">
              <input
                type="checkbox"
                name="onlyPriced"
                defaultChecked={prefs.onlyPriced}
                className="h-4 w-4 accent-grass-400"
              />
              {t.settings.prefOnlyPriced}
            </label>

            <label className="flex items-center gap-2.5 text-sm text-ink-300">
              <input
                type="checkbox"
                name="chatOpen"
                defaultChecked={prefs.chatOpen}
                className="h-4 w-4 accent-grass-400"
              />
              {t.settings.prefChatOpen}
            </label>
          </ActionForm>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Recovery email */}
        <section className="gt-panel p-6">
          <h2 className="gt-h2">
            {t.settings.recoveryEmail}
          </h2>
          <div className="mt-4">
            <ActionForm action={updateProfileAction} submitLabel={t.common.save} submitClassName="btn btn-ghost">
              <div>
                <label className="label" htmlFor="email">
                  {t.auth.email}{" "}
                  <span className="font-normal normal-case tracking-normal text-ink-500">
                    ({t.common.optional})
                  </span>
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  defaultValue={user.email ?? ""}
                  className="field"
                  placeholder={t.settings.emailPlaceholder}
                />
              </div>
              <div>
                <label className="label" htmlFor="emailCurrentPassword">
                  {t.settings.emailPasswordLabel}
                </label>
                <input id="emailCurrentPassword" name="currentPassword" type="password" autoComplete="current-password" maxLength={1024} className="field" placeholder="********" />
              </div>
            </ActionForm>
          </div>
        </section>

        {/* Password */}
        <section className="gt-panel p-6">
          <h2 className="gt-h2">
            {t.settings.changePassword}
          </h2>
          <div className="mt-4">
            <ActionForm
              action={changePasswordAction}
              submitLabel={t.settings.updatePassword}
              submitClassName="btn btn-ghost"
              resetOnSuccess
            >
              <div>
                <label className="label" htmlFor="current">
                  {t.settings.currentPassword}
                </label>
                <input
                  id="current"
                  name="current"
                  type="password"
                  required
                  autoComplete="current-password"
                  className="field"
                />
              </div>
              <div>
                <label className="label" htmlFor="next">
                  {t.settings.newPassword}
                </label>
                <input
                  id="next"
                  name="next"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  className="field"
                  placeholder={t.settings.passwordMin}
                />
              </div>
            </ActionForm>
          </div>
        </section>
      </div>

      {/* Email OTP */}
      <OtpSettings user={user} mailAvailable={mailAvailable} />
      {isStaff(user.role) && <GameOtpSettings user={user} />}

      {/* Discord: link with a code typed into the bot's /link */}
      <DiscordSettings user={user} />

      {/* Devices: several at once; logging out on one leaves the others signed in */}
      <section className="gt-panel p-6">
        <h2 className="gt-h2">{t.settings.sessionsTitle}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-400">{t.settings.sessionsEverywhere}</p>
        <form action={logoutEverywhereAction} className="mt-5">
          <ConfirmButton message={t.settings.logoutEverywhereConfirm} className="btn btn-ghost">
            {t.settings.logoutEverywhere}
          </ConfirmButton>
        </form>
      </section>

      {/* Account summary */}
      <section className="gt-panel p-6">
        <h2 className="gt-h2">
          {t.settings.accountSummary}
        </h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            [t.settings.plan, plan.name],
            [t.panel.level, String(game.level)],
            [t.settings.tokens, `${num(tokenBalance(user))} OT`],
            [t.settings.wlBalance, num(user.worldLocks)],
            [t.settings.memberSince, shortDate(user.createdAt, t.locale)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-white/8 bg-white/3 px-4 py-3">
              <dt className="gt-caption">{k}</dt>
              <dd className="mt-1 font-bold">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Danger zone */}
      <section className="card border-lava-400/25 p-6">
        <h2 className="gt-h2 text-lava-400">{t.settings.dangerZone}</h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-400">{t.settings.dangerBody}</p>
        {/* The current password is required: a borrowed session cannot delete the account */}
        <ActionForm action={deleteAccountAction} className="mt-5 max-w-sm space-y-3">
          <div>
            <label className="label" htmlFor="delete-password">
              {t.settings.currentPassword}
            </label>
            <input
              id="delete-password"
              name="password"
              type="password"
              required
              maxLength={1024}
              autoComplete="current-password"
              className="field"
            />
          </div>
          <ConfirmButton message={t.settings.deleteConfirm} className="gt-btn gt-btn-red">
            {t.settings.deleteAccount}
          </ConfirmButton>
        </ActionForm>
      </section>
    </div>
  );
}
