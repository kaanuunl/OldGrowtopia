import "server-only";
import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/lib/db";
import { comparePassword, hashPassword, logActivity } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/crypto";
import { isStaff } from "@/lib/roles";
import { reserveMail } from "@/lib/mail-budget";
import { sendOtpMail } from "@/lib/mail";
import { GAME_OTP_COOKIE_NAMES, cookieFor, isHttpsRequest } from "@/lib/cookie-config";
import { isLocale, type Locale } from "@/i18n/config";

/*
  STAFF GAME LOGIN CODE (Settings > Game login code).

  A staff member who turned it on gets a 6-digit code by e-mail at every game
  login. The client's login webview accepts only a token or a "failed"
  message from /player/growid/login/validate, so it takes two logins:

    1. GrowID and password are right: the code is mailed, a signed 10-minute
       ticket is set as a cookie and the client shows "check your e-mail".
    2. The login screen opens again (the dashboard sees the ticket) and asks
       only for the code; the code and the ticket make the token.

  The code allows 5 tries; a new one is sent at most once a minute.
*/

export const GAME_OTP_TTL_S = 10 * 60;
const RESEND_MS = 60_000;
const MAX_ATTEMPTS = 5;

type OtpUser = { id: string; growId: string; role: string; gameOtp: boolean; emailVerified: boolean; email: string | null; locale: string | null };

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET is not set.");
  return new TextEncoder().encode(value);
}

/** Does this account have to type an e-mailed code at the game login? */
export function needsGameOtp(user: Pick<OtpUser, "role" | "gameOtp" | "emailVerified" | "email">): boolean {
  return isStaff(user.role) && user.gameOtp && user.emailVerified && !!user.email;
}

/** Mails a code (at most once a minute) and sets the ticket cookie. false = the mail could not go out. */
export async function startGameOtp(user: OtpUser): Promise<boolean> {
  const email = decrypt(user.email);
  if (!email) return false;
  const recent = await db.emailOtp.findFirst({ where: { userId: user.id, purpose: "GAME", consumedAt: null, createdAt: { gt: new Date(Date.now() - RESEND_MS) } } });
  if (!recent) {
    const budget = await reserveMail(user, "LOGIN");
    if (!budget.ok) return false;
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    await db.emailOtp.updateMany({ where: { userId: user.id, purpose: "GAME", consumedAt: null }, data: { consumedAt: new Date() } });
    await db.emailOtp.create({
      data: { userId: user.id, purpose: "GAME", email: encrypt(email)!, codeHash: await hashPassword(code), expiresAt: new Date(Date.now() + GAME_OTP_TTL_S * 1000) },
    });
    const locale: Locale = user.locale && isLocale(user.locale) ? user.locale : "en";
    const sent = await sendOtpMail(email, code, user.growId, locale);
    if (!sent.sent) return false;
    await logActivity(user.id, "Game login code sent", "SECURITY");
  }
  const token = await new SignJWT({ kind: "game-otp" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("oldgrowtopia")
    .setAudience("game-otp")
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${GAME_OTP_TTL_S}s`)
    .sign(secret());
  const { name, options } = cookieFor("ogt_gotp", isHttpsRequest(await headers()));
  (await cookies()).set(name, token, { ...options, maxAge: GAME_OTP_TTL_S });
  return true;
}

/** The account a game login code is waiting for (the ticket cookie), or null. */
export async function readGameOtpTicket(): Promise<string | null> {
  const store = await cookies();
  const token = GAME_OTP_COOKIE_NAMES.map((n) => store.get(n)?.value).find(Boolean);
  if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"], issuer: "oldgrowtopia", audience: "game-otp", requiredClaims: ["sub", "iat", "exp"] });
    return payload.kind === "game-otp" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

export async function clearGameOtpTicket() {
  const store = await cookies();
  for (const n of GAME_OTP_COOKIE_NAMES) if (store.get(n)) store.delete(n);
}

/** Checks the code of the waiting login; a right code is used up. */
export async function checkGameOtp(userId: string, code: string): Promise<"ok" | "wrong" | "expired" | "locked"> {
  if (!/^\d{6}$/.test(code)) return "wrong";
  const otp = await db.emailOtp.findFirst({ where: { userId, purpose: "GAME", consumedAt: null }, orderBy: { createdAt: "desc" } });
  if (!otp || otp.expiresAt < new Date()) return "expired";
  /* The try is counted before the comparison, in one conditional write (parallel guesses can't pass 5) */
  const slot = await db.emailOtp.updateMany({ where: { id: otp.id, consumedAt: null, attempts: { lt: MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } } });
  if (slot.count !== 1) return "locked";
  if (!(await comparePassword(code, otp.codeHash))) return "wrong";
  const used = await db.emailOtp.updateMany({ where: { id: otp.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
  return used.count === 1 ? "ok" : "expired";
}
