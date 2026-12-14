import "server-only";
import { db } from "@/lib/db";
import { recordSiteSecurityEvent } from "@/lib/security-events";
import { MAIL_WINDOW_HOURS, judgeMail, mailHourKey, mailLimits, type MailPurpose, type MailVerdict } from "@/lib/mail-budget-rules";

export type { MailPurpose, MailVerdict } from "@/lib/mail-budget-rules";

/*
  MAIL BUDGET - how many verification e-mails may leave the site.

  The SMTP account has a sending cap (Gmail: about 500 recipients per rolling
  24 hours). Once it is used up every code fails, including the LOGIN codes a
  two-step account needs to sign in at all. Without a budget one player could
  burn it on purpose: point the account's e-mail at someone else's inbox, ask
  for "verify" codes, delete the account, register again, repeat. That is mail
  bombing for the victim and a sign-in outage for everyone else.

  The site-wide count lives in AppSetting hour buckets
  (`mail.sent.<all|settings>.<YYYY-MM-DDTHH>`), not in the EmailOtp rows:
  those rows disappear with a deleted account. Per-account counts do come from
  EmailOtp rows (a deleted account cannot ask for codes any more).

  The rules themselves are pure (mail-budget-rules.ts) and tested by
  scripts/test-mail-budget.ts.
*/

const HOUR = 3_600_000;
const SETTINGS_PURPOSES = ["VERIFY", "DISABLE", "RESET"];

/** Sum of one kind's hour buckets over the last 24 hours. */
async function siteCount(tx: Pick<typeof db, "appSetting">, kind: "all" | "settings", now: number): Promise<number> {
  const rows = await tx.appSetting.findMany({
    where: { key: { gte: `mail.sent.${kind}.${mailHourKey(now - (MAIL_WINDOW_HOURS - 1) * HOUR)}`, lte: `mail.sent.${kind}.${mailHourKey(now)}` } },
    select: { value: true },
  });
  return rows.reduce((sum, r) => sum + (Number.parseInt(r.value, 10) || 0), 0);
}

let lastPrune = 0;
/** Buckets older than two days are no longer read; drop them now and then. */
async function pruneBuckets(now: number) {
  if (now - lastPrune < HOUR) return;
  lastPrune = now;
  const old = mailHourKey(now - 2 * MAIL_WINDOW_HOURS * HOUR);
  await db.appSetting.deleteMany({
    where: { OR: (["all", "settings"] as const).map((kind) => ({ key: { startsWith: `mail.sent.${kind}.`, lt: `mail.sent.${kind}.${old}` } })) },
  }).catch(() => undefined);
}

/** One Security Center note per scope and purpose per hour, not one per refused request. */
const noted = new Map<string, number>();
async function noteRefusal(user: { id: string; growId: string }, purpose: MailPurpose, verdict: Extract<MailVerdict, { ok: false }>, now: number) {
  const key = `${verdict.scope}:${purpose}:${verdict.scope === "account" ? user.id : "site"}`;
  if (now - (noted.get(key) ?? 0) < HOUR) return;
  noted.set(key, now);
  if (noted.size > 1000) noted.clear();
  await recordSiteSecurityEvent({
    kind: "SITE_MAIL_BUDGET",
    userId: user.id,
    growId: user.growId,
    actor: user.growId,
    detail: verdict.scope === "site"
      ? `Site-wide verification mail budget reached; ${purpose} code for ${user.growId} not sent. Check for mail abuse (many accounts asking for codes).`
      : `${user.growId} reached the per-account ${purpose === "LOGIN" ? "login" : "settings"} code limit for 24 hours; code not sent.`,
  });
}

/**
 * Reserves one verification e-mail for `user`, or says why not.
 *
 * Call it right before creating the EmailOtp row and sending. The check and
 * the counting happen in one transaction (the site database has a single
 * connection, so parallel requests are serialized).
 */
export async function reserveMail(user: { id: string; growId: string }, purpose: MailPurpose, now = Date.now()): Promise<MailVerdict> {
  const limits = mailLimits();
  const since = new Date(now - MAIL_WINDOW_HOURS * HOUR);
  let verdict: MailVerdict;
  try {
    verdict = await db.$transaction(async (tx) => {
      const usage = {
        all: await siteCount(tx, "all", now),
        settings: await siteCount(tx, "settings", now),
        userSettings: await tx.emailOtp.count({ where: { userId: user.id, purpose: { in: SETTINGS_PURPOSES }, createdAt: { gte: since } } }),
        userLogin: await tx.emailOtp.count({ where: { userId: user.id, purpose: "LOGIN", createdAt: { gte: since } } }),
      };
      const judged = judgeMail(purpose, usage, limits);
      if (!judged.ok) return judged;
      for (const kind of purpose === "LOGIN" || purpose === "NOTICE" ? (["all"] as const) : (["all", "settings"] as const)) {
        const key = `mail.sent.${kind}.${mailHourKey(now)}`;
        const row = await tx.appSetting.findUnique({ where: { key }, select: { value: true } });
        const next = String((Number.parseInt(row?.value ?? "0", 10) || 0) + 1);
        await tx.appSetting.upsert({ where: { key }, create: { key, value: next }, update: { value: next } });
      }
      return judged;
    });
  } catch (err) {
    // The budget must not lock everyone out when its own bookkeeping fails
    console.error("[mail-budget] check failed, allowing this mail:", err);
    return { ok: true };
  }
  if (verdict.ok) {
    await pruneBuckets(now);
    return verdict;
  }
  if (verdict.scope === "account") {
    // The limit lifts when this account's oldest counted code leaves the 24-hour window
    const oldest = await db.emailOtp.findFirst({
      where: { userId: user.id, createdAt: { gte: since }, ...(purpose === "LOGIN" ? { purpose: "LOGIN" } : { purpose: { in: SETTINGS_PURPOSES } }) },
      orderBy: { createdAt: "asc" }, select: { createdAt: true },
    }).catch(() => null);
    if (oldest) verdict = { ...verdict, retryMinutes: Math.max(1, Math.ceil((oldest.createdAt.getTime() + MAIL_WINDOW_HOURS * HOUR - now) / 60_000)) };
  }
  await noteRefusal(user, purpose, verdict, now);
  return verdict;
}
