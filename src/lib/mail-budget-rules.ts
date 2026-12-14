/**
 * Mail budget rules - pure, so they can be tested without a database
 * (scripts/test-mail-budget.ts). The bookkeeping is in mail-budget.ts.
 *
 *   site-wide        MAIL_DAILY_LIMIT mails per rolling 24 h (default 400,
 *                    below Gmail's ~500 cap)
 *   settings codes   (verify the e-mail / turn two-step off / reset the
 *                    password) at most half of
 *                    that, so LOGIN codes always keep room
 *   per account      6 settings codes and 20 login codes per 24 h
 */
export type MailPurpose = "LOGIN" | "VERIFY" | "DISABLE" | "RESET" | "NOTICE" | "SIGNUP";
export type MailLimits = { daily: number; settingsDaily: number; perUserSettings: number; perUserLogin: number };
export type MailUsage = { all: number; settings: number; userSettings: number; userLogin: number };
export type MailVerdict = { ok: true } | { ok: false; scope: "site" | "account"; retryMinutes: number };

export const MAIL_WINDOW_HOURS = 24;
const DEFAULT_DAILY = 400;

export function mailLimits(env: Record<string, string | undefined> = process.env): MailLimits {
  const raw = Number(env.MAIL_DAILY_LIMIT);
  const daily = Number.isInteger(raw) && raw >= 10 && raw <= 100_000 ? raw : DEFAULT_DAILY;
  return { daily, settingsDaily: Math.floor(daily / 2), perUserSettings: 6, perUserLogin: 20 };
}

/** UTC hour bucket, e.g. "2026-10-10T07"; sorts in time order. */
export function mailHourKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 13);
}

/**
 * May one more mail of `purpose` go out? The per-account limit is checked
 * first: one noisy account is told about its own limit, not the site's.
 */
export function judgeMail(purpose: MailPurpose, usage: MailUsage, limits: MailLimits): MailVerdict {
  /* A notice ("your password was changed") follows something the owner did: only the site cap applies */
  if (purpose === "NOTICE") return usage.all >= limits.daily ? { ok: false, scope: "site", retryMinutes: 60 } : { ok: true };
  const login = purpose === "LOGIN";
  if (login ? usage.userLogin >= limits.perUserLogin : usage.userSettings >= limits.perUserSettings) {
    return { ok: false, scope: "account", retryMinutes: MAIL_WINDOW_HOURS * 60 };
  }
  if (usage.all >= limits.daily || (!login && usage.settings >= limits.settingsDaily)) {
    return { ok: false, scope: "site", retryMinutes: 60 };
  }
  return { ok: true };
}
