import "server-only";
import { db } from "@/lib/db";
import { isStaff } from "@/lib/roles";
import { clientIp } from "@/lib/rate-limit";
import { browserAccounts, seenAccountHash } from "@/lib/session";
import { effectiveSecurityControl, effectiveSiteSecurityRule, recordSiteSecurityEvent } from "@/lib/security-events";
import { flushModerationOutbox, queueGameModeration } from "@/lib/moderation-sync";
import { getSetting, setSetting } from "@/lib/site-settings";

/**
 * Website abuse evidence.
 *
 * Suspicious signals (failed logins, receipt reuse, velocity...) are staff
 * review only. Tampering kinds follow their rule in `security_rules`:
 * an event counts toward the automatic ban only when the rule is proven AND
 * the founder set it to "enforce". Even then a request is NOT counted when it
 * is explainable without tampering: an identical repeat within a few seconds
 * (double click, network retry) or a stale page of another account that was
 * signed in on the same browser. Staff are never banned automatically.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Suspicious-activity thresholds - staff review only, never a ban. */
export const SUSPICIOUS_THRESHOLDS = {
  /** Wrong passwords for one existing account. */
  failedLoginsPerAccount: { count: 5, windowMs: 15 * MINUTE },
  /** Wrong passwords from one address, any account. */
  failedLoginsPerIp: { count: 15, windowMs: 15 * MINUTE },
  /** Wrong two-step codes for one account. */
  failedOtpPerAccount: { count: 4, windowMs: 15 * MINUTE },
  /** Wrong current password when changing the password or deleting the account. */
  failedPasswordChecks: { count: 3, windowMs: 15 * MINUTE },
  /** Accounts created from one address. */
  registrationsPerIp: { count: 3, windowMs: HOUR },
  /** Different accounts signing in from one address. */
  accountsPerIp: { count: 4, windowMs: HOUR },
  /** OldToken top-up requests by one account. */
  topUpRequests: { count: 3, windowMs: DAY },
  /** OldToken -> World Lock / Gem exchanges by one account. */
  exchangePurchases: { count: 8, windowMs: HOUR },
  /** Withdrawal requests by one account. */
  payoutRequests: { count: 3, windowMs: DAY },
} as const;

/** Tampering kinds; how each one is handled is the founder's rule (`security_rules`). */
export type TamperKind = "SITE_INVALID_REQUEST" | "SITE_FOREIGN_RESOURCE" | "SITE_PRIVILEGE_ESCALATION" | "SITE_GAME_TOKEN_INJECTION";

/** Critical audit kinds written by moderation. */
export const AUTO_BAN_KIND = "AUTO_BAN";
export const BAN_LIFTED_KIND = "BAN_LIFTED";
export const STAFF_BAN_KIND = "STAFF_BAN";

export type SecurityActor = { id: string; growId: string; role: string };

/* ------------------------------------------------------------------ */
/* In-memory sliding windows (per process; signals are review-only)     */
/* ------------------------------------------------------------------ */

const hits = new Map<string, number[]>();
const members = new Map<string, Map<string, number>>();
const emitted = new Map<string, number>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < MINUTE) return;
  lastSweep = now;
  for (const [key, list] of hits) if (!list.length || now - list[list.length - 1] > DAY) hits.delete(key);
  for (const [key, map] of members) {
    for (const [member, at] of map) if (now - at > DAY) map.delete(member);
    if (!map.size) members.delete(key);
  }
  for (const [key, at] of emitted) if (now - at > DAY) emitted.delete(key);
  // Hard caps: forged addresses must not grow memory without bound
  for (const map of [hits, members, emitted] as Map<string, unknown>[]) if (map.size > 50_000) map.clear();
}

/** Counts one occurrence and returns how many fall inside the window. */
function bump(key: string, windowMs: number, now = Date.now()): number {
  sweep(now);
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length;
}

/** Counts distinct members (e.g. accounts per address) seen inside the window. */
function bumpDistinct(key: string, member: string, windowMs: number, now = Date.now()): number {
  sweep(now);
  const map = members.get(key) ?? new Map<string, number>();
  map.set(member, now);
  for (const [m, at] of map) if (now - at >= windowMs) map.delete(m);
  members.set(key, map);
  return map.size;
}

/** True once per key and window: a review row per incident, not per request. */
function firstInWindow(key: string, windowMs: number, now = Date.now()): boolean {
  const last = emitted.get(key);
  if (last !== undefined && now - last < windowMs) return false;
  emitted.set(key, now);
  return true;
}

/** Quoted, length-limited copy of an untrusted value for event details. */
export function describe(value: unknown): string {
  const text = typeof value === "string" ? value : value === null || value === undefined ? String(value) : JSON.stringify(value) ?? String(value);
  return JSON.stringify(text.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 60));
}

async function requestIp(): Promise<string> {
  try {
    return await clientIp();
  } catch {
    return "unknown";
  }
}

const minutes = (ms: number) => `${Math.round(ms / MINUTE)} min`;

/* ------------------------------------------------------------------ */
/* Suspicious (review only)                                             */
/* ------------------------------------------------------------------ */

async function suspicious(input: {
  kind: string;
  key: string;
  windowMs: number;
  user?: { id: string; growId: string } | null;
  growId?: string;
  detail: string;
}) {
  if (!firstInWindow(`${input.kind}:${input.key}`, input.windowMs)) return;
  await recordSiteSecurityEvent({
    kind: input.kind,
    userId: input.user?.id,
    growId: input.user?.growId ?? input.growId,
    actor: input.user?.growId ?? "",
    detail: input.detail,
  });
}

/** Wrong password on the site login (or the game login page). */
export async function noteFailedLogin(input: { attempted: string; user: { id: string; growId: string } | null; channel?: "site" | "game" }) {
  const ip = await requestIp();
  const now = Date.now();
  const where = input.channel === "game" ? "game login page" : "website";
  const { failedLoginsPerIp: perIp, failedLoginsPerAccount: perAccount } = SUSPICIOUS_THRESHOLDS;

  const fromIp = bump(`login-ip:${ip}`, perIp.windowMs, now);
  if (fromIp >= perIp.count) {
    await suspicious({
      kind: "LOGIN_FAILURES_IP",
      key: ip,
      windowMs: perIp.windowMs,
      detail: `${fromIp} failed logins from ${ip} within ${minutes(perIp.windowMs)} (${where}); last GrowID tried ${describe(input.attempted)}`,
    });
  }
  if (input.user) {
    const forAccount = bump(`login-account:${input.user.id}`, perAccount.windowMs, now);
    if (forAccount >= perAccount.count) {
      await suspicious({
        kind: "LOGIN_FAILURES",
        key: input.user.id,
        windowMs: perAccount.windowMs,
        user: input.user,
        detail: `${forAccount} wrong passwords within ${minutes(perAccount.windowMs)} (${where}); last attempt from ${ip}`,
      });
    }
  }
}

/**
 * A staff account signing in from an address it has never used is the first
 * sign of a stolen password: it is listed under "Possible breaches" in the
 * Security Center. The first address ever seen is only learned. Never a ban.
 */
async function noteStaffAddress(user: { id: string; growId: string }, ip: string) {
  if (!ip || ip === "unknown") return;
  const key = `security.staffIps.${user.id}`;
  let known: string[] = [];
  try { known = JSON.parse((await getSetting(key)) ?? "[]") as string[]; } catch { known = []; }
  if (known.includes(ip)) return;
  if (known.length > 0) {
    await recordSiteSecurityEvent({
      kind: "SITE_STAFF_NEW_ADDRESS", critical: true, growId: user.growId, actor: user.growId,
      detail: `Staff account ${user.growId} signed in from ${ip}, an address it has never used before. If this wasn't them, change the password and sign out everywhere.`,
    });
  }
  await setSetting(key, JSON.stringify([...known, ip].slice(-30))).catch(() => undefined);
}

/** Successful sign-in: many different accounts from one address is a multi-account signal. */
export async function noteLoginSuccess(user: { id: string; growId: string; role?: string }) {
  const ip = await requestIp();
  if (user.role && isStaff(user.role)) await noteStaffAddress(user, ip);
  const { accountsPerIp } = SUSPICIOUS_THRESHOLDS;
  const accounts = bumpDistinct(`login-accounts:${ip}`, user.id, accountsPerIp.windowMs);
  if (accounts >= accountsPerIp.count) {
    await suspicious({
      kind: "MULTI_ACCOUNT_IP",
      key: `login:${ip}`,
      windowMs: accountsPerIp.windowMs,
      user,
      detail: `${accounts} different accounts signed in from ${ip} within ${minutes(accountsPerIp.windowMs)}; latest ${user.growId}`,
    });
  }
}

/** New account: several registrations from one address. */
export async function noteRegistration(user: { id: string; growId: string }) {
  const ip = await requestIp();
  const { registrationsPerIp } = SUSPICIOUS_THRESHOLDS;
  const created = bump(`register-ip:${ip}`, registrationsPerIp.windowMs);
  if (created >= registrationsPerIp.count) {
    await suspicious({
      kind: "MULTI_ACCOUNT_IP",
      key: `register:${ip}`,
      windowMs: registrationsPerIp.windowMs,
      user,
      detail: `${created} accounts created from ${ip} within ${minutes(registrationsPerIp.windowMs)}; latest ${user.growId}`,
    });
  }
}

/** Wrong two-step login code. */
export async function noteFailedOtp(user: { id: string; growId: string }) {
  const ip = await requestIp();
  const { failedOtpPerAccount: limit } = SUSPICIOUS_THRESHOLDS;
  const failures = bump(`otp:${user.id}`, limit.windowMs);
  if (failures >= limit.count) {
    await suspicious({
      kind: "OTP_FAILURES",
      key: user.id,
      windowMs: limit.windowMs,
      user,
      detail: `${failures} wrong two-step codes within ${minutes(limit.windowMs)}; last attempt from ${ip}`,
    });
  }
}

/** Wrong current password on a signed-in confirmation (password change, account deletion). */
export async function noteFailedPasswordCheck(user: { id: string; growId: string }, context: string) {
  const ip = await requestIp();
  const { failedPasswordChecks: limit } = SUSPICIOUS_THRESHOLDS;
  const failures = bump(`password-check:${user.id}`, limit.windowMs);
  if (failures >= limit.count) {
    await suspicious({
      kind: "PASSWORD_CHECK_FAILURES",
      key: user.id,
      windowMs: limit.windowMs,
      user,
      detail: `${failures} wrong current passwords within ${minutes(limit.windowMs)} (${context}); signed-in session from ${ip}`,
    });
  }
}

/** Correct password for an account that is banned on the site or in the game. */
export async function noteBannedLogin(user: { id: string; growId: string }, source: "site ban" | "game ban", channel: "website" | "game login page" = "website") {
  const ip = await requestIp();
  await suspicious({
    kind: "LOGIN_WHILE_BANNED",
    key: user.id,
    windowMs: HOUR,
    user,
    detail: `Correct password for a banned account (${source}) on the ${channel} from ${ip}`,
  });
}

/** A game-login token with a bad signature that names an existing account. Unverified claim: review only. */
export async function noteForgedGameToken(claim: { growId: string }, endpoint: string) {
  const ip = await requestIp();
  await suspicious({
    kind: "GAME_TOKEN_FORGED",
    key: `${claim.growId.toLowerCase()}:${ip}`,
    windowMs: HOUR,
    growId: claim.growId,
    detail: `Invalid signature on ${endpoint} for a token naming ${describe(claim.growId)} from ${ip}. The claim is unverified, so it is not counted toward a ban.`,
  });
}

/** Payment screenshot already used in another request. */
export async function noteReceiptReuse(user: { id: string; growId: string }, input: { requestId: string; previousId: string; previousOwner: string; sameAccount: boolean }) {
  await recordSiteSecurityEvent({
    kind: "DUPLICATE_PAYMENT_RECEIPT",
    userId: user.id,
    growId: user.growId,
    actor: user.growId,
    detail: `Receipt hash matches request ${input.previousId} from ${input.sameAccount ? "the same account" : `another account (${input.previousOwner})`}; new request ${input.requestId}`,
  });
}

/** Unusual money velocity for one account (durable counts, survives restarts). */
export async function checkVelocity(user: { id: string; growId: string }, what: "TOPUP" | "EXCHANGE" | "PAYOUT") {
  const T = SUSPICIOUS_THRESHOLDS;
  const limit = what === "TOPUP" ? T.topUpRequests : what === "EXCHANGE" ? T.exchangePurchases : T.payoutRequests;
  const since = new Date(Date.now() - limit.windowMs);
  const count =
    what === "TOPUP"
      ? await db.topUpRequest.count({ where: { userId: user.id, createdAt: { gte: since } } })
      : what === "PAYOUT"
        ? await db.payout.count({ where: { userId: user.id, createdAt: { gte: since } } })
        : await db.securityOutbox.count({ where: { userId: user.id, kind: "EXCHANGE_PURCHASE", createdAt: { gte: since } } });
  if (count < limit.count) return;
  const label = what === "TOPUP" ? "top-up requests" : what === "EXCHANGE" ? "OldToken exchanges" : "withdrawal requests";
  await suspicious({
    kind: `${what}_VELOCITY`,
    key: user.id,
    windowMs: limit.windowMs,
    user,
    detail: `${count} ${label} within ${limit.windowMs >= DAY ? "24 h" : minutes(limit.windowMs)}`,
  });
}

/* ------------------------------------------------------------------ */
/* Tampering + automatic ban                                            */
/* ------------------------------------------------------------------ */

/** Identical evidence within this time is one incident (double click, network retry). */
const REPEAT_MS = 10_000;
const lastCounted = new Map<string, number>();

/**
 * True when the same account sent the same request a moment ago. Checked and
 * recorded synchronously, so parallel duplicates cannot both pass.
 */
function repeatOf(key: string, now: number): boolean {
  const last = lastCounted.get(key);
  if (last !== undefined && now - last < REPEAT_MS) return true;
  if (lastCounted.size > 5_000) {
    for (const [k, at] of lastCounted) if (now - at >= REPEAT_MS) lastCounted.delete(k);
    if (lastCounted.size > 5_000) lastCounted.clear();
  }
  lastCounted.set(key, now);
  return false;
}

/** Extra facts about the request that tampering reports may need. */
export type TamperContext = {
  /** Account that owns the resource the request named (SITE_FOREIGN_RESOURCE). */
  ownerId?: string;
};

/**
 * Why a request of this kind is explainable by a stale page of another
 * account signed in on this browser, or null. Only the seen-accounts cookie
 * is consulted: it lists accounts that really signed in here (signed).
 */
async function stalePageReason(kind: TamperKind, context: TamperContext): Promise<string | null> {
  if (kind === "SITE_FOREIGN_RESOURCE") {
    if (!context.ownerId) return null;
    const owner = seenAccountHash(context.ownerId);
    return (await browserAccounts()).some((a) => a.hash === owner)
      ? "the owner was signed in on this browser recently (stale page)"
      : null;
  }
  if (kind === "SITE_PRIVILEGE_ESCALATION") {
    return (await browserAccounts()).some((a) => a.staff)
      ? "a staff account was signed in on this browser recently (stale page)"
      : null;
  }
  return null;
}

/**
 * Records a tampering event for a signed-in account and applies the automatic
 * ban when the threshold is reached. Never throws.
 *
 * The founder's rule decides: "off" records nothing, "review" records for
 * staff, "enforce" (proven rules only) also counts toward the automatic ban.
 * The mode is read for every event, so a change applies without a restart.
 */
export async function reportTampering(user: SecurityActor, kind: TamperKind, detail: string, context: TamperContext = {}): Promise<void> {
  try {
    const repeat = repeatOf(`${user.id}\u0000${kind}\u0000${detail}`, Date.now());
    const rule = await effectiveSiteSecurityRule(kind);
    if (rule.mode === "off") return;

    let highConfidence = rule.proven && rule.mode === "enforce";
    let note = "";
    if (highConfidence) {
      const stale = await stalePageReason(kind, context);
      if (stale) {
        highConfidence = false;
        note = `; not counted: ${stale}`;
      } else if (repeat) {
        highConfidence = false;
        note = `; not counted: same request again within ${REPEAT_MS / 1000} s (double click or retry)`;
      }
    }

    const ip = await requestIp();
    await recordSiteSecurityEvent({
      kind,
      highConfidence,
      userId: user.id,
      growId: user.growId,
      actor: user.growId,
      detail: `${detail}; from ${ip}${note}`,
    });
    if (highConfidence) await evaluateAutoBan(user);
  } catch (err) {
    console.error("[security] tampering report failed:", err);
  }
}

/** A player called a staff action, or a non-founder a founder action - controls their page never shows. */
export const reportEscalation = (user: SecurityActor, action: string, required: "staff" | "founder") =>
  reportTampering(user, "SITE_PRIVILEGE_ESCALATION", `${action} requires ${required}; caller role ${user.role}`);

/** Invalid form values may come from ordinary mistakes or stale pages: review only. */
export const reportForged = (user: SecurityActor, action: string, reason: string) =>
  reportTampering(user, "SITE_INVALID_REQUEST", `${action}: ${reason}`);

/**
 * A write naming another player's resource. Only for actions the user
 * triggers with a button; page views and background polling never report
 * (a shared link or an old tab would otherwise create evidence).
 */
export const reportForeign = (user: SecurityActor, action: string, what: string, ownerId: string) =>
  reportTampering(user, "SITE_FOREIGN_RESOURCE", `${action}: ${what}`, { ownerId });

/**
 * Bans the account when it reached `threshold` counted (high-confidence)
 * website events of any kind inside `window_seconds` and the founder enabled
 * automatic bans. Staff are never banned automatically.
 *
 * Evidence from before the last unban (BAN_LIFTED) is not counted again. The
 * site ban, the session kill (`sessionVersion`), the critical AUTO_BAN event
 * and the durable game ban are one SQLite transaction; MariaDB gets the game
 * copy now or on a later retry (`flushModerationOutbox`).
 *
 * @returns true if this call banned the account
 */
export async function evaluateAutoBan(user: SecurityActor): Promise<boolean> {
  if (isStaff(user.role)) return false;
  const policy = await effectiveSecurityControl();
  if (!policy.enabled || !policy.autoBan) return false;

  const now = new Date();
  let since = new Date(now.getTime() - policy.windowSeconds * 1000);
  const lifted = await db.securityOutbox.findFirst({
    where: { userId: user.id, kind: BAN_LIFTED_KIND },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (lifted && lifted.createdAt > since) since = lifted.createdAt;

  const evidence = await db.securityOutbox.findMany({
    where: { userId: user.id, highConfidence: true, createdAt: { gt: since } },
    select: { kind: true },
  });
  if (evidence.length < policy.threshold) return false;

  const until = new Date(now.getTime() + policy.banSeconds * 1000);
  const kinds = [...new Set(evidence.map((e) => e.kind))].join(", ");
  const reason = `Repeated verified website tampering: ${kinds}`.slice(0, 190);

  const banned = await db.$transaction(async (tx) => {
    // Role re-checked in the write itself: staff are never banned automatically
    const result = await tx.user.updateMany({
      where: { id: user.id, role: "PLAYER", OR: [{ banned: false }, { bannedUntil: { lt: now } }] },
      data: { banned: true, bannedUntil: until, banReason: reason, sessionVersion: { increment: 1 } },
    });
    if (result.count !== 1) return false;
    await tx.securityOutbox.create({
      data: {
        kind: AUTO_BAN_KIND,
        critical: true,
        userId: user.id,
        growId: user.growId.slice(0, 18),
        actor: "system",
        detail: `${reason}; evidence=${evidence.length} events in ${policy.windowSeconds}s; duration=${policy.banSeconds}s; policy=${policy.source}`.slice(0, 768),
      },
    });
    await queueGameModeration(tx, { userId: user.id, action: "AUTO_BAN", until, reason });
    await tx.activityLog.create({
      data: { userId: user.id, kind: "ACCOUNT", message: "Account suspended automatically by security protection" },
    });
    return true;
  });

  if (banned) await flushModerationOutbox().catch(() => 0);
  return banned;
}
