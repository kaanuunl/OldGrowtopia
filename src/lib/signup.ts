import "server-only";
import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/lib/db";
import { hashPassword, logActivity } from "@/lib/auth";
import { createSession } from "@/lib/session";
import { withRegistrationSlot } from "@/lib/registration";
import { TERMS_VERSION } from "@/lib/terms";
import { noteRegistration } from "@/lib/security-signals";
import { encrypt } from "@/lib/crypto";
import { isMailConfigured, mailDevLog, sendOtpMail } from "@/lib/mail";
import { reserveMail } from "@/lib/mail-budget";
import { SIGNUP_COOKIE_NAMES, cookieFor, isHttpsRequest } from "@/lib/cookie-config";
import { isLocale, type Locale } from "@/i18n/config";

/*
  E-MAIL VERIFICATION IS REQUIRED TO REGISTER.

  The sign-up form doesn't create the account: it holds the GrowID for 15
  minutes in a PendingSignup row and mails a 6-digit code to the address.
  The account is created (with its e-mail already verified) only when that
  code is entered on /register/verify. An address nobody reads can't make
  accounts, and abandoned sign-ups don't keep GrowIDs.
*/

export const SIGNUP_TTL_MS = 15 * 60_000;
export const SIGNUP_RESEND_MS = 60_000;
export const SIGNUP_MAX_SENDS = 5;

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET is not set.");
  return new TextEncoder().encode(value);
}

export const makeSignupCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");

/** Can codes go out at all? Without mail nobody can finish signing up. */
export function signupMailAvailable() {
  return isMailConfigured() || mailDevLog();
}

/** Mails the code; false when it couldn't (the budget, or SMTP). */
export async function mailSignupCode(pending: { id: string; growId: string }, email: string, code: string, locale: Locale) {
  const budget = await reserveMail({ id: `signup:${pending.id}`, growId: pending.growId }, "SIGNUP");
  if (!budget.ok) return { sent: false as const, retryMinutes: budget.retryMinutes };
  const sent = await sendOtpMail(email, code, pending.growId, locale);
  return sent.sent ? { sent: true as const } : { sent: false as const, retryMinutes: 0 };
}

/** Holds the GrowID and mails the code. The caller has checked the GrowID, the address and the registration limit. */
export async function startSignup(input: { growId: string; growIdKey: string; password: string; email: string; emailKey: string; locale: string }) {
  const now = new Date();
  await db.pendingSignup.deleteMany({ where: { expiresAt: { lt: now } } });
  // One waiting sign-up per address: asking again replaces the earlier one
  await db.pendingSignup.deleteMany({ where: { emailKey: input.emailKey } });
  const held = await db.pendingSignup.findUnique({ where: { growIdKey: input.growIdKey } });
  if (held) return { ok: false as const, reason: "held" as const };

  const code = makeSignupCode();
  const locale: Locale = isLocale(input.locale) ? input.locale : "en";
  let pending;
  try {
    pending = await db.pendingSignup.create({
      data: {
        growId: input.growId,
        growIdKey: input.growIdKey,
        password: await hashPassword(input.password),
        email: encrypt(input.email)!,
        emailKey: input.emailKey,
        locale,
        codeHash: await hashPassword(code),
        expiresAt: new Date(now.getTime() + SIGNUP_TTL_MS),
      },
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return { ok: false as const, reason: "held" as const };
    throw err;
  }
  const mail = await mailSignupCode(pending, input.email, code, locale);
  if (!mail.sent) {
    await db.pendingSignup.delete({ where: { id: pending.id } }).catch(() => undefined);
    return { ok: false as const, reason: "mail" as const, retryMinutes: mail.retryMinutes };
  }

  const token = await new SignJWT({ kind: "signup" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("oldgrowtopia")
    .setAudience("signup")
    .setSubject(pending.id)
    .setIssuedAt()
    .setExpirationTime(`${Math.floor(SIGNUP_TTL_MS / 1000)}s`)
    .sign(secret());
  const store = await cookies();
  const { name, options } = cookieFor("ogt_signup", isHttpsRequest(await headers()));
  store.set(name, token, { ...options, maxAge: Math.floor(SIGNUP_TTL_MS / 1000) });
  return { ok: true as const };
}

/** The waiting sign-up of this browser (its PendingSignup id), or null. */
export async function readSignup(): Promise<string | null> {
  const store = await cookies();
  const token = SIGNUP_COOKIE_NAMES.map((n) => store.get(n)?.value).find(Boolean);
  if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"], issuer: "oldgrowtopia", audience: "signup", requiredClaims: ["sub", "iat", "exp"] });
    return payload.kind === "signup" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

export async function clearSignup() {
  const store = await cookies();
  for (const n of SIGNUP_COOKIE_NAMES) if (store.get(n)) store.delete(n);
}

/**
 * Creates the account of a sign-up whose e-mail code was right. Server-only
 * on purpose (never exported from a "use server" file): only verifySignupAction
 * may call it. Returns null when the server is full, "taken" when the GrowID
 * or the address was taken in the meantime.
 */
export async function createVerifiedAccount(p: { growId: string; growIdKey: string; password: string; email: string; emailKey: string; locale: string }) {
  let user;
  try {
    // Created only while a place is still free - sign-ups at the same moment wait for each other
    user = await withRegistrationSlot(() => db.user.create({
      data: {
        growId: p.growId,
        growIdKey: p.growIdKey,
        // The e-mail stays encrypted (it already is); its fingerprint is for lookup. The code verified it.
        email: p.email,
        emailKey: p.emailKey,
        emailVerified: true,
        password: p.password,
        locale: isLocale(p.locale) ? p.locale : "en",
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
      },
    }));
  } catch (err) {
    // Two sign-ups racing for the same GrowID/e-mail: the unique index decides
    if ((err as { code?: string }).code === "P2002") return "taken" as const;
    throw err;
  }
  if (!user) return null;
  await logActivity(user.id, "GrowID created (e-mail verified)", "ACCOUNT");
  await logActivity(user.id, `User agreement ${TERMS_VERSION} accepted`, "ACCOUNT");
  await noteRegistration(user);
  await createSession({ sub: user.id, growId: user.growId, role: user.role, sessionVersion: user.sessionVersion });
  return user;
}

/**
 * Creates the account at once (sign-up without the e-mail code). The e-mail is
 * optional: when given it is kept unverified, and the member verifies it later
 * in Settings if they want to (two-step login and the like need it verified).
 * Returns null when the server is full, "taken" when the GrowID or the address
 * was taken in the meantime.
 */
export async function createAccount(p: { growId: string; growIdKey: string; password: string; email: string | null; emailKey: string | null; locale: string }) {
  let user;
  try {
    const password = await hashPassword(p.password);
    user = await withRegistrationSlot(() => db.user.create({
      data: {
        growId: p.growId,
        growIdKey: p.growIdKey,
        email: p.email ? encrypt(p.email) : null,
        emailKey: p.email ? p.emailKey : null,
        emailVerified: false,
        password,
        locale: isLocale(p.locale) ? p.locale : "en",
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
      },
    }));
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return "taken" as const;
    throw err;
  }
  if (!user) return null;
  await logActivity(user.id, p.email ? "GrowID created (e-mail not verified yet)" : "GrowID created", "ACCOUNT");
  await logActivity(user.id, `User agreement ${TERMS_VERSION} accepted`, "ACCOUNT");
  await noteRegistration(user);
  await createSession({ sub: user.id, growId: user.growId, role: user.role, sessionVersion: user.sessionVersion });
  return user;
}
